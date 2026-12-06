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
 * It also pins the CI-measured reality on suppliers: the INSERT, UPDATE
 * and DELETE policies lack an organization check, yet a cross-tenant
 * UPDATE by an org-B admin changes ZERO rows — the strictly org-scoped
 * SELECT policy is the barrier (USING is only evaluated on visible rows).
 * The missing check is a quality point, not a demonstrated gap; the probe
 * asserts that measured behavior so any change breaks the contract and
 * forces an explicit update. Consigned in docs/audit/CURRENT_STATE.md.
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

  it("pins the CI-measured cross-tenant guarantee on suppliers and asserts confidentiality still holds", () => {
    expect(script).toContain("MEASURED REALITY: an org-B admin update of an org-A supplier row changes zero rows");
    expect(script).toContain("the org-scoped SELECT policy is the barrier");
    expect(script).toContain("Consign in docs/audit/CURRENT_STATE.md");
    // The pinned expectation must be explicit, not a silent pass.
    expect(script).toContain("measuredUpdate.rowCount, 0");
    // The corrected measurement must not keep the refuted gap language.
    expect(script).not.toContain("KNOWN TENANT-SCOPE GAP");
  });

  it("stays deterministic and disposable (dedicated fixture UUIDs, no cleanup statements)", () => {
    expect(script).toContain("9a000000-0000-4000-8000-000000000001");
    expect(script).toContain("ON CONFLICT DO NOTHING");
    // Allow exactly the parameterized adversarial DELETE on the dedicated fixture,
    // executed as the foreign authenticated session. Keep all other DELETEs forbidden.
    const allowed = "const foreignDelete = await cB.query(\n      'DELETE FROM public.suppliers WHERE id=$1', [supplierId]);";
    expect(script).toContain(allowed);
    expect(script).toContain("assert.equal(foreignDelete.rowCount, 0");
    expect(script).toContain("assert.equal(supplierStillPresent.rowCount, 1");
    expect(script.replace(allowed, "")).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(script).not.toContain("TRUNCATE");
  });
});
