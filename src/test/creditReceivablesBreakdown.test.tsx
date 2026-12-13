import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CreditReceivablesBreakdown } from "@/components/customers/CreditReceivablesBreakdown";
import { summarizeReceivables } from "@/lib/creditSchedule";

const summary = summarizeReceivables({
  customers: [{ id: "customer", totalCredit: 4_000 }],
  openLines: [],
}, "2026-12-11");

describe("credit receivables breakdown", () => {
  it("shows a historical balance in the bucket that has no due date", () => {
    expect(summary.buckets.unknown).toBe(4_000);
    render(
      <CreditReceivablesBreakdown
        title="Balance âgée des créances"
        asOfLabel="Au 11/12/2026"
        totalLabel="Total ouvert"
        total={summary.total}
        formatAmount={(amount) => String(amount)}
        rows={[
          { key: "current", label: "Non échu", amount: summary.buckets.current },
          { key: "unknown", label: "Sans échéance", amount: summary.buckets.unknown },
        ]}
      />,
    );
    expect(screen.getByRole("heading", { name: "Balance âgée des créances" })).toBeInTheDocument();
    expect(screen.getByText("Sans échéance")).toBeInTheDocument();
    expect(screen.getAllByText("4000").length).toBeGreaterThan(0);
    expect(screen.queryByText(/\d{4}-\d{2}-\d{2}/)).not.toBeInTheDocument();
  });
});
