import { describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";
import { earnLoyaltyPoints, emptyLoyaltyBook, pointsForAmount } from "@/lib/loyaltyEarn";
import { decidePosLoyaltyCredit } from "@/lib/posLoyaltyCredit";

describe("loyalty earn idempotency", () => {
  it("credits integer points once for a sale number", () => {
    const first = earnLoyaltyPoints(emptyLoyaltyBook("cust-1"), {
      saleNumber: "VTE-100",
      amountMinor: 5000,
      minorUnitsPerPoint: 1000,
    });
    expect(first.idempotentReplay).toBe(false);
    expect(first.points).toBe(5);
    expect(first.book.pointsBalance).toBe(5);
    expect(first.book.earns).toHaveLength(1);

    const replay = earnLoyaltyPoints(first.book, {
      saleNumber: "VTE-100",
      amountMinor: 9000,
      minorUnitsPerPoint: 100,
    });
    expect(replay.idempotentReplay).toBe(true);
    expect(replay.points).toBe(5);
    expect(replay.book).toBe(first.book);
    expect(replay.book.pointsBalance).toBe(5);
    expect(replay.book.earns).toHaveLength(1);
  });

  it("credits a different sale number again", () => {
    const first = earnLoyaltyPoints(emptyLoyaltyBook("cust-1"), {
      saleNumber: "VTE-100",
      amountMinor: 5000,
      minorUnitsPerPoint: 1000,
    });
    const second = earnLoyaltyPoints(first.book, {
      saleNumber: "VTE-101",
      amountMinor: 2500,
      minorUnitsPerPoint: 1000,
    });
    expect(second.idempotentReplay).toBe(false);
    expect(second.points).toBe(2);
    expect(second.book.pointsBalance).toBe(7);
  });

  it.each([10.5, 0, -20, Number.NaN])("rejects amount %s before any earn is stored", (amountMinor) => {
    const book = emptyLoyaltyBook("cust-1");
    expect(() => earnLoyaltyPoints(book, { saleNumber: "VTE-1", amountMinor, minorUnitsPerPoint: 1000 })).toThrow(/invalid_amount/);
    expect(book.earns).toHaveLength(0);
    expect(book.pointsBalance).toBe(0);
  });

  it("floors points from integer minor units", () => {
    expect(pointsForAmount(1999, 1000)).toBe(1);
    expect(() => pointsForAmount(1000, 1.5)).toThrow(/invalid_rate/);
  });
});

describe("POS loyalty decision", () => {
  const online = {
    offline: false,
    saleId: "sale-1",
    saleNumber: "VTE-100",
    customerPhone: "+224600000000",
    totalAmount: 5000,
  };

  it("defers offline sales instead of earning inside the reserved queue", () => {
    expect(decidePosLoyaltyCredit({ ...online, offline: true })).toEqual({ action: "defer_offline" });
  });

  it("asks for an earn only when the online sale has a phone and an integer total", () => {
    expect(decidePosLoyaltyCredit(online)).toEqual({ action: "earn", saleId: "sale-1", saleNumber: "VTE-100" });
    expect(decidePosLoyaltyCredit({ ...online, customerPhone: "  " }).action).toBe("skip");
    expect(decidePosLoyaltyCredit({ ...online, totalAmount: 10.5 }).action).toBe("skip");
  });

  it("wires the POS callback to the idempotent RPC without editing the offline queue", () => {
    const root = process.cwd();
    const pos = fs.readFileSync(path.join(root, "src/pages/POS.tsx"), "utf8");
    const credit = fs.readFileSync(path.join(root, "src/lib/posLoyaltyCredit.ts"), "utf8");
    const hook = fs.readFileSync(path.join(root, "src/hooks/useOfflineSale.ts"), "utf8");
    expect(pos).toContain("decidePosLoyaltyCredit");
    expect(pos).toContain("requestPosLoyaltyCredit");
    expect(credit).toContain('supabase.rpc("earn_loyalty_points_for_sale"');
    expect(hook).not.toContain("earn_loyalty_points_for_sale");
  });
});
