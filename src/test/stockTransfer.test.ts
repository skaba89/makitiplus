import { describe, expect, it } from "vitest";
import {
  allowedTransferActions,
  buildCreateTransferArgs,
  buildReceiptPayload,
  cancelReturnsStockToSource,
  draftErrorMessage,
  parsePositiveQuantity,
  transferProgress,
  transferRpcErrorMessage,
  validateTransferDraft,
  type TransferLine,
} from "@/lib/stockTransfer";
import { parseTransferRow } from "@/lib/stockTransferApi";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

describe("allowedTransferActions mirrors the G10 SQL guards", () => {
  it.each([
    ["draft", ["send", "cancel"]],
    ["shipped", ["mark_in_transit", "receive", "cancel"]],
    ["in_transit", ["receive", "cancel"]],
    ["partial_receipt", ["receive", "cancel"]],
    ["complete_receipt", []],
    ["cancelled", []],
  ] as const)("%s → %j", (status, actions) => {
    expect(allowedTransferActions(status)).toEqual(actions);
  });

  it("only returns stock to the source once it actually left (shipped and later)", () => {
    expect(cancelReturnsStockToSource("draft")).toBe(false);
    expect(cancelReturnsStockToSource("shipped")).toBe(true);
    expect(cancelReturnsStockToSource("partial_receipt")).toBe(true);
    expect(cancelReturnsStockToSource("complete_receipt")).toBe(false);
  });
});

describe("parsePositiveQuantity refuses what the SQL refuses (no silent truncation)", () => {
  it.each(["1", "12", " 7 "])("accepts %j", (raw) => expect(parsePositiveQuantity(raw)).toBe(Number(raw.trim())));
  it.each(["0", "-1", "1.9", "1,5", "", "abc", "01", "1e3"])("rejects %j", (raw) => expect(parsePositiveQuantity(raw)).toBeNull());
});

describe("validateTransferDraft", () => {
  const line = (over: Partial<{ productId: string; quantity: string; available: number | null }> = {}) => ({
    productId: "p1", productName: "Riz 25 kg", quantity: "3", available: 10, ...over,
  });

  it("accepts a valid draft", () => {
    expect(validateTransferDraft({ fromStoreId: A, toStoreId: B, lines: [line()] })).toEqual([]);
  });

  it("refuses missing or identical stores and empty drafts", () => {
    expect(validateTransferDraft({ fromStoreId: "", toStoreId: B, lines: [line()] }).map((e) => e.kind)).toEqual(["stores_missing"]);
    expect(validateTransferDraft({ fromStoreId: A, toStoreId: A, lines: [line()] }).map((e) => e.kind)).toEqual(["same_store"]);
    expect(validateTransferDraft({ fromStoreId: A, toStoreId: B, lines: [] }).map((e) => e.kind)).toEqual(["no_lines"]);
  });

  it("flags duplicates, invalid quantities and quantities above source stock", () => {
    const kinds = validateTransferDraft({
      fromStoreId: A, toStoreId: B,
      lines: [line(), line(), line({ productId: "p2", quantity: "1.5" }), line({ productId: "p3", quantity: "11" })],
    }).map((e) => e.kind);
    expect(kinds).toEqual(["duplicate_product", "invalid_quantity", "exceeds_stock"]);
  });

  it("does not block on unknown stock (the server re-checks under lock at shipping)", () => {
    expect(validateTransferDraft({ fromStoreId: A, toStoreId: B, lines: [line({ quantity: "500", available: null })] })).toEqual([]);
  });

  it("explains every error in French", () => {
    expect(draftErrorMessage({ kind: "exceeds_stock", productName: "Riz", available: 4 })).toBe("Riz : seulement 4 en stock dans la boutique de départ.");
  });

  it("builds the create_stock_transfer payload with integer strings and trimmed notes", () => {
    expect(buildCreateTransferArgs({ fromStoreId: A, toStoreId: B, lines: [line({ quantity: " 3 " })], notes: "  urgent " })).toEqual({
      p_from_store_id: A, p_to_store_id: B, p_items: [{ product_id: "p1", quantity: "3" }], p_notes: "urgent",
    });
    expect(buildCreateTransferArgs({ fromStoreId: A, toStoreId: B, lines: [line()], notes: "   " }).p_notes).toBeNull();
  });
});

describe("buildReceiptPayload — cumulative receipt", () => {
  const lines: TransferLine[] = [
    { productId: "p1", productName: "Riz", quantity: 10, quantityReceived: 4 },
    { productId: "p2", productName: "Huile", quantity: 5, quantityReceived: 0 },
    { productId: "p3", productName: "Sucre", quantity: 2, quantityReceived: 2 },
  ];

  it("sends only lines that progress, as cumulative totals", () => {
    expect(buildReceiptPayload(lines, { p1: "10", p2: "3", p3: "2" })).toEqual({
      items: [{ product_id: "p1", quantity_received: "10" }, { product_id: "p2", quantity_received: "3" }],
      errors: [],
    });
  });

  it("never resends an already-recorded total (the server would reject it with 23505)", () => {
    expect(buildReceiptPayload(lines, { p1: "4" })).toEqual({ items: [], errors: [{ kind: "nothing_to_receive" }] });
  });

  it("refuses decreases, overshoots and non-integers", () => {
    expect(buildReceiptPayload(lines, { p1: "3", p2: "6", p3: "x" }).errors.map((e) => e.kind)).toEqual(["decrease", "exceeds_shipped", "invalid_quantity"]);
  });

  it("computes progress without counting over-receipt", () => {
    expect(transferProgress(lines)).toEqual({ shipped: 17, received: 6, remaining: 11 });
  });
});

describe("transferRpcErrorMessage", () => {
  it("maps SQLSTATEs to user messages", () => {
    expect(transferRpcErrorMessage({ code: "42501" })).toMatch(/non autorisée/);
    expect(transferRpcErrorMessage({ code: "23505" })).toMatch(/déjà été réceptionnée/);
    expect(transferRpcErrorMessage({ code: "22023", message: 'Stock insuffisant pour "Riz": disponible 2, demandé 5' })).toMatch(/Stock insuffisant/);
    expect(transferRpcErrorMessage(null)).toBe("Opération impossible.");
  });
});

describe("parseTransferRow", () => {
  const row = {
    id: "t1", transfer_number: "TRF-0001", status: "partial_receipt", from_store_id: A, to_store_id: B,
    notes: null, created_at: "2026-12-17T10:00:00Z",
    stock_transfer_items: [
      { product_id: "p2", product_name: "Sucre", quantity: 2, quantity_received: 1 },
      { product_id: "p1", product_name: "Riz", quantity: 10, quantity_received: 0 },
    ],
  };

  it("parses a valid row and sorts lines by name", () => {
    const t = parseTransferRow(row)!;
    expect(t.status).toBe("partial_receipt");
    expect(t.lines.map((l) => l.productName)).toEqual(["Riz", "Sucre"]);
  });

  it("drops rows with an unknown status (e.g. legacy 'pending' before the G10 rename)", () => {
    expect(parseTransferRow({ ...row, status: "pending" })).toBeNull();
  });

  it("drops rows with an unreadable line rather than showing a partial transfer", () => {
    expect(parseTransferRow({ ...row, stock_transfer_items: [{ product_id: "p1", product_name: "Riz", quantity: -1 }] })).toBeNull();
    expect(parseTransferRow(null)).toBeNull();
  });
});
