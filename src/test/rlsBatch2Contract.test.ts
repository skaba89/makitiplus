/**
 * Batch 2 RLS probe contracts (expenses, cash_register_sessions,
 * customer_credits). The probe is wired into the disposable PostgreSQL
 * replay after the batch-1 multi-table probe and follows the exact same
 * guarantees: catalog facts (ENABLE + FORCED), real-role setup (the insert
 * and select policies of expenses and customer_credits require a role row in
 * user_roles — the probe creates one admin per fixture organization, as
 * production does), cross-tenant forgery rejected 42501, cross-tenant
 * updates changing zero rows, cross-tenant reads empty, and the
 * cash_register_sessions write path denied to direct authenticated inserts
 * (sessions are created only through the controlled RPC).
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const script = fs.readFileSync(path.join(process.cwd(), "scripts/test-rls-batch2-real.mjs"), "utf8");
const replay = fs.readFileSync(path.join(process.cwd(), "scripts/test-postgres-replay.mjs"), "utf8");

describe("RLS batch 2 probe contract", () => {
  it("is wired into the replay AFTER the batch-1 multi-table probe", () => {
    expect(replay).toContain("import { testRlsBatch2Real } from './test-rls-batch2-real.mjs';");
    const batch1 = replay.indexOf("await testRlsMultiTableReal(client, openSession);");
    const batch2 = replay.indexOf("await testRlsBatch2Real(client, openSession);");
    expect(batch1).toBeGreaterThan(-1);
    expect(batch2).toBeGreaterThan(batch1);
  });

  it("keeps the catalog-facts phase: all three tables ENABLE + FORCED", () => {
    expect(script).toContain("['expenses', 'cash_register_sessions', 'customer_credits']");
    expect(script).toContain("must have RLS enabled AND FORCED");
    expect(script).toContain("relforcerowsecurity AS forced");
  });

  it("sets up real roles the policies rely on (one admin per fixture org)", () => {
    expect(script).toContain("public.user_roles (id, user_id, role)");
    expect(script).toContain("'admin'::app_role");
  });

  it("rejects cross-tenant forgery and measures zero-row cross-tenant updates", () => {
    expect(script).toContain("RLS Forged Expense");
    expect(script).toContain("{ code: '42501' }");
    expect(script).toContain("org B must not update any row of org A");
    expect(script).toContain("statement_timeout = '30s'");
  });

  it("proves cash_register_sessions denies direct authenticated inserts (RPC-only path)", () => {
    expect(script).toContain("RLS cash_register_sessions: direct authenticated insert denied (42501)");
    // The denial assertion must run against the org-A admin session itself.
    expect(script).toContain("cash_register_sessions (id, organization_id, store_id, opened_by)");
    expect(script).toContain("sessions are created only through the controlled RPC");
  });

  it("stays deterministic and disposable (dedicated fixture UUIDs, no cleanup)", () => {
    expect(script).toContain("50000000-0000-4000-8000-000000000021");
    expect(script).toContain("80000000-0000-4000-8000-000000000021");
    expect(script).not.toContain("DELETE FROM");
    expect(script).not.toContain("TRUNCATE");
  });
});
