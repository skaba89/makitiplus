/**
 * MKP-007/P0-4 replay contracts — extended native RLS coverage. The
 * multi-table probe must stay a genuine cross-tenant proof on real
 * authenticated sessions of two organizations, run only on the disposable
 * replay database, and must prove the catalog facts (RLS enabled AND forced)
 * before exercising the runtime behavior. These checks pin that contract
 * statically (execution happens in the replay job).
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const probe = fs.readFileSync(path.join(process.cwd(), "scripts/test-rls-multi-table-real.mjs"), "utf8");
const replay = fs.readFileSync(path.join(process.cwd(), "scripts/test-postgres-replay.mjs"), "utf8");
const bootstrap = fs.readFileSync(path.join(process.cwd(), "scripts/postgres-test-bootstrap.sql"), "utf8");
const forceMigration = fs.readFileSync(path.join(process.cwd(), "supabase/migrations/20260705060000_force_row_level_security.sql"), "utf8");

const CRITICAL_TABLES = ["products", "customers", "sales", "sale_items", "stock_movements"];

describe("MKP-007/P0-4 multi-table RLS replay contract", () => {
  it("proves the catalog facts first: every critical table is RLS enabled AND FORCED", () => {
    expect(probe).toContain("relrowsecurity AS enabled, c.relforcerowsecurity AS forced");
    expect(probe).toContain("['products', 'customers', 'sales', 'sale_items', 'stock_movements']");
    expect(probe).toContain("must have RLS enabled AND FORCED");
    for (const table of CRITICAL_TABLES) {
      expect(forceMigration).toContain(`ALTER TABLE public.${table} FORCE ROW LEVEL SECURITY`);
    }
  });

  it("exercises two real authenticated sessions of different organizations", () => {
    expect(probe).toContain("SET ROLE authenticated");
    expect(probe).toContain("set_config('request.jwt.claim.sub'");
    expect(probe).toContain("SET statement_timeout = '30s'");
    expect(probe).toContain("const c1 = await session(a), cB = await session(b)");
    expect(probe).toContain("ob = '20000000-0000-4000-8000-000000000002'");
  });

  it("rejects tenant forgery, cross-tenant updates and cross-tenant reads", () => {
    expect(probe).toContain("{ code: '42501' }");
    expect(probe).toContain("forgedUpdate.rowCount, 0");
    expect(probe).toContain("must be invisible to org B");
    expect(probe).toContain("cross-tenant reads empty");
  });

  it("keeps the own-organization write visible and covers the cash probe sales surface", () => {
    expect(probe).toContain("INSERT INTO public.products (id, user_id, organization_id, store_id, name, price, stock_quantity)");
    expect(probe).toContain("ownSales.rows[0].sales >= 1");
    expect(probe).toContain("public.sale_items i JOIN public.sales s ON s.id = i.sale_id");
    expect(probe).toContain("public.stock_movements m JOIN public.products p ON p.id = m.product_id");
  });

  it("relies on the bootstrap default privileges so an RLS refusal is a policy refusal", () => {
    // The managed Supabase platform grants default privileges on every new
    // object; without them a direct authenticated write fails with a plain
    // permission denied and the 42501 would be an ACL artifact, not RLS.
    expect(bootstrap).toContain("ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO postgres, anon, authenticated, service_role");
    expect(bootstrap).toContain("no policy means zero rows, never a bypass");
    expect(probe).not.toContain("DELETE FROM public.products");
    expect(probe).not.toContain("DELETE FROM public.customers");
  });

  it("is wired into the replay chain after the supervision probe and knows no remote connection", () => {
    expect(replay).toContain("test-rls-multi-table-real.mjs");
    expect(replay).toContain("await testRlsMultiTableReal(client, openSession)");
    const order = replay.indexOf("testOfflineQueueSupervisionReal(client, openSession)");
    expect(replay.indexOf("testRlsMultiTableReal(client, openSession)")).toBeGreaterThan(order);
    expect(probe).not.toMatch(/DATABASE_URL|PGHOST|new Client\(/);
  });
});
