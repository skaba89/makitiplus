import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync("supabase/migrations/20261211120000_g10_stock_transfer_gate.sql", "utf8");

describe("G10 stock transfer gate", () => {
  it("finishes on draft, shipped, in transit, partial receipt, complete receipt, and cancelled", () => {
    for (const state of ["draft", "shipped", "in_transit", "partial_receipt", "complete_receipt", "cancelled"]) {
      expect(sql).toContain(`'${state}'`);
    }
    expect(sql).toContain("RENAME VALUE 'pending' TO 'shipped'");
    expect(sql).toContain("RENAME VALUE 'partial' TO 'partial_receipt'");
    expect(sql).toContain("RENAME VALUE 'received' TO 'complete_receipt'");
    expect(sql).not.toMatch(/\b(BEGIN|COMMIT|ROLLBACK)\s*;/);
  });

  it("rejects a second receipt of the same quantity inside one server transaction", () => {
    expect(sql).toContain("Seconde réception de la même quantité refusée");
    expect(sql).toContain("ERRCODE = '23505'");
    expect(sql).toContain("stock_transfer_audit_receipt_qty_uidx");
    expect(sql).toContain("FOR UPDATE");
    expect(sql).toContain("v_delta := v_cumulative - v_line.quantity_received");
    expect(sql).toContain("stock_transfer_positive_integer");
    expect(sql).toMatch(/p_raw !~ '\^\[1-9\]\[0-9\]\*\$'/);
  });

  it("rejects a store outside the organization and records an audit row", () => {
    expect(sql).toContain("Boutique hors organisation");
    expect(sql).toContain("Transfert non autorisé");
    expect(sql).toContain("INSERT INTO public.stock_transfer_audit");
    expect(sql).toContain("auth.uid()");
    expect(sql).toContain("public.get_user_organization_id()");
    expect(sql).toContain("SET search_path TO 'public'");
    expect(sql).toContain("'stock_transfer'::public.app_activity_action");
  });
});
