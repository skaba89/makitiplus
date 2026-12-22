/**
 * MKP-011 partie 2 — points utilisés en remise à la caisse, sur PostgreSQL réel.
 *
 * Migrations fidélité réelles (origine, G14, verrouillage, utilisation) ;
 * create_sale_with_limit est remplacée par un double minimal qui garde son
 * contrat utile ici : insertion de la vente, rejeu idempotent par numéro.
 * Le plafond de remise G15 est reproduit sur discount_amount seul.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const ORG = "10000000-0000-4000-8000-000000000001";
const OTHER_ORG = "10000000-0000-4000-8000-000000000002";
const ADMIN = "30000000-0000-4000-8000-000000000001";
const SELLER = "30000000-0000-4000-8000-000000000003";
const OTHER_ADMIN = "30000000-0000-4000-8000-000000000004";
const CUSTOMER = "50000000-0000-4000-8000-000000000001";
const PHONE = "620000001";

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
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;
CREATE TABLE public.organizations (id uuid PRIMARY KEY, name text NOT NULL);
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id), user_id uuid UNIQUE,
  organization_id uuid REFERENCES public.organizations(id)
);
CREATE TABLE public.user_roles (user_id uuid NOT NULL, role public.app_role NOT NULL);
CREATE TABLE public.customers (id uuid PRIMARY KEY, organization_id uuid NOT NULL, name text, phone text);
CREATE TABLE public.products (id uuid PRIMARY KEY, organization_id uuid NOT NULL);
CREATE TABLE public.sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, user_id uuid,
  sale_number text NOT NULL, subtotal numeric, tax_amount numeric, total_amount numeric NOT NULL,
  discount_amount numeric NOT NULL DEFAULT 0, payment_method text, customer_id uuid, customer_phone text,
  UNIQUE (organization_id, sale_number)
);
ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY;
CREATE POLICY sales_insert ON public.sales FOR INSERT TO authenticated
  WITH CHECK (organization_id = (SELECT organization_id FROM public.profiles WHERE user_id = auth.uid()));
CREATE POLICY sales_select ON public.sales FOR SELECT TO authenticated
  USING (organization_id = (SELECT organization_id FROM public.profiles WHERE user_id = auth.uid()));
CREATE POLICY sales_update ON public.sales FOR UPDATE TO authenticated
  USING (organization_id = (SELECT organization_id FROM public.profiles WHERE user_id = auth.uid()));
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
-- Plafond G15 reproduit : un vendeur ne peut accorder aucune remise manuelle.
CREATE FUNCTION public.test_discount_ceiling() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF COALESCE(NEW.discount_amount, 0) > 0 AND NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'plafond_remise' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sales_enforce_discount_ceiling BEFORE INSERT OR UPDATE OF discount_amount, subtotal
  ON public.sales FOR EACH ROW EXECUTE FUNCTION public.test_discount_ceiling();
-- Double minimal de create_sale_with_limit (signature R90-06, 15 arguments).
CREATE FUNCTION public.create_sale_with_limit(
  p_sale_number TEXT, p_subtotal NUMERIC, p_total_amount NUMERIC, p_items JSONB,
  p_tax_amount NUMERIC DEFAULT 0, p_payment_method TEXT DEFAULT 'cash', p_amount_paid NUMERIC DEFAULT 0,
  p_change_amount NUMERIC DEFAULT 0, p_customer_name TEXT DEFAULT NULL, p_customer_phone TEXT DEFAULT NULL,
  p_seller_name TEXT DEFAULT NULL, p_discount_amount NUMERIC DEFAULT 0, p_store_id UUID DEFAULT NULL,
  p_payment_reference TEXT DEFAULT NULL, p_payments JSONB DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid; v_org uuid := public.get_user_organization_id();
BEGIN
  SELECT id INTO v_id FROM public.sales WHERE organization_id = v_org AND sale_number = p_sale_number;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  IF (p_items->0->>'product_id') = 'rupture' THEN RAISE EXCEPTION 'Stock insuffisant'; END IF;
  INSERT INTO public.sales (organization_id, user_id, sale_number, subtotal, tax_amount, total_amount,
    discount_amount, payment_method, customer_phone)
  VALUES (v_org, auth.uid(), p_sale_number, p_subtotal, p_tax_amount, p_total_amount,
    p_discount_amount, p_payment_method, p_customer_phone)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;
GRANT USAGE ON SCHEMA public TO anon, authenticated;
`;

const SEED = `
INSERT INTO auth.users (id) VALUES ('${ADMIN}'), ('${SELLER}'), ('${OTHER_ADMIN}');
INSERT INTO public.organizations VALUES ('${ORG}', 'Diallo Test'), ('${OTHER_ORG}', 'Autre');
INSERT INTO public.profiles VALUES ('${ADMIN}', '${ADMIN}', '${ORG}'), ('${SELLER}', '${SELLER}', '${ORG}'),
  ('${OTHER_ADMIN}', '${OTHER_ADMIN}', '${OTHER_ORG}');
INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin'), ('${SELLER}', 'vendeur'), ('${OTHER_ADMIN}', 'admin');
INSERT INTO public.customers VALUES ('${CUSTOMER}', '${ORG}', 'Fatou', '${PHONE}'),
  (gen_random_uuid(), '${OTHER_ORG}', 'Homonyme ailleurs', '${PHONE}');
`;

function docker(...args: string[]) {
  return execFileSync("docker", args, { encoding: "utf8", timeout: 90_000 }).trim();
}
const migration = (file: string) => readFileSync(path.join(process.cwd(), "supabase/migrations", file), "utf8");

describe("MKP-011 utilisation des points à la caisse sur PostgreSQL", () => {
  let container: string | undefined;
  let db: pg.Client;
  let seq = 0;

  async function as<T = Record<string, unknown>>(user: string, sql: string, params: unknown[] = []) {
    await db.query("BEGIN");
    try {
      await db.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [user]);
      await db.query("SET LOCAL ROLE authenticated");
      const res = await db.query(sql, params);
      await db.query("COMMIT");
      return res.rows as T[];
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    }
  }

  const balance = async () => Number((await db.query(
    `SELECT points_balance FROM public.loyalty_accounts WHERE customer_id = '${CUSTOMER}'`)).rows[0]?.points_balance ?? 0);

  /** Vente de 85 000 GNF (sous-total 85 000, sans taxe) payée en partie avec des points. */
  const sell = (user: string, points: number, opts: { saleNumber?: string; total?: number; discount?: number;
    method?: string; phone?: string; items?: unknown[] } = {}) => {
    const saleNumber = opts.saleNumber ?? `VTE-R-${++seq}`;
    const total = opts.total ?? 85000 - (opts.discount ?? 0) - points * 100;
    return as<{ id: string }>(user,
      `SELECT public.create_sale_redeeming_loyalty($1, $2, 85000, $3, $4::jsonb, 0, $5, $3, 0, 'Fatou', $6, 'Moussa', $7) AS id`,
      [points, saleNumber, total, JSON.stringify(opts.items ?? [{ product_id: "p1", quantity: 1 }]),
        opts.method ?? "cash", opts.phone ?? PHONE, opts.discount ?? 0]).then((r) => ({ saleNumber, id: r[0].id }));
  };

  beforeAll(async () => {
    container = docker("run", "--rm", "-d", "-p", "127.0.0.1::5432", "-e", "POSTGRES_PASSWORD=postgres", "postgres:16");
    const match = /^127\.0\.0\.1:(\d+)$/.exec(docker("port", container, "5432/tcp"));
    if (!match) throw new Error("Port PostgreSQL MKP-011 introuvable");
    for (let attempt = 1; ; attempt++) {
      db = new pg.Client({ host: "127.0.0.1", port: Number(match[1]), database: "postgres", user: "postgres",
        password: "postgres", connectionTimeoutMillis: 1000, ssl: false });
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
    for (const file of [
      "20260702180000_loyalty_program.sql",
      "20261211230100_g14_payment_reminders_loyalty.sql",
      "20261222090000_mkp011_loyalty_write_lockdown.sql",
      "20261222120000_mkp011_loyalty_redeem_at_pos.sql",
      "20261222120000_mkp011_loyalty_redeem_at_pos.sql", // rejouable
    ]) await db.query(migration(file));
    await db.query(SEED);
    await as(ADMIN, "SELECT public.set_loyalty_program(true, 1000)");
  }, 120_000);

  afterAll(async () => {
    await db?.end().catch(() => undefined);
    if (container) docker("rm", "-f", container);
  });

  beforeEach(async () => {
    await db.query(`INSERT INTO public.loyalty_accounts (organization_id, customer_id, points_balance, total_points_earned)
      VALUES ('${ORG}', '${CUSTOMER}', 300, 300)
      ON CONFLICT (organization_id, customer_id) DO UPDATE SET points_balance = 300`);
    await as(ADMIN, "SELECT public.set_loyalty_point_value(100)");
  });

  it("refuse tant que la valeur d'un point n'est pas fixée", async () => {
    await as(ADMIN, "SELECT public.set_loyalty_point_value(NULL)");
    const quote = await as<{ q: { available: boolean; reason: string } }>(SELLER,
      "SELECT public.get_loyalty_redeem_quote($1) AS q", [PHONE]);
    expect(quote[0].q).toMatchObject({ available: false, reason: "redeem_disabled" });
    await expect(sell(SELLER, 10)).rejects.toThrow(/fidelite_desactivee/);
    expect(await balance()).toBe(300);
  });

  it("donne le solde et la valeur d'un point au vendeur", async () => {
    const quote = await as<{ q: Record<string, unknown> }>(SELLER, "SELECT public.get_loyalty_redeem_quote($1) AS q", [PHONE]);
    expect(quote[0].q).toEqual({ available: true, reason: "ok", balance: 300, point_value_minor: 100 });
  });

  it("débite les points et enregistre la remise fidélité dans la même transaction, malgré un plafond de remise nul", async () => {
    const sale = await sell(SELLER, 200);
    expect(await balance()).toBe(100);
    const row = (await db.query("SELECT total_amount, discount_amount, loyalty_points_redeemed, loyalty_discount_amount FROM public.sales WHERE id = $1", [sale.id])).rows[0];
    expect(row).toEqual({ total_amount: "65000", discount_amount: "0", loyalty_points_redeemed: 200, loyalty_discount_amount: "20000.00" });
    const tx = (await db.query("SELECT points, balance_after, amount_minor, sale_id FROM public.loyalty_transactions WHERE sale_number = $1 AND type = 'redeem'", [sale.saleNumber])).rows[0];
    expect(tx).toEqual({ points: -200, balance_after: 100, amount_minor: "20000", sale_id: sale.id });
  });

  it("le plafond de remise du vendeur s'applique toujours à la remise manuelle", async () => {
    await expect(sell(SELLER, 10, { discount: 5000 })).rejects.toThrow(/plafond_remise/);
    expect(await balance()).toBe(300);
  });

  it("rejeu identique : un seul débit ; rejeu avec un autre nombre de points : conflit", async () => {
    const first = await sell(SELLER, 50);
    const replay = await sell(SELLER, 50, { saleNumber: first.saleNumber });
    expect(replay.id).toBe(first.id);
    expect(await balance()).toBe(250);
    await expect(sell(SELLER, 60, { saleNumber: first.saleNumber })).rejects.toMatchObject({ code: "23505" });
    expect(await balance()).toBe(250);
  });

  it("refuse un total calculé avec une ancienne valeur du point", async () => {
    await as(ADMIN, "SELECT public.set_loyalty_point_value(150)");
    await expect(sell(SELLER, 100, { total: 75000 })).rejects.toThrow(/total_fidelite_incoherent/);
    expect(await balance()).toBe(300);
    await expect(sell(SELLER, 100, { total: 70000 })).resolves.toBeDefined();
    expect(await balance()).toBe(200);
  });

  it("rien n'est débité si la vente échoue", async () => {
    await expect(sell(SELLER, 100, { items: [{ product_id: "rupture", quantity: 1 }] })).rejects.toThrow(/Stock insuffisant/);
    expect(await balance()).toBe(300);
  });

  it.each([
    ["solde insuffisant", 301, {}, /points_insuffisants/],
    ["points nuls", 0, {}, /points_invalides/],
    ["remise supérieure au reste à payer", 900, { total: 0 }, /remise_fidelite_excessive/],
    ["vente à crédit", 10, { method: "credit" }, /points_et_credit_incompatibles/],
    ["client inconnu", 10, { phone: "629999999" }, /client_fidelite_introuvable/],
  ] as const)("refuse : %s", async (_label, points, opts, error) => {
    await expect(sell(SELLER, points, opts)).rejects.toThrow(error);
    expect(await balance()).toBe(300);
  });

  it("le même numéro ne résout que le client de l'organisation de l'appelant", async () => {
    const quote = await as<{ q: { available: boolean; reason: string } }>(OTHER_ADMIN,
      "SELECT public.get_loyalty_redeem_quote($1) AS q", [PHONE]);
    expect(quote[0].q).toMatchObject({ reason: "redeem_disabled" });
    await expect(sell(OTHER_ADMIN, 10)).rejects.toThrow(/fidelite_desactivee/);
    expect(await balance()).toBe(300);
  });

  it("les colonnes fidélité d'une vente ne s'écrivent pas en direct", async () => {
    await expect(as(ADMIN, `INSERT INTO public.sales (organization_id, sale_number, total_amount, loyalty_discount_amount)
      VALUES ('${ORG}', 'VTE-FORGE', 1, 50000)`)).rejects.toThrow(/remise_fidelite_reservee/);
    const sale = await sell(SELLER, 10);
    await expect(as(ADMIN, "UPDATE public.sales SET loyalty_discount_amount = 0 WHERE id = $1", [sale.id]))
      .rejects.toThrow(/remise_fidelite_reservee/);
  });

  it("seul le personnel habilité fixe la valeur d'un point", async () => {
    await expect(as(SELLER, "SELECT public.set_loyalty_point_value(500)")).rejects.toThrow(/forbidden/);
    await expect(as(ADMIN, "SELECT public.set_loyalty_point_value(0)")).rejects.toThrow(/invalid_amount/);
  });

  it("anon ne peut rien appeler", async () => {
    await db.query("BEGIN");
    try {
      await db.query("SET LOCAL ROLE anon");
      await expect(db.query("SELECT public.get_loyalty_redeem_quote('620000001')")).rejects.toThrow(/permission denied/);
    } finally {
      await db.query("ROLLBACK");
    }
  });
});
