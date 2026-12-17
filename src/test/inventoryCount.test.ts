import { describe, expect, it } from "vitest";
import {
  applyScan,
  buildRecordPayload,
  effectiveCount,
  filterLines,
  inventoryRpcErrorMessage,
  lineVariance,
  parseCountInput,
  startArgs,
  summarizeCount,
  type CountLine,
} from "@/lib/inventoryCount";
import { parseCountLineRow, parseInventoryCountRow } from "@/lib/inventoryCountApi";

const line = (over: Partial<CountLine> = {}): CountLine => ({
  productId: "p1",
  productName: "Riz parfumé 5 kg",
  barcode: "6111000000011",
  unitCost: 1000,
  snapshotQuantity: 10,
  expectedQuantity: null,
  countedQuantity: null,
  appliedDelta: null,
  ...over,
});

describe("parseCountInput", () => {
  it("accepte un entier positif ou nul, refuse le reste", () => {
    expect(parseCountInput("")).toEqual({ kind: "empty" });
    expect(parseCountInput("  ")).toEqual({ kind: "empty" });
    expect(parseCountInput("0")).toEqual({ kind: "value", value: 0 });
    expect(parseCountInput(" 12 ")).toEqual({ kind: "value", value: 12 });
    for (const bad of ["-1", "1.5", "1,5", "1e3", "abc", "1234567890"]) {
      expect(parseCountInput(bad)).toEqual({ kind: "invalid" });
    }
  });
});

describe("écart et brouillons", () => {
  it("utilise l'attendu serveur pour une ligne enregistrée", () => {
    const l = line({ expectedQuantity: 9, countedQuantity: 8 });
    expect(lineVariance(l, {})).toBe(-1);
  });
  it("estime l'écart d'un brouillon sur le stock d'ouverture", () => {
    const l = line({ expectedQuantity: 9, countedQuantity: 8 });
    expect(lineVariance(l, { p1: "12" })).toBe(2);
    expect(effectiveCount(l, { p1: "12" })).toBe(12);
  });
  it("une ligne non comptée n'a pas d'écart", () => {
    expect(lineVariance(line(), {})).toBeNull();
    expect(lineVariance(line(), { p1: "x" })).toBeNull();
  });
});

describe("buildRecordPayload", () => {
  it("n'envoie que les lignes modifiées, et l'effacement d'un comptage", () => {
    const lines = [
      line({ productId: "a", productName: "A" }),
      line({ productId: "b", productName: "B", expectedQuantity: 3, countedQuantity: 3 }),
      line({ productId: "c", productName: "C", expectedQuantity: 3, countedQuantity: 2 }),
      line({ productId: "d", productName: "D" }),
    ];
    const { payload, invalid } = buildRecordPayload(lines, { a: "7", b: "3", c: "", d: "" });
    expect(invalid).toEqual([]);
    expect(payload).toEqual([
      { product_id: "a", counted_quantity: "7" },
      { product_id: "c", counted_quantity: null },
    ]);
  });
  it("signale les saisies invalides sans les envoyer", () => {
    const { payload, invalid } = buildRecordPayload([line()], { p1: "-2" });
    expect(payload).toEqual([]);
    expect(invalid).toEqual(["Riz parfumé 5 kg"]);
  });
});

describe("summarizeCount", () => {
  const lines = [
    line({ productId: "a", expectedQuantity: 10, countedQuantity: 8, unitCost: 1000 }),
    line({ productId: "b", expectedQuantity: 5, countedQuantity: 6, unitCost: null }),
    line({ productId: "c", expectedQuantity: 4, countedQuantity: 4 }),
    line({ productId: "d", snapshotQuantity: 3, unitCost: 500 }),
  ];
  it("conserve les non comptés par défaut", () => {
    expect(summarizeCount(lines, "keep")).toEqual({
      total: 4, counted: 3, uncounted: 1, linesWithVariance: 2,
      varianceQuantity: -1, varianceValue: -2000, missingCost: 1,
    });
  });
  it("met les non comptés à zéro sur demande", () => {
    const s = summarizeCount(lines, "zero");
    expect([s.linesWithVariance, s.varianceQuantity, s.varianceValue]).toEqual([3, -4, -3500]);
  });
});

describe("filterLines", () => {
  const lines = [
    line({ productId: "a", productName: "Huile Dinor", barcode: "111", expectedQuantity: 2, countedQuantity: 2 }),
    line({ productId: "b", productName: "Sucre", barcode: "222", expectedQuantity: 5, countedQuantity: 4 }),
    line({ productId: "c", productName: "Lait concentré", barcode: null }),
  ];
  it("filtre non comptés, écarts et recherche sans accents", () => {
    expect(filterLines(lines, {}, "uncounted", "").map((l) => l.productId)).toEqual(["c"]);
    expect(filterLines(lines, {}, "variance", "").map((l) => l.productId)).toEqual(["b"]);
    expect(filterLines(lines, { c: "1" }, "uncounted", "").map((l) => l.productId)).toEqual([]);
    expect(filterLines(lines, {}, "all", "concentre").map((l) => l.productId)).toEqual(["c"]);
    expect(filterLines(lines, {}, "all", "222").map((l) => l.productId)).toEqual(["b"]);
  });
});

describe("applyScan", () => {
  const lines = [line({ productId: "a", barcode: "111", expectedQuantity: 2, countedQuantity: 2 }), line({ productId: "b", barcode: "222" })];
  it("ajoute 1 à la ligne du code lu", () => {
    const first = applyScan(lines, {}, " 222 ");
    expect(first).toEqual({ drafts: { b: "1" }, productId: "b", value: 1 });
    const second = applyScan(lines, first!.drafts, "222");
    expect(second?.value).toBe(2);
    expect(applyScan(lines, {}, "111")?.value).toBe(3);
  });
  it("ignore un code inconnu ou vide", () => {
    expect(applyScan(lines, {}, "999")).toBeNull();
    expect(applyScan(lines, {}, " ")).toBeNull();
  });
});

describe("startArgs", () => {
  it("n'envoie la liste de produits que pour un inventaire partiel, dédoublonnée", () => {
    expect(startArgs({ storeId: "s", scope: "full", productIds: ["a"], blind: false, note: "  " }))
      .toEqual({ p_store_id: "s", p_scope: "full", p_product_ids: null, p_blind: false, p_note: null });
    expect(startArgs({ storeId: "s", scope: "partial", productIds: ["a", "a", "b"], blind: true, note: " fin de mois " }))
      .toEqual({ p_store_id: "s", p_scope: "partial", p_product_ids: ["a", "b"], p_blind: true, p_note: "fin de mois" });
  });
});

describe("inventoryRpcErrorMessage", () => {
  it("traduit les codes SQL des RPC", () => {
    expect(inventoryRpcErrorMessage({ code: "42501" })).toMatch(/gérants/);
    expect(inventoryRpcErrorMessage({ code: "23505" })).toMatch(/déjà en cours/);
    expect(inventoryRpcErrorMessage({ code: "22P02" })).toMatch(/entier/);
    expect(inventoryRpcErrorMessage({ code: "22023", message: "Inventaire clôturé" })).toBe("Inventaire clôturé");
    expect(inventoryRpcErrorMessage(null)).toMatch(/Réessayez/);
  });
});

describe("lecture défensive des réponses", () => {
  it("écarte un inventaire illisible", () => {
    const ok = { id: "i", count_number: "INV-000001", store_id: "s", scope: "full", status: "completed", created_at: "2026-12-18T10:00:00Z",
      blind: true, adjusted_lines: 2, variance_quantity: -3, variance_value: "-2500.00" };
    expect(parseInventoryCountRow(ok)).toMatchObject({ number: "INV-000001", blind: true, varianceQuantity: -3, varianceValue: -2500 });
    expect(parseInventoryCountRow({ ...ok, status: "applied" })).toBeNull();
    expect(parseInventoryCountRow({ ...ok, scope: "x" })).toBeNull();
    expect(parseInventoryCountRow(null)).toBeNull();
  });
  it("refuse une ligne dont comptage et attendu sont incohérents", () => {
    const base = { product_id: "p", product_name: "Riz", snapshot_quantity: 4, unit_cost: "1000.00" };
    expect(parseCountLineRow({ ...base, expected_quantity: 4, counted_quantity: 3 })).toMatchObject({ expectedQuantity: 4, countedQuantity: 3, unitCost: 1000 });
    expect(parseCountLineRow({ ...base, expected_quantity: null, counted_quantity: 3 })).toBeNull();
    expect(parseCountLineRow({ ...base, counted_quantity: -1, expected_quantity: 1 })).toBeNull();
    expect(parseCountLineRow({ ...base, snapshot_quantity: "x" })).toBeNull();
  });
});
