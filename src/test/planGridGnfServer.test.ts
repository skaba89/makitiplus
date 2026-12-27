/**
 * MKP-017 (#97) — la grille GNF et l'activation manuelle sur un vrai PostgreSQL :
 * offre publique, visibilité par rôle, fonctions ouvertes, abonnements conservés.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const SUPER = "11111111-1111-4111-8111-111111111111";
const ADMIN = "22222222-2222-4222-8222-222222222222";
const PILOT = "33333333-3333-4333-8333-333333333333";
const ORG = "44444444-4444-4444-8444-444444444444";
const STAFF = {
  manager: "66666666-6666-4666-8666-666666666666",
  vendeur: "77777777-7777-4777-8777-777777777777",
  comptable: "88888888-8888-4888-8888-888888888888",
};
const NO_ROLE = "99999999-9999-4999-8999-999999999999";
const PILOT_ORG = "55555555-5555-4555-8555-555555555555";

const sql = (name: string) => readFileSync(path.join(process.cwd(), "supabase/migrations", name), "utf8");
const LEGACY = sql("20260706050000_comprehensive_audit_fix.sql");
const legacyTail = LEGACY.slice(LEGACY.indexOf("CREATE OR REPLACE FUNCTION public.admin_update_organization_subscription("));
const LEGACY_RPC = legacyTail.slice(0, legacyTail.indexOf("$$;", legacyTail.indexOf("AS $$") + 5) + 3);

// État de départ : enum et valeurs relevés en production le 27/12/2026.
const HARNESS = `
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated;
CREATE TYPE public.subscription_plan AS ENUM ('starter', 'croissance', 'enterprise');
CREATE TABLE public.organizations (id uuid PRIMARY KEY, name text,
  subscription_plan public.subscription_plan DEFAULT 'starter',
  subscription_expires_at timestamptz, updated_at timestamptz);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, organization_id uuid);
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE TABLE public.plans (
  id text PRIMARY KEY, name text NOT NULL, description text,
  price_monthly numeric(10,2) NOT NULL DEFAULT 0, price_yearly numeric(10,2),
  currency text NOT NULL DEFAULT 'USD',
  max_stores int, max_users int, max_products int, max_sales_per_month int,
  has_advanced_reports boolean NOT NULL DEFAULT false, has_exports boolean NOT NULL DEFAULT false,
  has_supplier_management boolean NOT NULL DEFAULT false, has_offline_advanced boolean NOT NULL DEFAULT false,
  has_api_access boolean NOT NULL DEFAULT false, has_priority_support boolean NOT NULL DEFAULT false,
  has_custom_branding boolean NOT NULL DEFAULT false, has_multi_currency boolean NOT NULL DEFAULT false,
  has_ai_assistant boolean NOT NULL DEFAULT false, has_loyalty_program boolean NOT NULL DEFAULT false,
  sort_order int NOT NULL DEFAULT 0, is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE public.subscriptions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid UNIQUE NOT NULL, plan_id text NOT NULL REFERENCES public.plans(id), status text,
  current_period_start timestamptz, current_period_end timestamptz, trial_ends_at timestamptz,
  grace_period_ends_at timestamptz, cancelled_at timestamptz,
  created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE public.subscription_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid, event_type text, from_plan text, to_plan text, performed_by uuid, metadata jsonb);
CREATE TABLE public.feature_flags (feature_key text PRIMARY KEY, allowed_plans text[] NOT NULL);
CREATE FUNCTION public.is_super_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role = 'super_admin') $$;
CREATE FUNCTION public.get_user_organization_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT organization_id FROM public.profiles WHERE user_id = auth.uid() $$;
CREATE FUNCTION public.get_plans() RETURNS SETOF public.plans LANGUAGE sql SECURITY DEFINER AS $$
  SELECT * FROM public.plans WHERE is_active ORDER BY sort_order $$;
ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Plans are publicly readable" ON public.plans FOR SELECT USING (TRUE);
GRANT SELECT ON public.plans TO anon, authenticated;
GRANT SELECT ON public.subscriptions TO authenticated;
INSERT INTO public.plans (id, name, price_monthly, price_yearly, currency, max_stores, max_users, max_products, max_sales_per_month, sort_order, is_active) VALUES
  ('pilot_national', 'Pilot National', 0, NULL, 'USD', NULL, NULL, NULL, NULL, 0, true),
  ('starter', 'Essai gratuit', 0, NULL, 'USD', 1, 2, 2000, 500, 1, false),
  ('croissance', 'Croissance', 39.90, 399, 'EUR', 1, 5, 20000, NULL, 2, true),
  ('enterprise', 'Enterprise', 99.90, 999, 'EUR', NULL, NULL, NULL, NULL, 3, true);
INSERT INTO public.feature_flags VALUES
  ('pos', '{starter,croissance,enterprise}'), ('stock_management', '{starter,croissance,enterprise}'),
  ('customer_credit', '{starter,croissance,enterprise}'), ('basic_reports', '{starter,croissance,enterprise}'),
  ('exports', '{croissance,enterprise}'), ('loyalty_program', '{enterprise}');
INSERT INTO public.organizations (id, name) VALUES ('${ORG}', 'Boutique'), ('${PILOT_ORG}', 'Pilote');
INSERT INTO public.profiles VALUES ('${ADMIN}', '${ORG}'), ('${PILOT}', '${PILOT_ORG}');
INSERT INTO public.user_roles VALUES ('${SUPER}', 'super_admin'), ('${ADMIN}', 'admin'), ('${PILOT}', 'admin');
INSERT INTO public.profiles VALUES ${[...Object.values(STAFF), NO_ROLE].map((id) => `('${id}', '${ORG}')`).join(", ")};
INSERT INTO public.user_roles VALUES ${Object.entries(STAFF).map(([role, id]) => `('${id}', '${role}')`).join(", ")};
INSERT INTO public.subscriptions (organization_id, plan_id, status) VALUES
  ('${ORG}', 'starter', 'trialing'), ('${PILOT_ORG}', 'pilot_national', 'active');
`;

function docker(...args: string[]) {
  return execFileSync("docker", args, { encoding: "utf8", timeout: 90_000 }).trim();
}

describe("MKP-017 grille GNF sur PostgreSQL", () => {
  let container: string | undefined;
  let db: pg.Client;
  let legacyError: { code?: string } | undefined;

  const as = async (role: "anon" | "authenticated", userId: string, query: string) => {
    await db.query("BEGIN");
    try {
      await db.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [userId]);
      await db.query(`SET LOCAL ROLE ${role}`);
      return (await db.query(query)).rows;
    } finally {
      await db.query("ROLLBACK");
    }
  };
  const activate = async (userId: string, plan: string, org = ORG, duration = "1_month") => {
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [userId]);
    return (await db.query(
      "SELECT public.admin_update_organization_subscription($1, $2, $3, 'MM-TEST-001', 'test') AS r",
      [org, plan, duration])).rows[0].r;
  };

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
    // Témoin : l'ancienne RPC échoue sur l'enum, avant la migration.
    await db.query(LEGACY_RPC);
    legacyError = await activate(SUPER, "croissance").then(() => undefined, (error) => error);
    // Rejouées deux fois : idempotentes.
    for (let i = 0; i < 2; i++) {
      await db.query(sql("20261227100000_mkp017_essentiel_enum.sql"));
      await db.query(sql("20261227100100_mkp017_grille_gnf.sql"));
    }
  }, 180_000);

  afterAll(async () => {
    await db?.end().catch(() => undefined);
    if (container) docker("rm", "-f", container);
  }, 30_000);

  it("témoin : l'activation manuelle échouait avant la migration", () => {
    expect(legacyError?.code).toBe("42804");
  });

  it("ne propose au public que les trois forfaits, en GNF", async () => {
    const rows = await as("anon", "", "SELECT id, price_monthly::int AS m, price_yearly::int AS y, currency, max_stores, max_users FROM public.get_plans()");
    expect(rows).toEqual([
      { id: "essentiel", m: 195000, y: 1950000, currency: "GNF", max_stores: 1, max_users: 2 },
      { id: "croissance", m: 390000, y: 3900000, currency: "GNF", max_stores: 3, max_users: 10 },
      { id: "enterprise", m: 665000, y: 6650000, currency: "GNF", max_stores: null, max_users: null },
    ]);
  });

  it("masque le pilote en lecture directe, sauf pour son abonné et le super_admin", async () => {
    const ids = async (role: "anon" | "authenticated", user: string) =>
      (await as(role, user, "SELECT id FROM public.plans ORDER BY sort_order")).map((r) => r.id);
    const open = ["essentiel", "croissance", "enterprise"];
    expect(await ids("anon", "")).toEqual(open);
    expect(await ids("authenticated", ADMIN)).toEqual(["starter", ...open]);
    expect(await ids("authenticated", PILOT)).toEqual(["pilot_national", ...open]);
    expect(await ids("authenticated", SUPER)).toEqual(["pilot_national", "starter", ...open]);
  });

  it("conserve l'abonnement pilote et ouvre les fonctions de base à Essentiel", async () => {
    const { rows } = await db.query("SELECT plan_id, status FROM public.subscriptions WHERE organization_id = $1", [PILOT_ORG]);
    expect(rows).toEqual([{ plan_id: "pilot_national", status: "active" }]);
    const flags = await db.query("SELECT feature_key FROM public.feature_flags WHERE cardinality(array_positions(allowed_plans, 'essentiel')) = 1 ORDER BY 1");
    expect(flags.rows.map((r) => r.feature_key)).toEqual(["basic_reports", "customer_credit", "pos", "stock_management"]);
  });

  it.each(["essentiel", "croissance", "enterprise"])("le super_admin active %s et le cache suit", async (plan) => {
    expect(await activate(SUPER, plan)).toMatchObject({ success: true, plan_id: plan });
    const { rows } = await db.query("SELECT s.plan_id, s.status, o.subscription_plan::text AS cache FROM public.subscriptions s JOIN public.organizations o ON o.id = s.organization_id WHERE o.id = $1", [ORG]);
    expect(rows).toEqual([{ plan_id: plan, status: "active", cache: plan }]);
    const events = await db.query("SELECT metadata->>'payment_reference' AS ref FROM public.subscription_events WHERE to_plan = $1", [plan]);
    expect(events.rows).toEqual([{ ref: "MM-TEST-001" }]);
  });

  it("peut prolonger le pilote (absent de l'enum) sans erreur", async () => {
    expect(await activate(SUPER, "pilot_national", PILOT_ORG, "3_months")).toMatchObject({ success: true, event_type: "renewed" });
  });

  it.each([
    ["admin de l'organisation visée", ADMIN], ["admin d'une autre organisation", PILOT],
    ["manager", STAFF.manager], ["vendeur", STAFF.vendeur], ["comptable", STAFF.comptable],
    ["compte sans rôle", NO_ROLE], ["session sans utilisateur", ""],
  ])("refuse l'activation : %s, sans rien écrire", async (_label, user) => {
    const state = async () => (await db.query("SELECT (SELECT json_agg(s ORDER BY s.id) FROM public.subscriptions s) AS subs, (SELECT json_agg(o ORDER BY o.id) FROM public.organizations o) AS orgs, (SELECT count(*) FROM public.subscription_events) AS events")).rows[0];
    const before = await state();
    await expect(activate(user, "enterprise")).rejects.toThrow(/Accès refusé/);
    expect(await state()).toEqual(before);
  });

  it("refuse un forfait inconnu", async () => {
    await expect(activate(SUPER, "gratuit")).rejects.toThrow(/Plan invalide/);
  });
});
