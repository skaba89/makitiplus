import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CustomerDetailDialog } from "@/components/customers/CustomerDetailDialog";

const db = vi.hoisted(() => ({ or: vi.fn(), limit: vi.fn(), eq: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => ({
      select() { return this; },
      eq(key: string, value: string) { db.eq(table, key, value); return this; },
      order() { return this; },
      or(value: string) { db.or(value); return this; },
      limit(size: number) { return table === "sales" ? { data: [] } : db.limit(size); },
    }),
  },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "seller" }, userRole: null }) }));
vi.mock("@/hooks/useOrgSelector", () => ({ useOrgSelector: () => ({ effectiveOrgId: "org" }) }));
vi.mock("@/hooks/useCurrency", () => ({ useCurrency: () => ({ formatPrice: String }) }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const timestamp = "2026-01-08T11:32:10.345678+00:00";
const rows = Array.from({ length: 51 }, (_, index) => ({
  created_at: timestamp, id: String(151 - index), description: `Entry ${index}`,
  type: index === 50 ? "credit" : "payment", amount: 10, due_date: null,
}));

function openHistory() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <CustomerDetailDialog isOpen onClose={vi.fn()} customer={{
        id: "c1", user_id: "seller", name: "Test", organization_id: "org", store_id: null,
        phone: null, email: null, address: null, notes: null, created_at: timestamp, updated_at: timestamp,
        total_credit: 10, total_purchases: 20, credit_ceiling: null, credit_term_days: null,
      }} />
    </QueryClientProvider>,
  );
}

it("retains the first 50 entries on error and resumes after the exact timestamp and id", async () => {
  db.limit.mockResolvedValueOnce({ data: rows })
    .mockResolvedValueOnce({ error: new Error("offline") })
    .mockResolvedValueOnce({ data: rows.slice(50) });
  openHistory();
  fireEvent.click(await screen.findByText("history.older"));
  await screen.findByText("history.olderError");
  expect(screen.getByText("Entry 49")).toBeVisible();
  expect(screen.queryByText("Entry 50")).toBeNull();
  fireEvent.click(screen.getByText("history.retry"));
  await screen.findByText("Entry 50");
  expect(screen.getByText("history.noDueDate")).toBeVisible();
  expect(screen.queryByText("history.older")).toBeNull();
  expect(screen.getAllByText(/^Entry /)).toHaveLength(51);
  expect(db.limit).toHaveBeenCalledWith(51);
  expect(db.eq).toHaveBeenCalledWith("customer_credits", "customer_id", "c1");
  expect(db.or.mock.calls).toEqual(Array(2).fill([
    `created_at.lt."${timestamp}",and(created_at.eq."${timestamp}",id.lt.102)`,
  ]));
});

it("does not offer an empty page for exactly 50 entries", async () => {
  db.limit.mockResolvedValueOnce({ data: rows.slice(0, 50) });
  openHistory();
  await screen.findByText("Entry 49");
  expect(screen.queryByText("history.older")).toBeNull();
});
