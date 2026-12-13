import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import Reports from "@/pages/Reports";
import { parseReportStats } from "@/components/reports/reportStats";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc,
    from: () => ({
      data: [],
      select() { return this; },
      eq() { return this; },
      is() { return this; },
    }),
  },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "seller" } }) }));
vi.mock("@/hooks/useOrgSelector", () => ({ useOrgSelector: () => ({ effectiveOrgId: "org" }) }));
vi.mock("@/hooks/useCurrency", () => ({ useCurrency: () => ({ currency: { symbol: "GNF" } }) }));
vi.mock("@/hooks/useDisplayCurrency", () => ({
  useDisplayCurrency: () => ({ formatDisplayPrice: (value: number) => value + " GNF" }),
}));
vi.mock("@/components/dashboard/DashboardLayout", () => ({
  DashboardLayout: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/components/ui/org-selector", () => ({ OrgSelector: () => null }));
vi.mock("@/components/ui/currency-display-selector", () => ({ CurrencyDisplaySelector: () => null }));
vi.mock("@/components/saas/PlanLimitGuard", () => ({ FeatureGate: () => null }));
vi.mock("@/components/reports/EnhancedDashboardStats", () => ({ EnhancedDashboardStats: () => null }));
vi.mock("@/components/ui/chart", () => ({ ChartContainer: () => null, ChartTooltip: () => null, ChartTooltipContent: () => null }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }), Trans: () => null }));

const empty = {
  totalSales: 0, totalCost: 0, totalExpenses: 0, totalTransactions: 0, expenseCount: 0,
  grossMargin: 0, grossMarginPct: 0, totalDiscount: 0,
  paymentBreakdown: [], dailySales: [], topProducts: [],
};

it("accepts a genuine period with no activity", () => {
  expect(parseReportStats([empty])).toMatchObject({ operatingResult: 0, salesLessExpenses: 0 });
});

it("rejects unavailable, ambiguous and incomplete financial results", () => {
  for (const payload of [null, [], [empty, empty], {}, { ...empty, totalCost: null },
    { ...empty, totalExpenses: NaN }, { ...empty, grossMargin: undefined }]) {
    expect(() => parseReportStats(payload)).toThrow();
  }
});

it("hides unavailable figures and restores a negative margin and result on retry", async () => {
  rpc.mockResolvedValueOnce({ error: new Error("offline") })
    .mockResolvedValueOnce({ data: null, error: null })
    .mockResolvedValueOnce({ data: {
      ...empty, totalSales: 100000, totalCost: 110000, totalExpenses: 15000,
      grossMargin: -10000, grossMarginPct: -10, totalTransactions: 1, expenseCount: 1,
    } });
  const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter><Reports /></MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByRole("alert", {}, { timeout: 3000 })).toHaveTextContent("unavailable.message");
  expect(screen.queryByText("stats.revenue.title")).toBeNull();
  expect(screen.queryByText("0 GNF")).toBeNull();
  fireEvent.click(screen.getByText("unavailable.retry"));
  expect(await screen.findByText("-25000 GNF", {}, { timeout: 3000 })).toBeVisible();
  expect(screen.getByText("-10000 GNF")).toBeVisible();
  expect(screen.getByText("85000 GNF")).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
});