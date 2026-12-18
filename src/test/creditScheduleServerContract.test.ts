import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const sql = fs.readFileSync(
  path.join(process.cwd(), "supabase/migrations/20261212130000_g13_credit_schedules.sql"),
  "utf8",
);

describe("G13 credit schedule server contract", () => {
  const updates = [...sql.matchAll(/UPDATE\s+public\.customer_credits\b[\s\S]*?;/gi)].map((match) => match[0]);

  it("reduces the scheduled open amount when a payment is posted", () => {
    expect(sql).toContain("open_amount = open_amount - v_take");
    expect(sql).toContain("ORDER BY due_date NULLS LAST, created_at, id");
    expect(updates.some((statement) => statement.includes("open_amount = open_amount - v_take"))).toBe(true);
    const allocation = updates.find((statement) => statement.includes("open_amount = open_amount - v_take"));
    expect(allocation).not.toMatch(/due_date/);
  });

  it("blocks a new credit above the ceiling inside the balance update", () => {
    expect(sql).toContain("RAISE EXCEPTION 'Plafond de crédit dépassé'");
    expect(sql).toMatch(/NEW\.credit_ceiling IS NOT NULL AND NEW\.total_credit > NEW\.credit_ceiling/);
    expect(sql).toContain("BEFORE UPDATE OF total_credit, credit_ceiling ON public.customers");
    expect(sql).toContain("Le montant du crédit doit être un entier positif");
    expect(sql).toContain("Le montant du paiement doit être un entier positif");
  });

  it("does not invent a due date for a credit that already exists", () => {
    expect(updates).toHaveLength(2);
    const explicit = updates.find((statement) => statement.includes("due_date"));
    expect(explicit).toMatch(/SET due_date = p_due_date/);
    expect(explicit).not.toMatch(/CURRENT_DATE|created_at|COALESCE/);
    expect(sql).toMatch(/IF NEW\.due_date IS NULL THEN/);
    expect(sql).toMatch(/IF v_term IS NOT NULL THEN/);
    expect(sql).not.toMatch(/UPDATE\s+public\.customers\b/i);
  });

  it("checks the caller organization before it writes", () => {
    expect(sql).toContain("auth.uid()");
    expect(sql).toContain("public.get_user_organization_id()");
    expect(sql).toContain("public.is_super_admin()");
    expect(sql).toContain("SET search_path = public");
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.set_credit_due_date(uuid, date) TO authenticated");
  });

  it("imputes a credit-sale refund on the returned sale line first (R90-09)", () => {
    const fix = fs.readFileSync(
      path.join(process.cwd(), "supabase/migrations/20261220110000_r90_credit_refund_allocation.sql"),
      "utf8",
    );
    expect(fix).toContain("CREATE OR REPLACE FUNCTION public.allocate_credit_payment()");
    expect(fix).toContain("NEW.type NOT IN ('payment', 'refund')");
    expect(fix).toContain("CASE WHEN NEW.type = 'refund' AND sale_id IS NOT DISTINCT FROM NEW.sale_id THEN 0 ELSE 1 END");
    expect(fix).toContain("due_date NULLS LAST, created_at, id");
    expect(fix).toContain("SET search_path = public");
    expect(fix).toContain("REVOKE ALL ON FUNCTION public.allocate_credit_payment() FROM PUBLIC;");
    expect(fix).not.toMatch(/\bUPDATE\s+public\.customers\b/i);
  });
});
