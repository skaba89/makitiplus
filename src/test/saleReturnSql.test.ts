import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const sql = fs.readFileSync(path.join(process.cwd(), "supabase/migrations/20261212020000_sale_returns_refunds.sql"), "utf8");
const creditFix = fs.readFileSync(
  path.join(process.cwd(), "supabase/migrations/20261220100000_r90_credit_sale_return_customer.sql"),
  "utf8",
);
const page = fs.readFileSync(path.join(process.cwd(), "src/pages/Returns.tsx"), "utf8");

describe("sale return server contract", () => {
  it("allocates integer historical amounts and rejects an over-return", () => {
    expect(sql).toContain("(p_total * (p_previous + p_quantity) / p_sold) - (p_total * p_previous / p_sold)");
    expect(sql).toContain("p_quantity > (p_sold - p_previous)");
    expect(sql).toContain("Quantité retournée supérieure au maximum retournable");
    expect(sql).toContain("total_price <> trunc(v_item.total_price)");
    expect(sql).toContain("v_sale.total_amount <> trunc(v_sale.total_amount)");
    expect(sql).toMatch(/FOR UPDATE/);
  });

  it("hides a sale from a second organization", () => {
    expect(sql).toMatch(/WHERE id = p_sale_id AND organization_id = v_org/);
    expect(sql).toMatch(/WHERE organization_id = v_org AND sale_number = btrim\(p_sale_number\)/);
    expect(sql).toContain("organization_id = public.get_user_organization_id()");
    expect(sql).toContain("Vente introuvable");
    expect(sql).not.toMatch(/INSERT\s+INTO\s+public\.(sales|customers|organizations|products)\b/i);
  });

  it("checks the dedicated permission, writes an audit entry, and settles cash or customer credit", () => {
    expect(sql).toContain("Permission sales.return requise");
    expect(sql).toContain("ur.role IN ('super_admin', 'admin', 'manager')");
    expect(sql).toContain("'sale.return'");
    expect(sql).toContain("WHEN 'cash' THEN 'cash' WHEN 'credit' THEN 'customer_credit'");
    expect(sql).toContain("total_credit = total_credit - v_total::numeric");
    expect(sql).toContain("'refund'");
    expect(sql).toContain("settlement = 'cash'");
    expect(sql).toContain("v_expected := v_session.opening_cash + COALESCE((v_sales->>'cash_sales')::numeric, 0) - v_expenses_cash - v_cash_refunds");
  });

  it("is idempotent under a concurrent replay and puts stock back only when asked", () => {
    expect(sql).toContain("UNIQUE (organization_id, client_request_id)");
    expect(sql).toContain("client_request_id = p_client_request_id");
    expect(sql).toContain("FOR UPDATE");
    expect(sql).toContain("Conflit de rejeu de retour");
    expect(sql).toContain("23505");
    expect(sql).toContain("WHERE (value->>'restock')::boolean");
    expect(sql).toContain("stock_quantity = stock_quantity + v_qty");
    expect(sql).toContain("'kind', 'refund'");
  });

  it("calls the return RPC with server-checked line identifiers", () => {
    expect(page).toContain('supabase.rpc("create_sale_return"');
    expect(page).toContain('supabase.rpc("find_sale_for_return"');
    expect(page).toContain("sale_item_id: line.saleItemId");
    expect(page).not.toContain("refund_minor:");
  });

  it("finds the customer of a credit sale in the credit ledger (R90-08)", () => {
    expect(creditFix).toContain("CREATE OR REPLACE FUNCTION public.create_sale_return(");
    expect(creditFix).toMatch(/FROM public\.customer_credits cc\s+WHERE cc\.sale_id = v_sale\.id AND cc\.organization_id = v_org AND cc\.type = 'credit'/);
    expect(creditFix).toContain("count(DISTINCT cc.customer_id) = 1");
    expect(creditFix).toContain("Client requis pour un remboursement de crédit");
    expect(creditFix).toContain("REVOKE ALL ON FUNCTION public.create_sale_return(uuid, uuid, jsonb) FROM PUBLIC, anon;");
    expect(creditFix).not.toMatch(/\b(UPDATE|INSERT\s+INTO)\s+public\.sales\b/i);
  });
});
