import { describe, expect, it } from "vitest";
import { summarizeCreditAging } from "@/lib/creditAgingSummary";
import {
  CreditCeilingError,
  allocatePaymentToOpenLines,
  applyPartialPayment,
  assertCreditWithinCeiling,
  dueDateForCreditInsert,
  receivableLines,
  summarizeReceivables,
} from "@/lib/creditSchedule";

describe("credit schedules", () => {
  it("a partial payment reduces the open balance", () => {
    expect(applyPartialPayment(10_000, 4_000)).toBe(6_000);

    const allocated = allocatePaymentToOpenLines(
      [{ id: "historical", dueDate: null, openAmount: 10_000 }],
      4_000,
    );

    expect(allocated.unallocated).toBe(0);
    expect(allocated.lines).toEqual([
      { id: "historical", dueDate: null, openAmount: 6_000 },
    ]);
  });

  it("a ceiling blocks a new credit", () => {
    expect(() => assertCreditWithinCeiling(8_000, 2_001, 10_000)).toThrow(CreditCeilingError);
    expect(assertCreditWithinCeiling(8_000, 2_000, 10_000)).toBe(10_000);
    expect(assertCreditWithinCeiling(8_000, 5_000, null)).toBe(13_000);
  });

  it("a historical sale without a due date stays without one", () => {
    expect(dueDateForCreditInsert({
      recordedDueDate: null,
      isNewRow: false,
      termDays: 30,
      today: "2026-12-11",
    })).toBeNull();

    const rows = receivableLines({
      customers: [{ id: "customer", totalCredit: 4_000 }],
      openLines: [],
    });

    expect(rows).toEqual([{ dueDate: null, outstandingMinor: 4_000 }]);
    expect(summarizeCreditAging(rows, "2026-12-11").buckets.unknown).toBe(4_000);
  });

  it("pays the earliest due date first and leaves an undated line undated", () => {
    const allocated = allocatePaymentToOpenLines([
      { id: "later", dueDate: "2026-12-20", openAmount: 500 },
      { id: "undated", dueDate: null, openAmount: 500 },
      { id: "sooner", dueDate: "2026-12-01", openAmount: 500 },
    ], 700);

    expect(allocated.lines).toEqual([
      { id: "sooner", dueDate: "2026-12-01", openAmount: 0 },
      { id: "later", dueDate: "2026-12-20", openAmount: 300 },
      { id: "undated", dueDate: null, openAmount: 500 },
    ]);
  });

  it("keeps a scheduled remainder out of the unknown bucket", () => {
    const summary = summarizeReceivables({
      customers: [{ id: "customer", totalCredit: 1_000 }],
      openLines: [{ customerId: "customer", dueDate: "2026-12-20", openAmount: 600 }],
    }, "2026-12-11");

    expect(summary.total).toBe(1_000);
    expect(summary.buckets.current).toBe(600);
    expect(summary.buckets.unknown).toBe(400);
  });

  it("gives a new credit the customer term and keeps an explicit date", () => {
    expect(dueDateForCreditInsert({
      recordedDueDate: null,
      isNewRow: true,
      termDays: 30,
      today: "2026-12-11",
    })).toBe("2027-01-10");
    expect(dueDateForCreditInsert({
      recordedDueDate: "2026-12-24",
      isNewRow: true,
      termDays: 30,
      today: "2026-12-11",
    })).toBe("2026-12-24");
    expect(dueDateForCreditInsert({
      recordedDueDate: null,
      isNewRow: true,
      termDays: null,
      today: "2026-12-11",
    })).toBeNull();
  });

  it.each([1.5, 0, -1, Number.NaN])("rejects a payment of %s", (payment) => {
    expect(() => applyPartialPayment(1_000, payment)).toThrow(RangeError);
  });
});
