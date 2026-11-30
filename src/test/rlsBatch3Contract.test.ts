/**
 * Batch 3 RLS probe contracts (suppliers, supplier_products, categories,
 * stock_transfers, stock_transfer_items, store_settings,
 * loyalty_transactions). The probe is wired into the disposable PostgreSQL
 * replay after the batch-2 probe and follows the same guarantees: catalog
 * facts (ENABLE + FORCED), per-table identity resolution honored (profiles
 * rows with id = user_id = auth.uid so every org-resolution path resolves),
 * own-organization writes visible, cross-tenant forgery rejected 42501,
 * cross-tenant updates changing zero rows, cross-tenant reads empty.
 *
 * It also pins the measured tenant-scope gap on suppliers: the INSERT,
 * UPDATE and DELETE policies accept an admin/manager role without an
 * organization check, so an org-B admin can UPDATE an org-A supplier row
 * today. The probe asserts that measured reality (any policy fix breaks
 * this contract and forces an explicit update), asserts confidentiality
 * still holds (org B cannot read the row), and the gap is consigned in
 * docs/audit/CURRENT_STATE.md.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const script = fs.readFileSync(path.join(process.cwd(), "scripts/test-rls-batch3-real.mjs"), "utf8");
const replay = fs.readFileSync(path.join(process.cwd(), "scripts/test-postgres-replay.mjs"), "utf8");

describe("RLS batch 3 probe contract", () => {
  it("is wired into the replay AFTER the batch-2 probe", () => {
    expect(replay).toContain("import { testRlsBatch3Real } from './test-rls-batch3-real.mjs';");
    const batch2 = replay.indexOf("await testRlsBatch2Real(client, openSession);");
    const batch3 = replay.indexOf("await testRlsBatch3Real(client, openSession);");
    expect(batch2).toBeGreaterThan(-1);
    expect(batch3).toBeGreaterThan(batch2);
  });

  it("covers exactly the seven remaining org-scoped business tables", () => {
    expect(script).toContain("['suppliers', 'supplier_products', 'categories', 'stock_transfers', 'stock_transfer_items', 'store_settings', 'loyalty_transactions']");
    expect(script).toContain("must have RLS enabled AND FORCED");
    expect(script).toContain("relforcerowsecurity AS forced");
  });

  it("honors every identity resolution path (profiles id = user_id = auth.uid, admin roles asserted)", () => {
    expect(script).toContain("INSERT INTO public.profiles (id, user_id, business_name, owner_name, organization_id)");
    expect(script).toContain("batch-3 fixture users must already carry the admin role (batch 2 runs first)");
    expect(script).toContain("statement_timeout = '30s'");
  });

  it("rejects cross-tenant forgery on strictly-scoped tables and proves zero-row cross-tenant updates", () => {
    expect(script).toContain("{ code: '42501' }");
    expect(script).toContain("org B must not update any org A supplier_products row");
    expect(script).toContain("forged organization_id inserts rejected (42501)");
  });

  it("pins the measured suppliers tenant-scope gap and asserts confidentiality still holds", () => {
    expect(script).toContain("KNOWN TENANT-SCOPE GAP on suppliers");
    expect(script).toContain("MEASURED REALITY: an org-B admin can update an org-A supplier row today");
    expect(script).toContain("Consign in docs/audit/CURRENT_STATE.md");
    // The pinned expectation must be explicit, not a silent pass.
    expect(script).toContain("gapUpdate.rowCount, 1");
  });

  it("stays deterministic and disposable (dedicated fixture UUIDs, no cleanup statements)", () => {
    expect(script).toContain("9a000000-0000-4000-8000-000000000001");
    expect(script).toContain("ON CONFLICT DO NOTHING");
    expect(script).not.toContain("DELETE FROM");
    expect(script).not.toContain("TRUNCATE");
  });
});
