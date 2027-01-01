/**
 * Facturation mensuelle des abonnements sur un vrai PostgreSQL.
 *
 * Le corpus vient du module Python de référence (champ `source`) : suites d'opérations
 * tirées au hasard, avec le compte, les factures et le retard attendus à chaque étape.
 * Données inventées, aucun paiement réel.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");
const MIGRATION = read("supabase/migrations/20270101060000_saas_billing_invoices.sql")
  + read("supabase/migrations/20270101080000_saas_billing_daily_run.sql");

interface Step {
  day: string;
  op: string;
  ok: boolean;
  plan?: string;
  month?: string;
  invoice?: number;
  n?: number;
  amount?: number;
  reverses?: number;
  booked?: number;
  account: unknown[];
  invoices: unknown[][];
  state: unknown[];
}
const CORPUS = JSON.parse(read("src/test/fixtures/saas-billing-corpus.json")) as {
  prices: Record<string, number>;
  scenarios: Step[][];
};

const uuid = (block: number, n: number) => `${String(block).padStart(8, "0")}-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SUPER = uuid(1, 1);
const ADMIN = uuid(1, 2);
const SELLER = uuid(1, 3);
const OTHER_ADMIN = uuid(1, 4);
const ORG = uuid(2, 1);
const OTHER = uuid(2, 2);

const HARNESS = `
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
CREATE TYPE public.app_role AS ENUM ('super_admin', 'admin', 'manager', 'vendeur', 'comptable');
CREATE TYPE public.subscription_plan AS ENUM ('starter', 'essentiel', 'croissance', 'enterprise');
CREATE TABLE public.organizations (id uuid PRIMARY KEY, name text,
  subscription_plan public.subscription_plan DEFAULT 'starter', subscription_expires_at timestamptz, updated_at timestamptz);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, organization_id uuid);
CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
CREATE TABLE public.plans (id text PRIMARY KEY, price_monthly numeric(10,2) NOT NULL, currency text NOT NULL,
  is_active boolean NOT NULL DEFAULT true);
CREATE TABLE public.subscriptions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid UNIQUE NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  plan_id text NOT NULL REFERENCES public.plans(id), status text NOT NULL DEFAULT 'active',
  current_period_start timestamptz NOT NULL DEFAULT now(), current_period_end timestamptz NOT NULL DEFAULT now(),
  trial_ends_at timestamptz, grace_period_ends_at timestamptz, cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.subscription_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid,
  event_type text, from_plan text, to_plan text, performed_by uuid, metadata jsonb, created_at timestamptz DEFAULT now());
CREATE TABLE public.stripe_customers (organization_id uuid PRIMARY KEY, stripe_subscription_id text, updated_at timestamptz);
CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role) $$;
CREATE FUNCTION public.is_super_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT public.has_role(auth.uid(), 'super_admin') $$;
CREATE FUNCTION public.get_user_organization_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT organization_id FROM public.profiles WHERE user_id = auth.uid() $$;
INSERT INTO public.plans VALUES ('starter', 0, 'GNF', true), ('pilot_national', 0, 'USD', true), ('ancien', 29.90, 'EUR', true),
  ('essentiel', 195000, 'GNF', true), ('croissance', 390000, 'GNF', true), ('enterprise', 665000, 'GNF', true),
  ('retire', 100000, 'GNF', false);
INSERT INTO public.organizations (id, name) VALUES ('${ORG}', 'Boutique'), ('${OTHER}', 'Autre');
INSERT INTO public.profiles VALUES ('${ADMIN}', '${ORG}'), ('${SELLER}', '${ORG}'), ('${OTHER_ADMIN}', '${OTHER}');
INSERT INTO public.user_roles VALUES ('${SUPER}', 'super_admin'), ('${ADMIN}', 'admin'), ('${SELLER}', 'vendeur'), ('${OTHER_ADMIN}', 'admin');
INSERT INTO public.subscriptions (organization_id, plan_id) VALUES ('${ORG}', 'starter'), ('${OTHER}', 'pilot_national');
`;

function docker(...args: string[]) {
  return execFileSync("docker", args, { encoding: "utf8", timeout: 90_000 }).trim();
}

describe("Facturation des abonnements sur PostgreSQL", () => {
  let container: string | undefined;
  let db: pg.Client;
  let settings: pg.ClientConfig;

  beforeAll(async () => {
    container = docker("run", "--rm", "-d", "-p", "127.0.0.1::5432", "-e", "POSTGRES_PASSWORD=postgres", "postgres:16");
    const match = /^127\.0\.0\.1:(\d+)$/.exec(docker("port", container, "5432/tcp"));
    if (!match) throw new Error("Missing isolated PostgreSQL port");
    settings = { host: "127.0.0.1", port: Number(match[1]), database: "postgres", user: "postgres", password: "postgres", connectionTimeoutMillis: 1000, ssl: false };
    for (let attempt = 1; ; attempt++) {
      db = new pg.Client(settings);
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

  /** Exécute puis annule : chaque test repart du même état. */
  const sandbox = async <T>(run: () => Promise<T>) => {
    await db.query("BEGIN");
    try {
      return await run();
    } finally {
      await db.query("ROLLBACK");
    }
  };
  /** Code d'erreur, ou null si l'appel réussit. L'échec n'abîme pas la transaction. */
  const attempt = async (query: string, values: unknown[] = []) => {
    await db.query("SAVEPOINT attempt");
    try {
      await db.query(query, values);
      await db.query("RELEASE SAVEPOINT attempt");
      return null;
    } catch (error) {
      await db.query("ROLLBACK TO SAVEPOINT attempt");
      return (error as { code: string }).code;
    }
  };
  const one = async (query: string, values: unknown[] = []) => (await db.query(query, values)).rows[0];
  const login = async (user: string, role = "authenticated") => {
    await db.query("RESET ROLE");
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [user]);
    await db.query(`SET LOCAL ROLE ${role}`);
  };
  const apply = (action: string, plan: string | null, day: string, issued = day, org = ORG) =>
    attempt("SELECT public.saas_billing_apply($1, $2, $3, $4, $5, NULL)", [org, action, plan, day, issued]);
  const record = (id: number, invoice: string, kind: string, amount: number | null, day: string, reverses: number | null = null) =>
    attempt("SELECT public.saas_billing_record($1, $2, $3, $4, $5, $6, NULL, NULL, $5, NULL)", [
      uuid(9, id), invoice, kind, amount, day, reverses === null ? null : uuid(9, reverses)]);
  const invoices = async (org = ORG) =>
    (await db.query(
      `SELECT id, kind, plan_id, period_start::text AS start, period_end::text AS "end", due_date::text AS due, amount::text AS amount
       FROM public.saas_invoices WHERE organization_id = $1 ORDER BY created_at, ctid`, [org])).rows;
  const runDay = async (day: string) => (await one("SELECT public.saas_billing_run_at($1) AS r", [day])).r;
  const subscription = async (org = ORG) =>
    one("SELECT plan_id, status FROM public.subscriptions WHERE organization_id = $1", [org]);

  it("donne les mêmes résultats que le module de référence", async () => {
    await sandbox(async () => {
      for (const [id, price] of Object.entries(CORPUS.prices)) {
        await db.query("INSERT INTO public.plans VALUES ($1, $2, 'GNF', true)", [id, price]);
      }
      const KIND: Record<string, string> = { pay: "payment", bounce: "reversal", credit: "credit_note", refund: "refund" };
      for (const [s, steps] of CORPUS.scenarios.entries()) {
        const org = uuid(3, s);
        await db.query("INSERT INTO public.organizations (id, name) VALUES ($1, 'Corpus')", [org]);
        const known: string[] = [];
        for (const [i, step] of steps.entries()) {
          const label = `scénario ${s}, étape ${i} : ${step.op}`;
          const kind = KIND[step.op];
          const entry = (n: number) => uuid(1000 + s, n);
          const code = kind
            ? await attempt("SELECT public.saas_billing_record($1, $2, $3, $4, $5, $6, NULL, NULL, $5, NULL)", [
                entry(step.n!), known[step.invoice!], kind, step.amount ?? null, step.day, step.reverses ? entry(step.reverses) : null])
            : await apply(step.op, step.plan ?? null, step.month ?? step.day, step.day, org);
          expect(code, label).toBe(step.ok ? null : "22023");
          if (kind && step.ok) {
            const row = await one("SELECT amount::int AS amount FROM public.saas_invoice_entries WHERE id = $1", [entry(step.n!)]);
            expect(row.amount, label).toBe(step.booked);
          }
          const account = await one(
            `SELECT jsonb_build_array(plan_id, price, last_day, next_plan_id, service_end, suspended_on) AS a
             FROM public.saas_billing_accounts WHERE organization_id = $1`, [org]);
          expect(account.a, label).toEqual(step.account);
          const all = (await invoices(org)).filter((row) => !known.includes(row.id));
          expect(all.map((r) => [r.kind, r.plan_id, r.start, r.end, r.due, Number(r.amount)]), label).toEqual(step.invoices);
          known.push(...all.map((row) => row.id));
          const state = await one(
            `SELECT jsonb_build_array(state, overdue_days, unpaid_count, overpaid_count, anomaly_count) AS a
             FROM public.saas_billing_state($1, $2)`, [org, step.day]);
          expect(state.a, label).toEqual(step.state);
        }
      }
    });
  }, 120_000);

  it("suit un client du premier mois à la suspension, puis au retour", async () => {
    await sandbox(async () => {
      expect(await apply("enroll", "croissance", "2027-03-10")).toBeNull();
      const [first] = await invoices();
      expect(Number(first.amount)).toBe(276_774); // 390 000 × 22 / 31
      expect(await record(1, first.id, "payment", 276_774, "2027-03-10")).toBeNull();

      expect(await runDay("2027-04-01")).toMatchObject({ invoiced: 1, suspended: 0, errors: [] });
      expect(await runDay("2027-04-01")).toMatchObject({ invoiced: 0 }); // relancé : rien de plus
      expect(await runDay("2027-04-15")).toMatchObject({ suspended: 0 });
      expect(await subscription()).toEqual({ plan_id: "croissance", status: "active" });
      expect(await runDay("2027-04-16")).toMatchObject({ suspended: 1 });
      expect(await subscription()).toEqual({ plan_id: "croissance", status: "read_only" });
      for (const day of ["2027-05-01", "2027-06-01"]) expect(await runDay(day)).toMatchObject({ invoiced: 0 });

      const [, april] = await invoices();
      expect(await record(2, april.id, "payment", 389_999, "2027-06-16")).toBeNull();
      expect((await subscription()).status).toBe("read_only");
      expect(await record(3, april.id, "payment", 1, "2027-06-16")).toBeNull();
      expect((await subscription()).status).toBe("active"); // dès le paiement
      expect((await invoices()).map((r) => [r.start, Number(r.amount)])).toEqual([
        ["2027-03-10", 276_774], ["2027-04-01", 390_000], ["2027-06-16", 195_000]]);
    });
  });

  it("ne facture pas le mois qui commence suspendu, et rattrape un traitement manqué", async () => {
    await sandbox(async () => {
      await apply("enroll", "essentiel", "2027-07-17");
      expect(await runDay("2027-08-01")).toMatchObject({ invoiced: 0, suspended: 1 });
      await apply("enroll", "essentiel", "2027-07-17", undefined, OTHER);
      const [late] = await invoices(OTHER);
      await record(5, late.id, "payment", Number(late.amount), "2027-07-17");
      expect(await runDay("2027-09-20")).toMatchObject({ invoiced: 2, suspended: 0 });
      expect((await invoices(OTHER)).map((r) => [r.start, r.due])).toEqual([
        ["2027-07-17", "2027-07-17"], ["2027-08-01", "2027-09-20"], ["2027-09-01", "2027-09-20"]]);
    });
  });

  it("clôt l'accès à la fin d'une résiliation, sans nouvelle facture", async () => {
    await sandbox(async () => {
      await apply("enroll", "essentiel", "2027-03-01");
      expect(await apply("cancel", null, "2027-03-05")).toBeNull();
      await runDay("2027-03-10");
      expect((await subscription()).status).toBe("active");
      expect(await runDay("2027-04-01")).toMatchObject({ invoiced: 0, errors: [] });
      expect((await subscription()).status).toBe("cancelled");
    });
  });

  it("isole une organisation en erreur", async () => {
    await sandbox(async () => {
      await apply("enroll", "essentiel", "2027-03-31");
      await apply("enroll", "croissance", "2027-03-31", undefined, OTHER);
      await db.query("UPDATE public.plans SET price_monthly = 0 WHERE id = 'essentiel'");
      expect(await runDay("2027-04-01")).toEqual({
        day: "2027-04-01", invoiced: 1, suspended: 0, errors: [{ organization_id: ORG, code: "22023" }] });
    });
  });

  it("rejoue une écriture sans la doubler, et refuse une clé réutilisée", async () => {
    await sandbox(async () => {
      await apply("enroll", "essentiel", "2027-03-01");
      const [invoice] = await invoices();
      for (let i = 0; i < 2; i++) expect(await record(1, invoice.id, "payment", 195_000, "2027-03-02")).toBeNull();
      expect(await record(1, invoice.id, "payment", 1, "2027-03-02")).toBe("23505");
      expect(await record(1, invoice.id, "refund", null, "2027-03-02")).toBe("23505");
      await record(2, invoice.id, "payment", 195_000, "2027-03-02");
      for (let i = 0; i < 2; i++) expect(await record(3, invoice.id, "refund", null, "2027-03-03")).toBeNull();
      expect(await record(4, invoice.id, "refund", null, "2027-03-03")).toBe("22023");
      const { rows } = await db.query("SELECT kind, amount::int AS amount FROM public.saas_invoice_entries ORDER BY id");
      expect(rows).toEqual([
        { kind: "payment", amount: 195_000 }, { kind: "payment", amount: 195_000 }, { kind: "refund", amount: -195_000 }]);
    });
  });

  it("refuse les écritures incohérentes", async () => {
    await sandbox(async () => {
      await apply("enroll", "essentiel", "2027-03-01");
      await apply("enroll", "essentiel", "2027-03-01", undefined, OTHER);
      const [invoice] = await invoices();
      const [foreign] = await invoices(OTHER);
      await record(1, foreign.id, "payment", 10, "2027-03-02");
      for (const [kind, amount, reverses] of [
        ["payment", 0, null], ["payment", -5, null], ["payment", 1.5, null], ["payment", null, null],
        ["credit_note", 195_000, null], ["credit_note", null, null], ["refund", 5, null], ["autre", 5, null],
        ["reversal", null, null], ["reversal", null, 1], ["reversal", null, 77],
      ] as const) {
        expect(await record(50, invoice.id, kind, amount, "2027-03-02", reverses), `${kind} ${amount}`).toBe("22023");
      }
      // Un paiement ne se date pas dans le futur.
      expect(await attempt(
        "SELECT public.saas_billing_record($1, $2, 'payment', 5, '2027-03-09', NULL, NULL, NULL, '2027-03-02', NULL)",
        [uuid(9, 60), invoice.id])).toBe("22023");
      for (const plan of ["starter", "ancien", "inconnu", null]) {
        expect(await apply("change", plan, "2027-03-02"), String(plan)).toBe("22023");
      }
    });
  });

  it("réserve les opérations au super_admin et n'ouvre aucune écriture directe", async () => {
    await sandbox(async () => {
      const call = "SELECT public.admin_saas_billing_action($1, $2, $3)";
      for (const user of [ADMIN, SELLER]) {
        await login(user);
        expect(await attempt(call, [ORG, "enroll", "essentiel"])).toBe("P0001");
        expect(await attempt("SELECT public.admin_record_saas_entry($1, $1, 'payment', 5)", [uuid(9, 1)])).toBe("P0001");
        expect(await attempt("SELECT * FROM public.admin_saas_billing_overview()")).toBe("P0001");
        for (const internal of [
          "SELECT public.run_saas_billing()", "SELECT public.saas_billing_run_at('2030-01-01')", "SELECT public.process_subscription_lifecycle()",
          `SELECT public.saas_billing_apply('${ORG}', 'enroll', 'essentiel', '2027-01-01', '2027-01-01', NULL)`,
          `INSERT INTO public.saas_billing_accounts (organization_id, plan_id, price, last_day) VALUES ('${ORG}', 'essentiel', 1, '2027-01-01')`,
          "DELETE FROM public.saas_invoice_entries", "UPDATE public.saas_invoices SET amount = 1",
        ]) expect(await attempt(internal), internal).toBe("42501");
      }
      await login("", "anon");
      for (const query of [
        "SELECT * FROM public.saas_invoices", "SELECT * FROM public.admin_saas_billing_overview()",
        `SELECT public.admin_saas_billing_action('${ORG}', 'enroll', 'essentiel')`,
      ]) expect(await attempt(query), query).toBe("42501");

      await login(SUPER);
      expect(await attempt(call, [ORG, "suspend", null])).toBe("22023"); // réservé au traitement quotidien
      expect(await attempt(call, [ORG, "enroll", "retire"])).toBe("22023");
      expect(await attempt(call, [ORG, "enroll", "enterprise"])).toBeNull();
      const overview = (await db.query("SELECT organization_name, plan_id, state, unpaid_count FROM public.admin_saas_billing_overview()")).rows;
      expect(overview).toEqual([{ organization_name: "Boutique", plan_id: "enterprise", state: "ok", unpaid_count: 1 }]);
      const { id } = await one("SELECT id FROM public.saas_invoices");
      expect(await attempt("SELECT public.admin_record_saas_entry($1, $2, 'payment', 1000, NULL, NULL, ' OM-1 ')", [uuid(9, 1), id])).toBeNull();
      expect(await one("SELECT reference, recorded_by FROM public.saas_invoice_entries")).toEqual({ reference: "OM-1", recorded_by: SUPER });

      const visible = async (user: string) => {
        await login(user);
        return (await one(`SELECT (SELECT count(*)::int FROM public.saas_invoices) + (SELECT count(*)::int FROM public.saas_invoice_entries)
          + (SELECT count(*)::int FROM public.saas_billing_accounts) AS n`)).n;
      };
      expect([await visible(ADMIN), await visible(SELLER), await visible(OTHER_ADMIN)]).toEqual([3, 0, 0]);
      await login("", "service_role");
      expect(await attempt("SELECT public.run_saas_billing()")).toBeNull();
    });
  });

  it("ne facture pas une période déjà payée autrement", async () => {
    await sandbox(async () => {
      await db.query("UPDATE public.subscriptions SET plan_id = 'croissance', current_period_end = now() + interval '5 days' WHERE organization_id = $1", [ORG]);
      await db.query("INSERT INTO public.stripe_customers VALUES ($1, 'sub_test', now())", [OTHER]);
      await login(SUPER);
      const call = "SELECT public.admin_saas_billing_action($1, 'enroll', 'croissance')";
      expect(await attempt(call, [ORG])).toBe("22023");
      expect(await attempt(call, [OTHER])).toBe("22023");
      await db.query("RESET ROLE");
      await db.query("UPDATE public.subscriptions SET current_period_end = now() - interval '1 second' WHERE organization_id = $1", [ORG]);
      await login(SUPER);
      expect(await attempt(call, [ORG])).toBeNull();
    });
  });

  it("protège un client activé des autres chemins, et laisse les autres inchangés", async () => {
    await sandbox(async () => {
      const today = (await one("SELECT public.saas_billing_today()::text AS d")).d;
      await apply("enroll", "essentiel", today);
      const change = "UPDATE public.subscriptions SET status = 'active', plan_id = 'starter' WHERE organization_id = $1";
      await login("", "service_role"); // webhook Stripe, ancien traitement
      expect(await attempt(change, [ORG])).toBe("55000");
      expect(await attempt(change, [OTHER])).toBeNull();

      // Ancien cycle de vie : il remettait un client expiré au forfait gratuit.
      await db.query("RESET ROLE");
      await db.query("SELECT set_config('mkp.saas_billing', 'on', true)");
      await db.query("UPDATE public.subscriptions SET status = 'read_only', updated_at = now() - interval '20 days'");
      await db.query("SELECT set_config('mkp.saas_billing', 'off', true)");
      await login("", "service_role");
      expect((await one("SELECT public.process_subscription_lifecycle() AS r")).r).toMatchObject({ read_only_to_expired: 1 });
      await db.query("RESET ROLE");
      expect([(await subscription()).status, (await subscription(OTHER)).status]).toEqual(["read_only", "expired"]);
    });
  });

  it("garde une trace de chaque passage, lisible par le super_admin seulement", async () => {
    await sandbox(async () => {
      await login("", "service_role");
      for (let i = 0; i < 2; i++) expect(await attempt("SELECT public.run_saas_billing()")).toBeNull();
      const count = async () => (await one("SELECT count(*)::int AS n FROM public.saas_billing_runs WHERE errors = '[]'")).n;
      await login(SUPER);
      expect(await count()).toBe(2);
      await login(ADMIN);
      expect(await count()).toBe(0);
      expect(await attempt("DELETE FROM public.saas_billing_runs")).toBe("42501");
      for (const role of ["authenticated", "service_role"]) {
        await login(SUPER, role);
        expect(await attempt("SELECT public.schedule_saas_billing()"), role).toBe("42501");
      }
    });
  });

  it("planifie une seule tâche, même relancé", async () => {
    await sandbox(async () => {
      await db.query(`CREATE SCHEMA cron;
        CREATE TABLE cron.job (jobid bigserial, jobname text PRIMARY KEY, schedule text, command text);
        CREATE FUNCTION cron.schedule(text, text, text) RETURNS bigint LANGUAGE sql AS $$
          INSERT INTO cron.job (jobname, schedule, command) VALUES ($1, $2, $3)
          ON CONFLICT (jobname) DO UPDATE SET schedule = $2, command = $3 RETURNING jobid $$;`);
      for (let i = 0; i < 2; i++) expect(await attempt("SELECT public.schedule_saas_billing()")).toBeNull();
      const { rows } = await db.query("SELECT schedule, command FROM cron.job");
      expect(rows).toEqual([{ schedule: "20 * * * *", command: "SELECT public.run_saas_billing()" }]);
      expect(await attempt(rows[0].command)).toBeNull();
    });
  });

  it("conserve les factures si l'organisation est supprimée", async () => {
    await sandbox(async () => {
      await apply("enroll", "essentiel", "2027-03-01");
      expect(await attempt("DELETE FROM public.organizations WHERE id = $1", [ORG])).toBe("23503");
      expect(await attempt("DELETE FROM public.organizations WHERE id = $1", [OTHER])).toBeNull();
    });
  });

  it("traite deux demandes simultanées sans double remboursement", async () => {
    await db.query("BEGIN");
    await apply("enroll", "essentiel", "2027-03-01");
    const [invoice] = await invoices();
    await record(1, invoice.id, "payment", 300_000, "2027-03-01");
    await db.query("COMMIT"); // visible des deux autres connexions
    const clients = [new pg.Client(settings), new pg.Client(settings)];
    await Promise.all(clients.map((client) => client.connect()));
    try {
      const results = await Promise.allSettled(clients.map((client, i) => client.query(
        "SELECT public.saas_billing_record($1, $2, 'refund', NULL, '2027-03-02', NULL, NULL, NULL, '2027-03-02', NULL)", [uuid(9, 10 + i), invoice.id])));
      expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
      expect((await one("SELECT sum(amount)::int AS n FROM public.saas_invoice_entries")).n).toBe(195_000);
    } finally {
      await Promise.all(clients.map((client) => client.end()));
    }
  });
});
