/**
 * MKP-011 — les points de fidélité ne s'écrivent plus en direct, vérifié sur
 * PostgreSQL réel.
 *
 * Le harnais reproduit les droits par défaut de Supabase, applique la
 * migration fidélité d'origine (politiques d'écriture ouvertes à tout membre),
 * prouve la faille, puis applique le verrouillage MKP-011.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ORG = "10000000-0000-4000-8000-000000000001";
const OTHER_ORG = "10000000-0000-4000-8000-000000000002";
const ADMIN = "30000000-0000-4000-8000-000000000001";
const MANAGER = "30000000-0000-4000-8000-000000000002";
const SELLER = "30000000-0000-4000-8000-000000000003";
const OTHER_ADMIN = "30000000-0000-4000-8000-000000000004";
const CUSTOMER = "50000000-0000-4000-8000-000000000001";
const OTHER_CUSTOMER = "50000000-0000-4000-8000-000000000002";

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
-- Droits par défaut de Supabase : tout nouvel objet est ouvert à anon/authenticated.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;
CREATE TABLE public.organizations (id uuid PRIMARY KEY, name text NOT NULL);
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id), user_id uuid UNIQUE,
  organization_id uuid REFERENCES public.organizations(id)
);
CREATE TABLE public.user_roles (user_id uuid NOT NULL, role public.app_role NOT NULL);
CREATE TABLE public.customers (id uuid PRIMARY KEY, organization_id uuid NOT NULL, name text, phone text);
CREATE TABLE public.sales (id uuid PRIMARY KEY, organization_id uuid NOT NULL);
CREATE TABLE public.products (id uuid PRIMARY KEY, organization_id uuid NOT NULL);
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
CREATE FUNCTION public.update_stock_transfers_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
GRANT USAGE ON SCHEMA public TO anon, authenticated;
`;

const SEED = `
INSERT INTO auth.users (id) VALUES ('${ADMIN}'), ('${MANAGER}'), ('${SELLER}'), ('${OTHER_ADMIN}');
INSERT INTO public.organizations VALUES ('${ORG}', 'Diallo Test'), ('${OTHER_ORG}', 'Autre');
INSERT INTO public.profiles VALUES ('${ADMIN}', '${ADMIN}', '${ORG}'), ('${MANAGER}', '${MANAGER}', '${ORG}'),
  ('${SELLER}', '${SELLER}', '${ORG}'), ('${OTHER_ADMIN}', '${OTHER_ADMIN}', '${OTHER_ORG}');
INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin'), ('${MANAGER}', 'manager'),
  ('${SELLER}', 'vendeur'), ('${OTHER_ADMIN}', 'admin');
INSERT INTO public.customers VALUES ('${CUSTOMER}', '${ORG}', 'Fatou', '620000001'),
  ('${OTHER_CUSTOMER}', '${OTHER_ORG}', 'Ailleurs', '620000002');
INSERT INTO public.loyalty_accounts (organization_id, customer_id, points_balance, total_points_earned)
  VALUES ('${ORG}', '${CUSTOMER}', 10, 10);
-- Écrivain légitime : une fonction SECURITY DEFINER, comme earn_loyalty_points_for_sale.
CREATE FUNCTION public.test_definer_credit(p_customer uuid, p_points integer) RETURNS integer
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.loyalty_accounts SET points_balance = points_balance + p_points
  WHERE customer_id = p_customer AND organization_id = public.get_user_organization_id()
  RETURNING points_balance
$$;
`;

function docker(...args: string[]) {
  return execFileSync("docker", args, { encoding: "utf8", timeout: 90_000 }).trim();
}

const migration = (file: string) => readFileSync(path.join(process.cwd(), "supabase/migrations", file), "utf8");

describe("MKP-011 verrouillage des écritures de fidélité sur PostgreSQL", () => {
  let container: string | undefined;
  let db: pg.Client;

  /** Exécute sql sous le rôle authenticated avec l'utilisateur donné, dans une transaction annulée. */
  async function as<T = Record<string, unknown>>(user: string, sql: string): Promise<{ rows: T[]; rowCount: number }> {
    await db.query("BEGIN");
    try {
      await db.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [user]);
      await db.query("SET LOCAL ROLE authenticated");
      const res = await db.query(sql);
      return { rows: res.rows as T[], rowCount: res.rowCount ?? 0 };
    } finally {
      await db.query("ROLLBACK");
    }
  }

  const balance = async () =>
    Number((await db.query(`SELECT points_balance FROM public.loyalty_accounts WHERE customer_id = '${CUSTOMER}'`)).rows[0].points_balance);

  beforeAll(async () => {
    container = docker("run", "--rm", "-d", "-p", "127.0.0.1::5432",
      "-e", "POSTGRES_PASSWORD=postgres", "postgres:16");
    const match = /^127\.0\.0\.1:(\d+)$/.exec(docker("port", container, "5432/tcp"));
    if (!match) throw new Error("Port PostgreSQL MKP-011 introuvable");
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
    await db.query(migration("20260702180000_loyalty_program.sql"));
    await db.query(SEED);
  }, 120_000);

  afterAll(async () => {
    await db?.end().catch(() => undefined);
    if (container) docker("rm", "-f", container);
  });

  it("avant MKP-011 : un vendeur peut gonfler un solde de points en direct (faille prouvée)", async () => {
    const res = await as(SELLER, `UPDATE public.loyalty_accounts SET points_balance = 999999 WHERE customer_id = '${CUSTOMER}' RETURNING points_balance`);
    expect(res.rowCount).toBe(1);
    expect(await balance()).toBe(10); // transaction annulée
  });

  describe("après la migration MKP-011", () => {
    beforeAll(async () => {
      await db.query(migration("20261222090000_mkp011_loyalty_write_lockdown.sql"));
    });

    it("la migration est rejouable sans erreur", async () => {
      await db.query(migration("20261222090000_mkp011_loyalty_write_lockdown.sql"));
    });

    it.each([SELLER, MANAGER, ADMIN])("refuse la mise à jour directe du solde (%s)", async (user) => {
      await expect(as(user, `UPDATE public.loyalty_accounts SET points_balance = 999999 WHERE customer_id = '${CUSTOMER}'`))
        .rejects.toThrow(/permission denied/);
      expect(await balance()).toBe(10);
    });

    it("refuse la création directe de comptes et de mouvements de points", async () => {
      await expect(as(SELLER, `INSERT INTO public.loyalty_accounts (organization_id, customer_id, points_balance)
        VALUES ('${ORG}', gen_random_uuid(), 500)`)).rejects.toThrow(/permission denied/);
      await expect(as(SELLER, `INSERT INTO public.loyalty_transactions (organization_id, account_id, customer_id, type, points, balance_after)
        SELECT organization_id, id, customer_id, 'bonus', 500, 510 FROM public.loyalty_accounts LIMIT 1`))
        .rejects.toThrow(/permission denied/);
      await expect(as(SELLER, `DELETE FROM public.loyalty_transactions`)).rejects.toThrow(/permission denied/);
    });

    it("laisse les membres lire les soldes de leur organisation, pas ceux d'une autre", async () => {
      const own = await as(SELLER, `SELECT points_balance FROM public.loyalty_accounts`);
      expect(own.rows).toEqual([{ points_balance: 10 }]);
      const other = await as(OTHER_ADMIN, `SELECT points_balance FROM public.loyalty_accounts`);
      expect(other.rows).toEqual([]);
    });

    it("laisse les fonctions SECURITY DEFINER créditer les points", async () => {
      const res = await as<{ test_definer_credit: number }>(SELLER, `SELECT public.test_definer_credit('${CUSTOMER}', 5)`);
      expect(res.rows[0].test_definer_credit).toBe(15);
    });

    it("réserve les récompenses aux administrateurs et gérants de l'organisation", async () => {
      const insert = (org: string) => `INSERT INTO public.loyalty_rewards (organization_id, name, points_required, reward_value)
        VALUES ('${org}', 'Remise 5 000 GNF', 100, 5000) RETURNING id`;
      expect((await as(ADMIN, insert(ORG))).rowCount).toBe(1);
      expect((await as(MANAGER, insert(ORG))).rowCount).toBe(1);
      await expect(as(SELLER, insert(ORG))).rejects.toThrow(/row-level security/);
      await expect(as(OTHER_ADMIN, insert(ORG))).rejects.toThrow(/row-level security/);

      await db.query(`INSERT INTO public.loyalty_rewards (organization_id, name, points_required) VALUES ('${ORG}', 'Sac offert', 300)`);
      expect((await as(SELLER, `UPDATE public.loyalty_rewards SET points_required = 1`)).rowCount).toBe(0);
      expect((await as(SELLER, `DELETE FROM public.loyalty_rewards`)).rowCount).toBe(0);
      expect((await as(OTHER_ADMIN, `UPDATE public.loyalty_rewards SET points_required = 1`)).rowCount).toBe(0);
      expect((await as(MANAGER, `UPDATE public.loyalty_rewards SET points_required = 250`)).rowCount).toBe(1);
      await expect(as(ADMIN, `UPDATE public.loyalty_rewards SET organization_id = '${OTHER_ORG}'`))
        .rejects.toThrow(/row-level security/);
    });

    it("n'accorde aucune écriture à anon", async () => {
      await db.query("BEGIN");
      try {
        await db.query("SET LOCAL ROLE anon");
        await expect(db.query(`INSERT INTO public.loyalty_rewards (organization_id, name, points_required) VALUES ('${ORG}', 'x', 1)`))
          .rejects.toThrow(/permission denied/);
      } finally {
        await db.query("ROLLBACK");
      }
    });
  });
});
