/**
 * G15 server enforcement. These cases run the SQL functions and the sale
 * trigger on PostgreSQL. A discount above the ceiling, a refund without
 * permission, and a PIN in an API payload are failures of the database,
 * not of the screen.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ADMIN = "11111111-1111-4111-8111-111111111111";
const SELLER = "22222222-2222-4222-8222-222222222222";
const ORG = "33333333-3333-4333-8333-333333333333";
const STORE = "44444444-4444-4444-8444-444444444444";
const PIN = "909173";
const OUTSIDER = "55555555-5555-4555-8555-555555555555";
const OTHER_ORG = "66666666-6666-4666-8666-666666666666";

const HARNESS = `
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
END $$;
CREATE SCHEMA auth;
CREATE TABLE auth.users (
  id uuid PRIMARY KEY,
  email text,
  created_at timestamptz DEFAULT now()
);
CREATE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
GRANT USAGE ON SCHEMA auth TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;

CREATE TYPE public.app_role AS ENUM ('super_admin', 'admin', 'manager', 'vendeur', 'comptable');
CREATE TABLE public.organizations (
  id uuid PRIMARY KEY,
  name text NOT NULL
);
CREATE TABLE public.stores (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  name text NOT NULL,
  is_active boolean NOT NULL DEFAULT true
);
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id),
  organization_id uuid REFERENCES public.organizations(id),
  is_active boolean NOT NULL DEFAULT true,
  owner_name text
);
CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id),
  role public.app_role NOT NULL
);
CREATE TABLE public.sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  organization_id uuid,
  store_id uuid,
  sale_number text NOT NULL,
  subtotal numeric NOT NULL,
  total_amount numeric NOT NULL,
  discount_amount numeric,
  amount_paid numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION public.get_user_organization_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT organization_id FROM public.profiles WHERE user_id = auth.uid() LIMIT 1
$$;
CREATE FUNCTION public.is_member_of_organization(_org_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE user_id = auth.uid() AND organization_id = _org_id
  )
$$;
CREATE FUNCTION public.is_super_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = auth.uid() AND role = 'super_admin'::public.app_role
  )
$$;
GRANT USAGE ON SCHEMA public TO authenticated;
`;

// Each Vitest invocation owns its cluster. Never discover other Docker
// services or connect to a workstation database or the replay cluster.
function docker(...args: string[]) {
  return execFileSync("docker", args, { encoding: "utf8", timeout: 90_000 }).trim();
}

function assertApiHidesPin(payload: unknown, pin: string, hash: string): void {
  const text = JSON.stringify(payload);
  expect(text).not.toContain(pin);
  expect(text).not.toContain(hash);
  expect(text.toLowerCase()).not.toContain("pin_hash");
  const keys: string[] = [];
  const walk = (node: unknown) => {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (!node || typeof node !== "object") return;
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      keys.push(key);
      expect(value).not.toBe(pin);
      expect(value).not.toBe(hash);
      walk(value);
    }
  };
  walk(payload);
  expect(keys).not.toContain("pin");
  expect(keys).not.toContain("pin_hash");
}

async function expectReject(run: () => Promise<unknown>, code: string): Promise<void> {
  try {
    await run();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    expect(message).toContain(code);
    return;
  }
  throw new Error(`expected the server to reject with ${code}`);
}

describe("G15 staff limits on PostgreSQL", () => {
  let container: string | undefined;
  let db: pg.Client;

  beforeAll(async () => {
    container = docker("run", "--rm", "-d", "-p", "127.0.0.1::5432",
      "-e", "POSTGRES_PASSWORD=postgres", "postgres:16");
    const address = docker("port", container, "5432/tcp");
    const match = /^127\.0\.0\.1:(\d+)$/.exec(address);
    if (!match) throw new Error("Missing isolated G15 PostgreSQL port");
    const port = Number(match[1]);
    for (let attempt = 1; ; attempt++) {
      db = new pg.Client({
        host: "127.0.0.1", port, database: "postgres", user: "postgres",
        password: "postgres", connectionTimeoutMillis: 1000, ssl: false,
      });
      // Docker can accept TCP before Postgres has completed initialization.
      try {
        await db.connect();
        await db.query("SELECT 1");
        break;
      } catch (error) {
        await db.end().catch(() => undefined);
        if (attempt >= 45) throw error;
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    }
    await db.query(HARNESS);
    const migration = readFileSync(
      path.join(process.cwd(), "supabase/migrations/20261212010000_g15_staff_limits.sql"),
      "utf8",
    );
    await db.query(migration);
    // MKP-013 : écran de changement de vendeur (rejouée deux fois : idempotente).
    const switchMigration = readFileSync(
      path.join(process.cwd(), "supabase/migrations/20261222150000_mkp013_register_seller_switch.sql"),
      "utf8",
    );
    await db.query(switchMigration);
    await db.query(switchMigration);
    await db.query(
      `INSERT INTO auth.users (id) VALUES ($1), ($2), ($3)`,
      [ADMIN, SELLER, OUTSIDER],
    );
    await db.query(`INSERT INTO public.organizations (id, name) VALUES ($1, 'Boutique'), ($2, 'Ailleurs')`, [ORG, OTHER_ORG]);
    await db.query(`INSERT INTO public.profiles (user_id, organization_id, owner_name) VALUES ($1, $2, 'Intrus')`, [OUTSIDER, OTHER_ORG]);
    await db.query(
      `INSERT INTO public.stores (id, organization_id, name) VALUES ($1, $2, 'Caisse')`,
      [STORE, ORG],
    );
    await db.query(
      `INSERT INTO public.profiles (user_id, organization_id, owner_name) VALUES
        ($1, $3, 'Awa'), ($2, $3, 'Moussa')`,
      [ADMIN, SELLER, ORG],
    );
    await db.query(
      `INSERT INTO public.user_roles (user_id, role) VALUES
        ($1, 'admin'), ($2, 'vendeur')`,
      [ADMIN, SELLER],
    );
    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [ADMIN]);
    await db.query(
      `SELECT public.assign_store_staff_role($1, $2, $3, 'vendeur')`,
      [ORG, STORE, SELLER],
    );
    await db.query(
      `SELECT public.assign_store_staff_role($1, $2, $3, 'admin')`,
      [ORG, STORE, ADMIN],
    );
  }, 180_000);

  afterAll(async () => {
    await db?.end().catch(() => undefined);
    if (container) docker("rm", "-f", container);
  }, 30_000);

  async function asUser(userId: string) {
    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [userId]);
  }

  async function insertSale(discount: number | string, subtotal = 100000, userId = SELLER) {
    const saleNumber = `G15-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const result = await db.query(
      `INSERT INTO public.sales (user_id, organization_id, store_id, sale_number, subtotal, total_amount, discount_amount)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [userId, ORG, STORE, saleNumber, subtotal, Number(subtotal) - Number(discount), discount],
    );
    return result.rows[0].id as string;
  }

  it("rejects a discount above the ceiling on the server", async () => {
    await asUser(ADMIN);
    await db.query(
      `SELECT public.set_store_role_limit($1, $2, 'vendeur', 1000, 10000, false, false)`,
      [ORG, STORE],
    );
    await asUser(SELLER);
    await expectReject(() => insertSale(1001), "plafond_remise");
    const accepted = await insertSale(1000);
    expect(accepted).toBeTruthy();
    await expectReject(() => insertSale("10.5"), "montant_remise_entier");

    await asUser(ADMIN);
    await db.query(
      `SELECT public.set_store_role_limit($1, $2, 'vendeur', 1000000, 500, false, false)`,
      [ORG, STORE],
    );
    await asUser(SELLER);
    await expectReject(() => insertSale(501, 10000), "plafond_remise");
    const percentOk = await insertSale(500, 10000);
    expect(percentOk).toBeTruthy();
  });

  it("rejects a refund when the store role has no permission", async () => {
    await asUser(ADMIN);
    await db.query(
      `SELECT public.set_store_role_limit($1, $2, 'vendeur', 1000, 10000, false, false)`,
      [ORG, STORE],
    );
    await asUser(SELLER);
    const saleId = await insertSale(0, 5000);
    await expectReject(
      () => db.query(`SELECT public.authorize_sale_refund($1, $2::bigint)`, [saleId, 100]),
      "remboursement_interdit",
    );
    const { rows: denied } = await db.query(
      `SELECT count(*)::int AS n FROM public.sale_refund_authorizations WHERE sale_id = $1`,
      [saleId],
    );
    expect(denied[0].n).toBe(0);

    await asUser(ADMIN);
    const { rows } = await db.query(
      `SELECT public.authorize_sale_refund($1, $2::bigint) AS payload`,
      [saleId, 100],
    );
    expect(rows[0].payload.ok).toBe(true);
    expect(rows[0].payload.amount).toBe(100);
    assertApiHidesPin(rows[0].payload, PIN, "$2");
  });

  it("does not return the seller PIN from the API", async () => {
    await asUser(ADMIN);
    const setResult = await db.query(
      `SELECT public.set_store_seller_pin($1, $2, $3, $4) AS payload`,
      [ORG, STORE, SELLER, PIN],
    );
    const { rows: stored } = await db.query(
      `SELECT pin_hash FROM public.store_seller_pins WHERE user_id = $1 AND store_id = $2`,
      [SELLER, STORE],
    );
    const hash = stored[0].pin_hash as string;
    expect(hash).toMatch(/^\$2[aby]\$/);
    expect(hash).not.toBe(PIN);
    expect(hash).not.toContain(PIN);

    const listed = await db.query(`SELECT public.list_store_staff($1) AS payload`, [STORE]);
    const verified = await db.query(
      `SELECT public.verify_store_seller_pin($1, $2, $3) AS payload`,
      [STORE, SELLER, PIN],
    );
    const rejected = await db.query(
      `SELECT public.verify_store_seller_pin($1, $2, $3) AS payload`,
      [STORE, SELLER, "000000"],
    );
    const audited = await db.query(`SELECT public.list_staff_action_log($1) AS payload`, [STORE]);

    for (const payload of [
      setResult.rows[0].payload,
      listed.rows[0].payload,
      verified.rows[0].payload,
      rejected.rows[0].payload,
      audited.rows[0].payload,
    ]) {
      assertApiHidesPin(payload, PIN, hash);
    }
    expect(verified.rows[0].payload.ok).toBe(true);
    expect(listed.rows[0].payload.staff.some((row: { user_id: string; has_pin: boolean }) =>
      row.user_id === SELLER && row.has_pin === true,
    )).toBe(true);

    await db.query("SET ROLE authenticated");
    await expectReject(
      () => db.query(`SELECT pin_hash FROM public.store_seller_pins`),
      "permission denied",
    );
    await db.query("RESET ROLE");
  });
  it("MKP-013 : la caisse partagée liste les vendeurs à PIN, change de vendeur puis revient au compte connecté", async () => {
    await asUser(ADMIN);
    await db.query(`SELECT public.set_store_seller_pin($1, $2, $3, $4)`, [ORG, STORE, SELLER, PIN]);
    await db.query(
      `SELECT public.set_store_role_limit($1, $2, 'vendeur', 1000, 10000, false, false)`,
      [ORG, STORE],
    );
    const { rows: stored } = await db.query(`SELECT pin_hash FROM public.store_seller_pins WHERE user_id = $1`, [SELLER]);
    const hash = stored[0].pin_hash as string;

    // Un compte vendeur (pas gérant) tient la caisse : il peut lister.
    await asUser(SELLER);
    const listed = (await db.query(`SELECT public.list_register_sellers($1) AS payload`, [STORE])).rows[0].payload;
    assertApiHidesPin(listed, PIN, hash);
    expect(listed.sellers).toEqual([{ user_id: SELLER, name: "Moussa", role: "vendeur", locked: false }]);

    // Une autre organisation ne voit ni la liste ni la session.
    await asUser(OUTSIDER);
    await expectReject(() => db.query(`SELECT public.list_register_sellers($1)`, [STORE]), "acces_refuse");
    await expectReject(() => db.query(`SELECT public.get_register_seller_session($1)`, [STORE]), "acces_refuse");
    await expectReject(() => db.query(`SELECT public.end_register_seller_session($1)`, [STORE]), "acces_refuse");

    // L'administrateur tient la caisse (session du test précédent close d'abord),
    // Moussa prend la main avec son PIN.
    await asUser(ADMIN);
    await db.query(`SELECT public.end_register_seller_session($1)`, [STORE]);
    await db.query(`DELETE FROM public.staff_action_log WHERE action = 'seller_session_ended'`);
    expect((await db.query(`SELECT public.get_register_seller_session($1) AS p`, [STORE])).rows[0].p.active).toBe(false);
    await db.query(`SELECT public.verify_store_seller_pin($1, $2, $3)`, [STORE, SELLER, PIN]);
    const session = (await db.query(`SELECT public.get_register_seller_session($1) AS p`, [STORE])).rows[0].p;
    expect(session).toMatchObject({ active: true, seller_user_id: SELLER, name: "Moussa", role: "vendeur" });
    assertApiHidesPin(session, PIN, hash);

    // Effet serveur : le plafond de remise est celui du vendeur actif.
    await expectReject(() => insertSale(1001, 100000, ADMIN), "plafond_remise");

    // Retour au compte connecté : journalisé, plafond administrateur rétabli.
    const ended = (await db.query(`SELECT public.end_register_seller_session($1) AS p`, [STORE])).rows[0].p;
    expect(ended).toMatchObject({ ok: true, ended: true });
    expect((await db.query(`SELECT public.get_register_seller_session($1) AS p`, [STORE])).rows[0].p.active).toBe(false);
    expect(await insertSale(1001, 100000, ADMIN)).toBeTruthy();
    const { rows: log } = await db.query(
      `SELECT actor_id, target_user_id FROM public.staff_action_log WHERE action = 'seller_session_ended'`,
    );
    expect(log).toEqual([{ actor_id: ADMIN, target_user_id: SELLER }]);
    const again = (await db.query(`SELECT public.end_register_seller_session($1) AS p`, [STORE])).rows[0].p;
    expect(again.ended).toBe(false);
  });
});
