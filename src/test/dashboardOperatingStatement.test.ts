import { describe, expect, it } from "vitest";
import fs from "node:fs";
import {
  buildOperatingStatement,
  readIntegerAmount,
  type ExpenseInput,
  type SaleInput,
} from "@/lib/dashboardOperatingStatement";

const sales: SaleInput[] = [
  { totalAmount: 10000, amountPaid: 12000, changeAmount: 2000, lines: [{ quantity: 2, costPrice: 3000 }] },
  { totalAmount: 5000, amountPaid: 0, changeAmount: 0, lines: [{ quantity: 1, costPrice: 2000 }] },
  { totalAmount: 4000, amountPaid: 4000, changeAmount: 0, lines: [{ quantity: 4, costPrice: 500 }] },
];

const expenses: ExpenseInput[] = [
  { amount: 3000, paymentMethod: "cash" },
  { amount: 700, paymentMethod: "orange_money" },
  { amount: 500, paymentMethod: "credit" },
];

function fixture(currency: string) {
  return buildOperatingStatement({
    currency,
    sales,
    expenses,
    creditPayments: [1500],
    receivableBalances: [8000],
  });
}

describe("dashboard operating statement", () => {
  it("keeps the known fixture in GNF and in XOF without conversion or a net-profit label", () => {
    const gnf = fixture("GNF");
    const xof = fixture("XOF");
    const expected = {
      revenue: 19000,
      costOfGoodsSold: 10000,
      grossMargin: 9000,
      operatingExpenses: 4200,
      operatingResult: 4800,
      cashIn: 15500,
      cashOut: 3700,
      customerReceivables: 8000,
      linesMissingCost: 0,
      expensesMissingPaymentMethod: 0,
    };
    expect(gnf).toEqual({ currency: "GNF", ...expected });
    expect(xof).toEqual({ currency: "XOF", ...expected });
    expect(gnf.operatingResult).not.toBe(gnf.revenue - gnf.operatingExpenses);
    expect(gnf).not.toHaveProperty("netProfit");
  });

  it("does not treat a recorded tax figure as an input", () => {
    const withTaxIgnored = fixture("GNF");
    expect(withTaxIgnored.revenue).toBe(19000);
    expect(withTaxIgnored.operatingResult).toBe(4800);
  });

  it("accepts an integer quantity that is not a whole number of units", () => {
    const statement = buildOperatingStatement({
      currency: "XOF",
      sales: [{ totalAmount: 3000, amountPaid: 3000, changeAmount: 0, lines: [{ quantity: 1.5, costPrice: 2000 }] }],
      expenses: [],
      creditPayments: [],
      receivableBalances: [],
    });
    expect(statement.costOfGoodsSold).toBe(3000);
    expect(statement.grossMargin).toBe(0);
    expect(statement.operatingResult).toBe(0);
  });

  it("withholds margin when a line has no cost snapshot", () => {
    const statement = buildOperatingStatement({
      currency: "GNF",
      sales: [{ totalAmount: 10000, amountPaid: 10000, changeAmount: 0, lines: [{ quantity: 1, costPrice: null }] }],
      expenses: [{ amount: 1000, paymentMethod: "cash" }],
      creditPayments: [],
      receivableBalances: [250],
    });
    expect(statement.revenue).toBe(10000);
    expect(statement.costOfGoodsSold).toBeNull();
    expect(statement.grossMargin).toBeNull();
    expect(statement.operatingResult).toBeNull();
    expect(statement.operatingExpenses).toBe(1000);
    expect(statement.cashOut).toBe(1000);
    expect(statement.customerReceivables).toBe(250);
  });

  it("withholds cash out when an expense has no payment method", () => {
    const statement = buildOperatingStatement({
      currency: "XOF",
      sales: [],
      expenses: [{ amount: 800, paymentMethod: null }],
      creditPayments: [],
      receivableBalances: [],
    });
    expect(statement.operatingExpenses).toBe(800);
    expect(statement.cashOut).toBeNull();
    expect(statement.operatingResult).toBe(-800);
  });

  it("does not stop at a 500-row page", () => {
    const many = Array.from({ length: 501 }, () => ({
      totalAmount: 1000,
      amountPaid: 1000,
      changeAmount: 0,
      lines: [{ quantity: 1, costPrice: 400 }],
    }));
    const full = buildOperatingStatement({
      currency: "GNF",
      sales: many,
      expenses: [],
      creditPayments: [],
      receivableBalances: [],
    });
    const firstPage = buildOperatingStatement({
      currency: "GNF",
      sales: many.slice(0, 500),
      expenses: [],
      creditPayments: [],
      receivableBalances: [],
    });
    expect(full.revenue).toBe(501000);
    expect(full.costOfGoodsSold).toBe(200400);
    expect(firstPage.revenue).toBe(500000);
    expect(firstPage.revenue).not.toBe(full.revenue);
  });

  it.each([1.5, Number.NaN, "19000.50", "19 000"])("rejects non-integer amount %s", (value) => {
    expect(() => readIntegerAmount(value, "Revenue")).toThrow(RangeError);
  });

  it("reads a whole numeric string without rounding", () => {
    expect(readIntegerAmount("19000.00", "Revenue")).toBe(19000);
  });

  it("rejects change that exceeds the amount paid", () => {
    expect(() => buildOperatingStatement({
      currency: "GNF",
      sales: [{ totalAmount: 1000, amountPaid: 1000, changeAmount: 1001, lines: [{ quantity: 1, costPrice: 100 }] }],
      expenses: [],
      creditPayments: [],
      receivableBalances: [],
    })).toThrow(/Change exceeds/);
  });

  it("does not label the dashboard formula as net profit", () => {
    const dashboard = fs.readFileSync("src/pages/Dashboard.tsx", "utf8");
    const loader = fs.readFileSync("src/lib/loadDashboardOperatingInputs.ts", "utf8");
    expect(dashboard).not.toMatch(/netProfit/);
    expect(dashboard).not.toMatch(/totalSalesMonth\s*-\s*totalExpensesMonth/);
    expect(dashboard).toContain("fetchAllRows");
    expect(loader).toContain('supabase.rpc("get_dashboard_operating_inputs"');
    expect(loader).not.toContain("p_organization_id");
    expect(loader).toContain("fetchAllRows");
  });
});
