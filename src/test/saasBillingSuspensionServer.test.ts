/** Client suspendu pour impayé, sur un vrai PostgreSQL : ce qui est bloqué, ce qui reste permis. */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const MIGRATION = readFileSync(
  path.join(process.cwd(), "supabase/migrations/20270101070000_saas_billing_suspension.sql"), "utf8");
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [SUSPENDED, ACTIVE, SELLER, OTHER_SELLER, SUPER] = [1, 2, 11, 12, 13].map(uuid);

// Les fonctions de vente sont réduites à une écriture SECURITY DEFINER avec les mêmes noms d'arguments.
const HARNESS = `
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, organization_id uuid, last_login_at timestamptz);
CREATE TABLE public.saas_billing_accounts (organization_id uuid PRIMARY KEY, suspended_on date);
CREATE TABLE public.subscriptions (organization_id uuid, status text);
CREATE TABLE public.user_audit_log (organization_id uuid);
CREATE TABLE public.products (id int, organization_id uuid);
CREATE TABLE public.sales (organization_id uuid, sale_number text UNIQUE, total numeric, items jsonb, store uuid, tax numeric);
CREATE TABLE public.sale_items (sale_number text);
CREATE FUNCTION public.get_user_organization_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT organization_id FROM public.profiles WHERE user_id = auth.uid() $$;
CREATE FUNCTION public.is_super_admin() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT auth.uid() = '${SUPER}'::uuid $$;
CREATE FUNCTION public.create_sale_with_limit(p_sale_number text, p_total_amount numeric, p_items jsonb,
  p_tax_amount numeric DEFAULT 7, p_store_id uuid DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  INSERT INTO public.sales VALUES (public.get_user_organization_id(), p_sale_number, p_total_amount, p_items, p_store_id, p_tax_amount)
  ON CONFLICT DO NOTHING;
  INSERT INTO public.sale_items VALUES (p_sale_number);
  RETURN '${uuid(99)}'::uuid;
END $$;
INSERT INTO public.profiles VALUES ('${SELLER}', '${SUSPENDED}'), ('${OTHER_SELLER}', '${ACTIVE}'), ('${SUPER}', '${SUSPENDED}');
INSERT INTO public.saas_billing_accounts VALUES ('${SUSPENDED}', '2027-04-16'), ('${ACTIVE}', NULL);
INSERT INTO public.subscriptions VALUES ('${SUSPENDED}', 'read_only'), ('${ACTIVE}', 'read_only');
INSERT INTO public.products VALUES (1, '${SUSPENDED}'), (2, '${ACTIVE}');
`;

const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8", timeout: 90_000 }).trim();

describe("Client suspendu sur PostgreSQL", () => {
  let container: string | undefined;
  let db: pg.Client;

  beforeAll(async () => {
    container = docker("run", "--rm", "-d", "-p", "127.0.0.1::5432", "-e", "POSTGRES_PASSWORD=postgres", "postgres:16");
    const match = /^127\.0\.0\.1:(\d+)$/.exec(docker("port", container, "5432/tcp"));
    if (!match) throw new Error("Missing isolated PostgreSQL port");
    for (let attempt = 1; ; attempt++) {
      db = new pg.Client({ host: "127.0.0.1", port: Number(match[1]), database: "postgres", user: "postgres", password: "postgres", connectionTimeoutMillis: 1000, ssl: false });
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
    for (let i = 0; i < 2; i++) await db.query(MIGRATION); // idempotente
  }, 180_000);

  afterAll(async () => {
    await db?.end().catch(() => undefined);
    if (container) docker("rm", "-f", container);
  }, 30_000);

  /** Chaque essai est annulé à la fin. */
  const as = async (user: string, run: () => Promise<void>, role = "authenticated") => {
    await db.query("BEGIN");
    try {
      await db.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [user]);
      await db.query(`SET LOCAL ROLE ${role}`);
      await run();
    } finally {
      await db.query("ROLLBACK");
    }
  };
  const attempt = async (query: string, values: unknown[] = []) => {
    await db.query("SAVEPOINT attempt");
    try {
      await db.query(query, values);
      return null;
    } catch (error) {
      await db.query("ROLLBACK TO SAVEPOINT attempt");
      return (error as { code: string }).code;
    }
  };
  const SALE = "SELECT public.create_sale_with_limit('V1', 5000, '[]')";
  const WRITES = [
    SALE,
    "INSERT INTO public.products VALUES (3, NULL)",
    "UPDATE public.products SET id = id",
    "DELETE FROM public.products WHERE false",
  ];
  const late = (queuedAt: string, args: object = { p_sale_number: "V1", p_total_amount: 5000, p_items: [{ q: 2, n: "l'eau" }], p_store_id: null }, rpc = "create_sale_with_limit") =>
    attempt("SELECT public.record_sale_before_suspension($1, $2, $3)", [rpc, JSON.stringify(args), queuedAt]);

  it("bloque ventes et modifications, pas la lecture ni la connexion", async () => {
    await as(SELLER, async () => {
      for (const write of WRITES) expect(await attempt(write), write).toBe("MKSUS");
      for (const allowed of [
        "SELECT * FROM public.products",
        "UPDATE public.profiles SET last_login_at = now()",
        "INSERT INTO public.user_audit_log VALUES (NULL)",
      ]) expect(await attempt(allowed), allowed).toBeNull();
      expect((await db.query("SELECT public.is_my_organization_suspended() AS s")).rows[0].s).toBe(true);
    });
  });

  it("ne change rien pour les autres clients, le super_admin et le serveur", async () => {
    for (const [user, role] of [[OTHER_SELLER, "authenticated"], [SUPER, "authenticated"], ["", "service_role"]]) {
      await as(user, async () => {
        for (const write of WRITES) expect(await attempt(write), `${user} ${write}`).toBeNull();
      }, role);
    }
  });

  it("rend la main dès que la suspension est levée", async () => {
    await as(SELLER, async () => {
      await db.query("RESET ROLE");
      await db.query("UPDATE public.saas_billing_accounts SET suspended_on = NULL");
      await db.query("SET LOCAL ROLE authenticated");
      expect(await attempt(SALE)).toBeNull();
      expect(await late("2030-01-01T00:00:00Z")).toBeNull(); // plus suspendu : aucune limite de date
    });
  });

  it("accepte une vente d'avant la suspension, avec ses valeurs, puis rebloque", async () => {
    await as(SELLER, async () => {
      expect(await late("2027-04-16T23:59:59Z")).toBeNull();
      const { rows } = await db.query("SELECT organization_id, sale_number, total::int AS total, items, store, tax::int AS tax FROM public.sales");
      expect(rows).toEqual([{ organization_id: SUSPENDED, sale_number: "V1", total: 5000, items: [{ q: 2, n: "l'eau" }], store: null, tax: 7 }]);
      expect(await attempt(SALE)).toBe("MKSUS");
    });
  });

  it("refuse une vente d'après la suspension et les demandes invalides", async () => {
    await as(SELLER, async () => {
      expect(await late("2027-04-17T00:00:00Z")).toBe("MKSUS");
      expect(await late("2027-04-01T00:00:00Z", {}, "attach_suspension_guards")).toBe("22023");
      expect(await late("2027-04-01T00:00:00Z", { "p_x); DROP TABLE public.sales; --": 1 })).toBe("22023");
      expect(await late("2027-04-01T00:00:00Z", [])).toBe("22023");
      expect(await attempt("SELECT public.attach_suspension_guards()")).toBe("42501");
    });
    await as("", async () => {
      expect(await late("2027-04-01T00:00:00Z")).toBe("42501");
    }, "anon");
  });

  it("couvre une table ajoutée plus tard", async () => {
    await as(SELLER, async () => {
      await db.query("RESET ROLE");
      await db.query("CREATE TABLE public.nouvelle (id int)");
      expect((await db.query("SELECT public.attach_suspension_guards() AS n")).rows[0].n).toBe(1);
      await db.query("SET LOCAL ROLE authenticated");
      expect(await attempt("INSERT INTO public.nouvelle VALUES (1)")).toBe("MKSUS");
    });
  });
});
