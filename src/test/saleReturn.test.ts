import { describe, expect, it } from "vitest";
import { formatRefundReceipt } from "@/lib/refundReceipt";
import { previewReturnRefund } from "@/lib/returnRefundPreview";
import { SaleReturnError, SaleReturnLedger, quoteSaleReturn, type SaleRecord } from "@/lib/saleReturn";

const orgA = "org-a";
const orgB = "org-b";

function sale(overrides: Partial<SaleRecord> = {}): SaleRecord {
  return {
    id: "sale-1",
    organizationId: orgA,
    storeId: "store-1",
    saleNumber: "VNT-100",
    paymentMethod: "cash",
    totalMinor: 100,
    customerId: null,
    lines: [{ id: "line-a", productId: "prod-1", productName: "Riz", quantity: 3, totalMinor: 100 }],
    ...overrides,
  };
}

function ledgerWith(record = sale()): SaleReturnLedger {
  const ledger = new SaleReturnLedger();
  ledger.addSale(record);
  ledger.addProduct({ id: "prod-1", organizationId: orgA, storeId: "store-1", stock: 7 });
  ledger.addCustomer({ id: "cust-1", organizationId: orgA, totalCredit: 500 });
  return ledger;
}

const actor = { organizationId: orgA, actorId: "user-1", role: "manager" as const };

describe("sale return", () => {
  it("posts a partial return tied to the original sale and refunds the historical share", async () => {
    const ledger = ledgerWith();
    const receipt = await ledger.post({
      ...actor,
      saleId: "sale-1",
      clientRequestId: "req-partial",
      lines: [{ saleItemId: "line-a", quantity: 1, restock: true }],
    });
    expect(receipt.kind).toBe("refund");
    expect(receipt.saleId).toBe("sale-1");
    expect(receipt.saleNumber).toBe("VNT-100");
    expect(receipt.totalMinor).toBe(previewReturnRefund(100, 3, 0, 1));
    expect(receipt.lines[0]).toMatchObject({ quantity: 1, refundMinor: 33, restock: true });
    expect(ledger.stockOf("prod-1")).toBe(8);
    expect(ledger.cashRefundMinor(orgA)).toBe(33);
    expect(ledger.expectedCash(orgA, 1000, 100, 10)).toBe(1057);
    expect(ledger.auditLog()).toEqual([
      expect.objectContaining({ action: "sale.return", saleId: "sale-1", totalMinor: 33, settlement: "cash" }),
    ]);
    expect(formatRefundReceipt(receipt)).toContain("Vente d'origine : VNT-100");
    expect(formatRefundReceipt(receipt)).toContain("Total remboursé : 33");

    const rest = await ledger.post({
      ...actor,
      saleId: "sale-1",
      clientRequestId: "req-rest",
      lines: [{ saleItemId: "line-a", quantity: 2, restock: false }],
    });
    expect(rest.totalMinor).toBe(67);
    expect(receipt.totalMinor + rest.totalMinor).toBe(100);
    expect(ledger.stockOf("prod-1")).toBe(8);
  });

  it("rejects an over-return above the maximum returnable quantity", async () => {
    const ledger = ledgerWith();
    await expect(ledger.post({
      ...actor,
      saleId: "sale-1",
      clientRequestId: "req-over",
      lines: [{ saleItemId: "line-a", quantity: 4, restock: true }],
    })).rejects.toMatchObject({ code: "over_return" });
    expect(ledger.returnCount()).toBe(0);
    expect(ledger.stockOf("prod-1")).toBe(7);

    await ledger.post({
      ...actor,
      saleId: "sale-1",
      clientRequestId: "req-two",
      lines: [{ saleItemId: "line-a", quantity: 2, restock: true }],
    });
    await expect(ledger.post({
      ...actor,
      saleId: "sale-1",
      clientRequestId: "req-two-more",
      lines: [{ saleItemId: "line-a", quantity: 2, restock: true }],
    })).rejects.toMatchObject({ code: "over_return" });
    expect(ledger.stockOf("prod-1")).toBe(9);
    expect(ledger.returnCount()).toBe(1);
  });

  it("a second organization cannot see the sale", async () => {
    const ledger = ledgerWith();
    expect(ledger.visibleSale(orgB, "sale-1")).toBeNull();
    expect(ledger.visibleSales(orgB)).toEqual([]);
    expect(ledger.visibleSale(orgA, "sale-1")?.saleNumber).toBe("VNT-100");
    await expect(ledger.post({
      organizationId: orgB,
      actorId: "user-b",
      role: "manager",
      saleId: "sale-1",
      clientRequestId: "req-foreign",
      lines: [{ saleItemId: "line-a", quantity: 1, restock: true }],
    })).rejects.toMatchObject({ code: "not_found", message: "Vente introuvable" });
    expect(ledger.returnCount()).toBe(0);
    expect(ledger.auditLog()).toEqual([]);
    expect(ledger.stockOf("prod-1")).toBe(7);
  });

  it("accepts a full return, keeps a defective unit out of stock, and reduces customer credit", async () => {
    const record = sale({
      paymentMethod: "credit",
      customerId: "cust-1",
      totalMinor: 90,
      lines: [
        { id: "line-a", productId: "prod-1", productName: "Riz", quantity: 2, totalMinor: 60 },
        { id: "line-b", productId: "prod-1", productName: "Riz", quantity: 1, totalMinor: 40 },
      ],
    });
    const ledger = ledgerWith(record);
    const quoted = quoteSaleReturn(record, new Map(), [
      { saleItemId: "line-a", quantity: 2, restock: true },
      { saleItemId: "line-b", quantity: 1, restock: false },
    ]);
    expect(quoted.totalMinor).toBe(90);
    expect(quoted.settlement).toBe("customer_credit");
    const receipt = await ledger.post({
      ...actor,
      saleId: "sale-1",
      clientRequestId: "req-full",
      lines: [
        { saleItemId: "line-a", quantity: 2, restock: true },
        { saleItemId: "line-b", quantity: 1, restock: false },
      ],
    });
    expect(receipt.totalMinor).toBe(90);
    expect(receipt.settlement).toBe("customer_credit");
    expect(ledger.stockOf("prod-1")).toBe(9);
    expect(ledger.creditOf("cust-1")).toBe(410);
    expect(ledger.creditLedger()).toEqual([
      expect.objectContaining({ type: "refund", amount: 90, saleId: "sale-1" }),
    ]);
    expect(ledger.cashRefundMinor(orgA)).toBe(0);
  });

  it("replays the same request once under concurrency and rejects a different payload", async () => {
    const ledger = ledgerWith();
    const input = {
      ...actor,
      saleId: "sale-1",
      clientRequestId: "req-same",
      lines: [{ saleItemId: "line-a", quantity: 1, restock: true }],
    };
    const [first, second] = await Promise.all([ledger.post(input), ledger.post(input)]);
    expect(second).toEqual(first);
    expect(ledger.returnCount()).toBe(1);
    expect(ledger.stockOf("prod-1")).toBe(8);
    expect(ledger.auditLog()).toHaveLength(1);
    await expect(ledger.post({ ...input, lines: [{ saleItemId: "line-a", quantity: 2, restock: true }] }))
      .rejects.toMatchObject({ code: "conflict" });
    expect(ledger.stockOf("prod-1")).toBe(8);
  });

  it("serializes two concurrent returns so the second cannot pass the remaining quantity", async () => {
    const ledger = ledgerWith();
    const results = await Promise.allSettled([
      ledger.post({ ...actor, saleId: "sale-1", clientRequestId: "req-a", lines: [{ saleItemId: "line-a", quantity: 2, restock: true }] }),
      ledger.post({ ...actor, saleId: "sale-1", clientRequestId: "req-b", lines: [{ saleItemId: "line-a", quantity: 2, restock: true }] }),
    ]);
    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(SaleReturnError);
    expect((rejected[0] as PromiseRejectedResult).reason.code).toBe("over_return");
    expect(ledger.returnCount()).toBe(1);
    expect(ledger.stockOf("prod-1")).toBe(9);
  });

  it("requires the dedicated permission unless the organization grants it", async () => {
    const ledger = ledgerWith();
    await expect(ledger.post({
      ...actor,
      role: "vendeur",
      saleId: "sale-1",
      clientRequestId: "req-seller",
      lines: [{ saleItemId: "line-a", quantity: 1, restock: true }],
    })).rejects.toMatchObject({ code: "forbidden" });
    const granted = await ledger.post({
      ...actor,
      role: "vendeur",
      permissionOverride: true,
      saleId: "sale-1",
      clientRequestId: "req-granted",
      lines: [{ saleItemId: "line-a", quantity: 1, restock: true }],
    });
    expect(granted.totalMinor).toBe(33);
    expect(ledger.auditLog()).toHaveLength(1);
  });

  it("rejects a fractional historical amount", () => {
    const record = sale({ totalMinor: 10.5 });
    expect(() => quoteSaleReturn(record, new Map(), [{ saleItemId: "line-a", quantity: 1, restock: true }]))
      .toThrow(SaleReturnError);
  });
});
