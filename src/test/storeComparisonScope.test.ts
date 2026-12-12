import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { compareAuthorizedStores } from "@/lib/storeComparison";
import { loadStoreComparison, type ComparisonFetcher } from "@/lib/loadStoreComparison";

const kaloum = {
  id: "store-kaloum",
  name: "Kaloum",
  currency: "GNF",
  isActive: true,
  isHeadquarters: true,
};

describe("compareAuthorizedStores — a store outside the authorized list is absent", () => {
  it("drops that store's sales and expenses from rows, unassigned activity and totals", () => {
    const result = compareAuthorizedStores(
      [kaloum],
      [
        { storeId: "store-kaloum", amount: 1500 },
        { storeId: "store-out", amount: 9999 },
        { storeId: null, amount: 20 },
      ],
      [{ storeId: "store-out", amount: 80 }],
    );

    expect(result.rows.map((row) => row.storeId)).toEqual(["store-kaloum"]);
    expect(result.rows[0]).toMatchObject({ salesTotal: 1500, saleCount: 1, expenseTotal: 0, net: 1500 });
    expect(result.unassigned).toMatchObject({ salesTotal: 20, saleCount: 1, expenseTotal: 0 });
    expect(result.boutiqueTotals.money).toMatchObject({ currency: "GNF", salesTotal: 1500, expenseTotal: 0 });
    expect(result.omittedLineCount).toBe(2);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("store-out");
    expect(serialized).not.toContain("9999");
    expect(serialized).not.toContain("80");
  });

  it("keeps an authorized boutique with no lines at zero", () => {
    const result = compareAuthorizedStores(
      [{ ...kaloum, id: "store-empty", name: "Madina" }],
      [],
      [],
    );
    expect(result.rows).toEqual([
      expect.objectContaining({
        storeId: "store-empty",
        name: "Madina",
        saleCount: 0,
        salesTotal: 0,
        expenseCount: 0,
        expenseTotal: 0,
        net: 0,
      }),
    ]);
  });

  it("does not add a combined money total across different currencies", () => {
    const result = compareAuthorizedStores(
      [
        kaloum,
        { id: "store-xof", name: "Dixinn", currency: "XOF", isActive: true, isHeadquarters: false },
      ],
      [
        { storeId: "store-kaloum", amount: 1000 },
        { storeId: "store-xof", amount: 500 },
      ],
      [],
    );
    expect(result.boutiqueTotals.money).toBeNull();
    expect(result.boutiqueTotals.moneyOmitted).toBe("mixed_currency");
    expect(result.rows.find((row) => row.storeId === "store-kaloum")?.salesTotal).toBe(1000);
    expect(result.rows.find((row) => row.storeId === "store-xof")?.salesTotal).toBe(500);
  });

  it("leaves an unreadable amount out of the sums", () => {
    const result = compareAuthorizedStores(
      [kaloum],
      [{ storeId: "store-kaloum", amount: "pas-un-nombre" }, { storeId: "store-kaloum", amount: "2500" }],
      [],
    );
    expect(result.rows[0].salesTotal).toBe(2500);
    expect(result.rows[0].saleCount).toBe(1);
    expect(result.unreadableAmountCount).toBe(1);
  });
});

describe("loadStoreComparison — authorized organization scope", () => {
  const periodStart = new Date("2026-12-01T00:00:00.000Z");
  const periodEnd = new Date("2026-12-11T23:59:59.999Z");

  it("queries stores, sales and expenses with the organization filter and omits a store outside that organization", async () => {
    const calls: Array<{ table: string; select: string; options: unknown }> = [];
    const fetchRows: ComparisonFetcher = async (table, select, options) => {
      calls.push({ table, select, options });
      if (table === "stores") {
        return [
          { id: "store-kaloum", name: "Kaloum", currency: "GNF", is_active: true, is_headquarters: true, organization_id: "org-1" },
          { id: "store-out", name: "Hors périmètre", currency: "GNF", is_active: true, is_headquarters: false, organization_id: "org-2" },
        ];
      }
      if (table === "sales") {
        return [
          { store_id: "store-kaloum", total_amount: 1500, organization_id: "org-1" },
          { store_id: "store-out", total_amount: 9999, organization_id: "org-2" },
          { store_id: "store-out", total_amount: 50, organization_id: "org-1" },
        ];
      }
      if (table === "expenses") {
        return [{ store_id: "store-out", amount: 80, organization_id: "org-1" }];
      }
      return [];
    };

    const result = await loadStoreComparison(
      { organizationId: "org-1", periodStart, periodEnd },
      fetchRows,
    );

    expect(calls.map((call) => call.table)).toEqual(["stores", "sales", "expenses"]);
    for (const call of calls) {
      expect(call.select).toContain("organization_id");
      expect(call.options).toMatchObject({
        filters: expect.arrayContaining([
          { column: "organization_id", operator: "eq", value: "org-1" },
        ]),
      });
    }
    expect(result.rows.map((row) => row.name)).toEqual(["Kaloum"]);
    expect(result.rows[0].salesTotal).toBe(1500);
    expect(result.rows[0].expenseTotal).toBe(0);
    expect(result.omittedLineCount).toBe(2);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("store-out");
    expect(serialized).not.toContain("Hors périmètre");
    expect(serialized).not.toContain("9999");
    expect(serialized).not.toContain("org-2");
  });

  it("does not fetch when no organization is selected", async () => {
    let called = false;
    const fetchRows: ComparisonFetcher = async () => {
      called = true;
      return [];
    };
    await expect(loadStoreComparison(
      { organizationId: "", periodStart, periodEnd },
      fetchRows,
    )).rejects.toThrow(/organization required/);
    expect(called).toBe(false);
  });
});

describe("store comparison screen stays on the reports role and the organization read", () => {
  const page = fs.readFileSync(path.join(process.cwd(), "src/pages/StoreComparison.tsx"), "utf8");
  const app = fs.readFileSync(path.join(process.cwd(), "src/App.tsx"), "utf8");
  const loader = fs.readFileSync(path.join(process.cwd(), "src/lib/loadStoreComparison.ts"), "utf8");

  it("uses FINANCIAL_ROLES, the same gate as reports", () => {
    const route = app.slice(app.indexOf('path="/dashboard/store-comparison"'), app.indexOf('path="/dashboard/expenses"'));
    expect(route).toContain("allowedRoles={FINANCIAL_ROLES}");
    expect(route).toContain("<StoreComparison />");
    expect(page).toContain("FINANCIAL_ROLES.includes(userRole)");
    expect(page).not.toContain("get_admin_stores_summary");
    expect(page).not.toContain("service_role");
    expect(loader).not.toMatch(/\.(insert|update|upsert|delete)\(/);
  });
});
