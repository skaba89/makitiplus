import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  fetchAllRows: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: mocks.rpc },
}));
vi.mock("@/lib/batchedFetch", () => ({
  fetchAllRows: mocks.fetchAllRows,
}));

import { loadDashboardOperatingInputs } from "@/lib/loadDashboardOperatingInputs";
import { buildOperatingStatementFromTotals } from "@/lib/dashboardOperatingStatement";

const period = {
  monthStart: "2026-12-01T00:00:00.000Z",
  monthEnd: "2026-12-31T22:59:59.999Z",
  expenseStart: "2026-12-01",
  expenseEnd: "2026-12-31",
  organizationId: "org-1",
};

function pageOfSales(count: number) {
  return Array.from({ length: count }, () => ({
    total_amount: 1000,
    amount_paid: 1000,
    change_amount: 0,
    sale_items: [{ quantity: 1, cost_price: 400 }],
  }));
}

describe("loadDashboardOperatingInputs", () => {
  beforeEach(() => {
    mocks.rpc.mockReset();
    mocks.fetchAllRows.mockReset();
  });

  it("uses the server sums and does not page when the function is available", async () => {
    mocks.rpc.mockResolvedValue({
      data: {
        status: "ok",
        revenue: 19000,
        knownCostOfGoodsSold: 10000,
        linesMissingCost: 0,
        operatingExpenses: 4200,
        cashOutAmount: 3700,
        expensesMissingPaymentMethod: 0,
        cashCollectedOnSales: 14000,
        creditPaymentsReceived: 1500,
        customerReceivables: 8000,
        saleCount: 3,
        expenseCount: 3,
      },
      error: null,
    });
    const loaded = await loadDashboardOperatingInputs({ ...period, useCallerOrganization: true });
    expect(loaded.status).toBe("ok");
    if (loaded.status !== "ok") return;
    const gnf = buildOperatingStatementFromTotals({ currency: "GNF", ...loaded.totals });
    const xof = buildOperatingStatementFromTotals({ currency: "XOF", ...loaded.totals });
    expect(gnf.operatingResult).toBe(4800);
    expect(xof.operatingResult).toBe(4800);
    expect(gnf.currency).toBe("GNF");
    expect(xof.currency).toBe("XOF");
    expect(mocks.fetchAllRows).not.toHaveBeenCalled();
    expect(mocks.rpc.mock.calls[0][1]).not.toHaveProperty("p_organization_id");
  });

  it("reads every page when the server function is absent, including past 500 rows", async () => {
    mocks.rpc.mockResolvedValue({
      data: null,
      error: { code: "PGRST202", message: "get_dashboard_operating_inputs" },
    });
    mocks.fetchAllRows.mockImplementation(async (table: string) => {
      if (table === "sales") return pageOfSales(501);
      return [];
    });
    const loaded = await loadDashboardOperatingInputs({ ...period, useCallerOrganization: true });
    expect(loaded.status).toBe("ok");
    if (loaded.status !== "ok") return;
    expect(loaded.totals.revenue).toBe(501000);
    expect(loaded.totals.knownCostOfGoodsSold).toBe(200400);
    expect(loaded.saleCount).toBe(501);
    const salesCall = mocks.fetchAllRows.mock.calls.find((call) => call[0] === "sales");
    expect(salesCall?.[2].orderBy).toEqual({ column: "id", ascending: true });
  });

  it("pages the selected organization for a super admin without calling the caller-org function", async () => {
    mocks.fetchAllRows.mockImplementation(async (table: string) => {
      if (table === "sales") return pageOfSales(2);
      if (table === "customer_credits") return [{ amount: "1500.00" }];
      if (table === "customers") return [{ total_credit: 8000 }];
      return [];
    });
    const loaded = await loadDashboardOperatingInputs({ ...period, useCallerOrganization: false });
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(loaded.status).toBe("ok");
    if (loaded.status !== "ok") return;
    expect(buildOperatingStatementFromTotals({ currency: "XOF", ...loaded.totals })).toMatchObject({
      currency: "XOF",
      revenue: 2000,
      cashIn: 3500,
      customerReceivables: 8000,
      operatingResult: 1200,
    });
  });

  it("withholds non-integer server sums instead of rounding them", async () => {
    mocks.rpc.mockResolvedValue({ data: { status: "withheld", revenue: 10.5 }, error: null });
    await expect(loadDashboardOperatingInputs({ ...period, useCallerOrganization: true })).resolves.toEqual({
      status: "withheld",
    });
    expect(mocks.fetchAllRows).not.toHaveBeenCalled();
  });
});
