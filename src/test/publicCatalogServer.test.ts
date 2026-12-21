/**
 * MKP-018 — catalogue public WhatsApp, vérifié sur PostgreSQL réel.
 *
 * Le harnais reproduit les droits par défaut de Supabase (anon et
 * authenticated reçoivent tous les droits sur les nouvelles tables) puis
 * applique la migration : la sécurité doit tenir par la migration elle-même.
 * Les appels publics sont exécutés sous le rôle `anon`, les réglages sous
 * `authenticated` avec l'identité simulée de auth.uid().
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ORG = "10000000-0000-4000-8000-000000000001";
const OTHER_ORG = "10000000-0000-4000-8000-000000000002";
const STORE = "20000000-0000-4000-8000-000000000001";
const ANNEX = "20000000-0000-4000-8000-000000000002";
const OTHER_STORE = "20000000-0000-4000-8000-000000000003";
const ADMIN = "30000000-0000-4000-8000-000000000001";
const MANAGER = "30000000-0000-4000-8000-000000000002";
const SELLER = "30000000-0000-4000-8000-000000000003";
const OTHER_ADMIN = "30000000-0000-4000-8000-000000000004";

const HARNESS = `
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
END $$;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;
CREATE TYPE public.app_role AS ENUM ('super_admin', 'admin', 'manager', 'vendeur', 'comptable');
CREATE TABLE public.organizations (id uuid PRIMARY KEY, name text NOT NULL);
CREATE TABLE public.stores (
  id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES public.organizations(id),
  name text NOT NULL, city text, address text, currency text, phone text,
  is_active boolean NOT NULL DEFAULT true
);
CREATE TABLE public.profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id),
  organization_id uuid REFERENCES public.organizations(id), owner_name text
);
CREATE TABLE public.user_roles (user_id uuid NOT NULL, role public.app_role NOT NULL);
CREATE TABLE public.categories (id uuid PRIMARY KEY, organization_id uuid NOT NULL, name text NOT NULL);
CREATE TABLE public.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL, store_id uuid, category_id uuid, supplier_id uuid,
  name text NOT NULL, price numeric NOT NULL, cost_price numeric, barcode text,
  stock_quantity integer NOT NULL DEFAULT 0, unit text, image_url text,
  is_active boolean NOT NULL DEFAULT true
);
CREATE TABLE public.user_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_id uuid, actor_name text,
  action text NOT NULL, details jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION public.get_user_organization_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT organization_id FROM public.profiles WHERE user_id = auth.uid() LIMIT 1
$$;
CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
$$;
CREATE FUNCTION public.is_super_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_role(auth.uid(), 'super_admin')
$$;
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_user_organization_id(), public.is_super_admin(),
  public.has_role(uuid, public.app_role) TO authenticated;
-- Droits par défaut de Supabase : tout nouvel objet est ouvert à anon/authenticated.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;
`;

function docker(...args: string[]) {
  return execFileSync("docker", args, { encoding: "utf8", timeout: 90_000 }).trim();
}

describe("MKP-018 catalogue public sur PostgreSQL", () => {
  let container: string | undefined;
  let db: pg.Client;

  beforeAll(async () => {
    container = docker("run", "--rm", "-d", "-p", "127.0.0.1::5432",
      "-e", "POSTGRES_PASSWORD=postgres", "postgres:16");
    const match = /^127\.0\.0\.1:(\d+)$/.exec(docker("port", container, "5432/tcp"));
    if (!match) throw new Error("Port PostgreSQL MKP-018 introuvable");
    for (let attempt = 1; ; attempt++) {
      db = new pg.Client({
        host: "127.0.0.1", port: Number(match[1]), database: "postgres", user: "postgres",
        password: "postgres", connectionTimeoutMillis: 1000, ssl: false,
      });
      try {
        await db.connect();
        await db.query("SELECT 1");
        break;
      } catch (error) {
        await db.end().catch(() => undefined);
        if (attempt >= 45) throw error;
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
    await db.query(HARNESS);
    await db.query(readFileSync(path.join(process.cwd(),
      "supabase/migrations/20261221200000_mkp018_public_whatsapp_catalog.sql"), "utf8"));
    await db.query(`
      INSERT INTO auth.users (id) VALUES ('${ADMIN}'), ('${MANAGER}'), ('${SELLER}'), ('${OTHER_ADMIN}');
      INSERT INTO public.organizations VALUES ('${ORG}', 'Diallo Test'), ('${OTHER_ORG}', 'Autre');
      INSERT INTO public.stores (id, organization_id, name, city, currency, phone) VALUES
        ('${STORE}', '${ORG}', 'Siège Madina', 'Conakry', 'GNF', '+224 600 00 00 01'),
        ('${ANNEX}', '${ORG}', 'Annexe', 'Kindia', 'GNF', NULL),
        ('${OTHER_STORE}', '${OTHER_ORG}', 'Ailleurs', 'Labé', 'GNF', NULL);
      INSERT INTO public.profiles VALUES ('${ADMIN}', '${ORG}', 'Awa'), ('${MANAGER}', '${ORG}', 'Ibrahima'),
        ('${SELLER}', '${ORG}', 'Moussa'), ('${OTHER_ADMIN}', '${OTHER_ORG}', 'Intrus');
      INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin'), ('${MANAGER}', 'manager'),
        ('${SELLER}', 'vendeur'), ('${OTHER_ADMIN}', 'admin');
      INSERT INTO public.categories VALUES ('40000000-0000-4000-8000-000000000001', '${ORG}', 'Céréales');
      INSERT INTO public.products (organization_id, store_id, category_id, supplier_id, name, price, cost_price,
        barcode, stock_quantity, unit) VALUES
        ('${ORG}', '${STORE}', '40000000-0000-4000-8000-000000000001', gen_random_uuid(), 'Riz 25 kg',
          350000, 290000, '6100000000017', 12, 'sac'),
        ('${ORG}', '${STORE}', NULL, NULL, 'Huile 5 L', 120000, 95000, NULL, 0, 'bidon'),
        ('${ORG}', NULL, NULL, NULL, 'Sucre 1 kg', 12000, 9000, NULL, 40, 'kg'),
        ('${ORG}', '${ANNEX}', NULL, NULL, 'Produit annexe', 5000, 4000, NULL, 3, NULL),
        ('${OTHER_ORG}', '${OTHER_STORE}', NULL, NULL, 'Produit autre organisation', 1, 1, NULL, 9, NULL);
      INSERT INTO public.products (organization_id, store_id, name, price, stock_quantity, is_active)
        VALUES ('${ORG}', '${STORE}', 'Produit retiré', 1000, 5, false);
    `);
  }, 180_000);

  afterAll(async () => {
    await db?.end().catch(() => undefined);
    if (container) docker("rm", "-f", container);
  }, 30_000);

  async function as<T>(role: "anon" | "authenticated", userId: string | null, sql: string, params: unknown[] = []) {
    await db.query("BEGIN");
    try {
      await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [userId ?? ""]);
      await db.query(`SET LOCAL ROLE ${role}`);
      const result = await db.query(sql, params);
      await db.query("COMMIT");
      return result.rows as T[];
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    }
  }

  const publish = (userId: string, store: string, enabled: boolean, phone: string | null, showStock = false) =>
    as<{ r: { token: string; enabled: boolean; whatsapp_phone: string | null; show_stock: boolean } }>(
      "authenticated", userId,
      "SELECT public.set_store_public_catalog($1, $2, $3, $4) AS r", [store, enabled, phone, showStock],
    ).then((rows) => rows[0].r);

  const readPublic = (token: string) =>
    as<{ r: Record<string, unknown> | null }>("anon", null, "SELECT public.get_public_catalog($1) AS r", [token])
      .then((rows) => rows[0].r);

  it("refuse le réglage à un vendeur, à un admin d'une autre organisation et à anon", async () => {
    await expect(publish(SELLER, STORE, true, "224600000001")).rejects.toThrow(/Accès refusé/);
    await expect(publish(OTHER_ADMIN, STORE, true, "224600000001")).rejects.toThrow(/Accès refusé/);
    await expect(as("anon", null, "SELECT public.set_store_public_catalog($1, true, '224600000001', false)",
      [STORE])).rejects.toThrow(/permission denied/);
  });

  it("exige un numéro WhatsApp valide et le normalise", async () => {
    await expect(publish(ADMIN, STORE, true, null)).rejects.toThrow(/numéro WhatsApp est nécessaire/);
    await expect(publish(ADMIN, STORE, true, "620 00 00")).rejects.toThrow(/Numéro WhatsApp invalide/);
    const saved = await publish(MANAGER, STORE, true, "+224 620 00 00 00");
    expect(saved).toMatchObject({ enabled: true, whatsapp_phone: "224620000000", show_stock: false });
    expect(saved.token).toMatch(/^[0-9a-f]{20}$/);
    const again = await publish(ADMIN, STORE, true, "00224 620 00 00 00");
    expect(again.token).toBe(saved.token);
    expect(again.whatsapp_phone).toBe("224620000000");
  });

  it("publie sans connexion uniquement les champs publics du bon magasin", async () => {
    const { token } = await publish(ADMIN, STORE, true, "224620000000", false);
    const catalog = await readPublic(token);
    expect(catalog).not.toBeNull();
    expect(catalog!.store).toEqual({ name: "Siège Madina", city: "Conakry", currency: "GNF" });
    expect(catalog!.whatsapp_phone).toBe("224620000000");
    const products = catalog!.products as Record<string, unknown>[];
    expect(products.map((p) => p.name).sort()).toEqual(["Huile 5 L", "Riz 25 kg", "Sucre 1 kg"]);
    const rice = products.find((p) => p.name === "Riz 25 kg")!;
    expect(rice).toMatchObject({ price: 350000, unit: "sac", category: "Céréales", available: true });
    expect(products.find((p) => p.name === "Huile 5 L")!.available).toBe(false);
    expect(products.every((p) => !("stock" in p))).toBe(true);
    const text = JSON.stringify(catalog);
    for (const secret of ["cost_price", "290000", "barcode", "6100000000017", "supplier", "organization",
      ORG, "Produit annexe", "Produit autre organisation", "Produit retiré", "+224 600"]) {
      expect(text).not.toContain(secret);
    }
  });

  it("n'affiche le stock exact que si le gérant l'a choisi", async () => {
    const { token } = await publish(ADMIN, STORE, true, "224620000000", true);
    const products = (await readPublic(token))!.products as Record<string, unknown>[];
    expect(products.find((p) => p.name === "Riz 25 kg")!.stock).toBe(12);
    await publish(ADMIN, STORE, true, "224620000000", false);
  });

  it("coupe la page dès la désactivation, pour un magasin archivé ou un jeton inconnu", async () => {
    const { token } = await publish(ADMIN, STORE, false, "224620000000");
    expect(await readPublic(token)).toBeNull();
    await publish(ADMIN, STORE, true, "224620000000");
    expect(await readPublic(token)).not.toBeNull();
    await db.query(`UPDATE public.stores SET is_active = false WHERE id = $1`, [STORE]);
    expect(await readPublic(token)).toBeNull();
    await expect(publish(ADMIN, STORE, true, "224620000000")).rejects.toThrow(/Magasin archivé/);
    await db.query(`UPDATE public.stores SET is_active = true WHERE id = $1`, [STORE]);
    expect(await readPublic("0".repeat(20))).toBeNull();
    expect(await readPublic("not-a-token' OR 1=1 --")).toBeNull();
  });

  it("ne laisse anon lire aucune table et cloisonne la lecture des réglages", async () => {
    await expect(as("anon", null, "SELECT * FROM public.store_public_catalogs")).rejects.toThrow(
      /permission denied/,
    );
    await publish(OTHER_ADMIN, OTHER_STORE, true, "224611111111");
    const own = await as<{ store_id: string }>("authenticated", ADMIN, "SELECT store_id FROM public.store_public_catalogs");
    expect(own.map((r) => r.store_id)).toEqual([STORE]);
  });

  it("journalise chaque publication et chaque retrait", async () => {
    const rows = await db.query(
      `SELECT action, actor_id, details->>'store_id' AS store FROM public.user_audit_log ORDER BY created_at`,
    );
    const actions = rows.rows.map((r) => r.action);
    expect(actions).toContain("public_catalog_enabled");
    expect(actions).toContain("public_catalog_disabled");
    expect(rows.rows.every((r) => r.actor_id && r.store)).toBe(true);
  });
});
