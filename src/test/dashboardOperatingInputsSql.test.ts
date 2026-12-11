import { describe, expect, it } from "vitest";
import fs from "node:fs";

describe("dashboard operating inputs SQL", () => {
  const sql = fs.readFileSync(
    "supabase/migrations/20261211230000_dashboard_operating_inputs.sql",
    "utf8",
  );

  it("sums recorded activity in the database and does not invent tax or net profit", () => {
    expect(sql).toContain("COALESCE(SUM(total_amount), 0)");
    expect(sql).toContain("SUM(si.quantity * si.cost_price)");
    expect(sql).toContain("SUM(amount_paid - COALESCE(change_amount, 0))");
    expect(sql).toContain("type = 'payment'");
    expect(sql).toContain("SUM(total_credit)");
    expect(sql).toContain("payment_method IN (");
    expect(sql).toContain("'credit'");
    expect(sql).not.toMatch(/tax_amount/);
    expect(sql).not.toMatch(/net_profit/i);
    expect(sql).not.toMatch(/netProfit/);
    expect(sql).not.toMatch(/purchase_order/);
    expect(sql).toContain("public.get_user_organization_id()");
    expect(sql).not.toMatch(/p_organization_id/);
    expect(sql).toContain("SET search_path = public");
    expect(sql).toContain("SECURITY DEFINER");
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.get_dashboard_operating_inputs\([\s\S]*\) TO authenticated;/);
    expect(sql).not.toMatch(/GRANT EXECUTE[\s\S]*\bTO anon\b/);
    expect(sql).toContain("'status', 'withheld'");
  });
});
