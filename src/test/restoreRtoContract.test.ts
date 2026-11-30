/**
 * P0-6 restore drill contracts. The synthetic restore drill must keep
 * proving zero row loss (fingerprints + sale watermark) and must now fail
 * closed when the whole drill (dump + restore + verify) exceeds its RTO
 * budget — a restore-time regression must break CI, not just be printed.
 * These checks pin the contract statically (execution happens in the CI job).
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const script = fs.readFileSync(path.join(process.cwd(), "scripts/test-postgres-restore.sh"), "utf8");

describe("P0-6 restore drill contract", () => {
  it("keeps the zero-loss proof: fingerprints, sale watermark, no rows lost", () => {
    expect(script).toContain("pg_dump \"${source_db[@]}\" --format=custom");
    expect(script).toContain("fingerprint psql_target | LC_ALL=C sort > \"$work/after\"");
    expect(script).toContain("cmp -s \"$work/before\" \"$work/after\"");
    expect(script).toContain("watermark_before");
    expect(script).toContain("test \"$watermark_before\" = \"$watermark_after\"");
    expect(script).toContain("fixture_rows_lost=0");
    expect(script).toContain("fixture_sale_watermark_gap_seconds=0");
  });

  it("measures the RTO per phase and fails closed beyond the budget", () => {
    expect(script).toContain("drill_started=$SECONDS");
    expect(script).toContain("max_drill_seconds=600");
    expect(script).toContain("restore_seconds=$((SECONDS - restore_started))");
    expect(script).toContain("verify_seconds=$((SECONDS - verify_started))");
    expect(script).toContain("rto_budget_seconds=$max_drill_seconds");
    expect(script).toContain("Restore drill exceeded the RTO budget");
    // The budget check must exit non-zero and run BEFORE the PASS line.
    expect(script.indexOf("exceeded the RTO budget")).toBeLessThan(script.indexOf("Synthetic restore PASS"));
  });

  it("exercises restored RLS as real fixture tenants, not the dump owner", () => {
    expect(script).toContain("SET ROLE authenticated");
    expect(script).toContain("bool_and(organization_id=");
  });

  it("stays strictly local: no remote destination, no credentials", () => {
    expect(script).toContain("unset PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGPASSWORD PGSERVICE PGSERVICEFILE PGOPTIONS");
    expect(script).not.toContain("postgresql://");
    expect(script).not.toContain("tcp:");
    expect(script).not.toContain("-h localhost");
  });
});
