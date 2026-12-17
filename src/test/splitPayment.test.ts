import { describe, expect, it } from "vitest";
import {
  buildSplitPayload,
  initialSplitLines,
  isSplitMethod,
  nextAvailableMethod,
  roundMoney,
  settleOnLine,
  summarizeSplit,
  type SplitLine,
} from "@/lib/splitPayment";
import { paymentLabel } from "@/utils/receiptGenerator";

const line = (method: SplitLine["method"], amount: number, reference = ""): SplitLine => ({ method, amount, reference });

describe("summarizeSplit — règles du modèle standard caisse", () => {
  it("accepte espèces + Orange Money avec monnaie rendue en espèces", () => {
    const s = summarizeSplit([line("cash", 2000), line("orange_money", 1500)], 3000);
    expect(s).toMatchObject({ paid: 3500, cash: 2000, remaining: 0, change: 500, ok: true, issues: [] });
  });

  it("accepte un règlement exact sans espèces", () => {
    expect(summarizeSplit([line("orange_money", 1000), line("card", 2000)], 3000).ok).toBe(true);
  });

  it("signale ce qui reste à payer", () => {
    const s = summarizeSplit([line("cash", 1000), line("wave", 1500)], 3000);
    expect(s.remaining).toBe(500);
    expect(s.issues).toContain("insufficient");
    expect(s.ok).toBe(false);
  });

  it("refuse une monnaie que seuls des moyens non espèces devraient rendre", () => {
    expect(summarizeSplit([line("orange_money", 2500), line("card", 1000)], 3000).issues).toContain("change_without_cash");
    expect(summarizeSplit([line("cash", 300), line("card", 3200)], 3000).issues).toContain("change_without_cash");
  });

  it("refuse une seule ligne, plus de quatre lignes, et les moyens en double", () => {
    expect(summarizeSplit([line("cash", 3000)], 3000).issues).toContain("too_few_lines");
    const five = [line("cash", 1), line("wave", 1), line("orange_money", 1), line("card", 1), line("mpesa", 2996)];
    expect(summarizeSplit(five, 3000).issues).toContain("too_many_lines");
    expect(summarizeSplit([line("cash", 1000), line("cash", 2000)], 3000).issues).toContain("duplicate_method");
  });

  it("refuse les montants nuls, négatifs, non finis ou à trois décimales", () => {
    for (const bad of [0, -5, Number.NaN, Number.POSITIVE_INFINITY, 1000.005, 100_000_001]) {
      expect(summarizeSplit([line("cash", bad), line("card", 3000)], 3000).issues).toContain("invalid_amount");
    }
    expect(summarizeSplit([line("cash", 1000.5), line("card", 1999.5)], 3000).ok).toBe(true);
  });

  it("refuse une référence de plus de 100 caractères", () => {
    expect(summarizeSplit([line("cash", 1000), line("wave", 2000, "x".repeat(101))], 3000).issues).toContain("reference_too_long");
  });

  it("n'accepte jamais un total nul", () => {
    expect(summarizeSplit([line("cash", 1), line("card", 1)], 0).ok).toBe(false);
  });
});

describe("buildSplitPayload", () => {
  it("garde l'ordre de saisie, arrondit au centime et ne garde la référence que pour le Mobile Money", () => {
    const payload = buildSplitPayload(
      [line("cash", 0.1 + 0.2, "ignorée"), line("orange_money", 2999.7, "  MP123 ")],
      3000,
    );
    expect(payload).toEqual({
      payments: [
        { method: "cash", amount: 0.3 },
        { method: "orange_money", amount: 2999.7, reference: "MP123" },
      ],
      amountPaid: 3000,
      change: 0,
    });
  });

  it("omet une référence vide et renvoie null quand le serveur refuserait", () => {
    expect(buildSplitPayload([line("cash", 2000), line("wave", 1500, "   ")], 3000)?.payments[1]).toEqual({ method: "wave", amount: 1500 });
    expect(buildSplitPayload([line("cash", 1000), line("wave", 1000)], 3000)).toBeNull();
  });
});

describe("aides de saisie", () => {
  it("propose espèces puis le premier autre moyen", () => {
    expect(initialSplitLines(["cash", "orange_money", "card"]).map((l) => l.method)).toEqual(["cash", "orange_money"]);
    expect(initialSplitLines(["orange_money", "card"]).map((l) => l.method)).toEqual(["orange_money", "card"]);
  });

  it("propose le prochain moyen libre, ou aucun", () => {
    expect(nextAvailableMethod([line("cash", 0), line("orange_money", 0)], ["cash", "orange_money", "card"])).toBe("card");
    expect(nextAvailableMethod([line("cash", 0), line("card", 0)], ["cash", "card"])).toBeNull();
  });

  it("solde la vente sur la ligne choisie sans jamais devenir négatif", () => {
    expect(settleOnLine([line("cash", 0), line("orange_money", 1200)], 0, 3000)[0].amount).toBe(1800);
    expect(settleOnLine([line("cash", 0), line("orange_money", 5000)], 0, 3000)[0].amount).toBe(0);
  });

  it("n'admet jamais le crédit ni le mixte comme moyen d'une ligne", () => {
    expect(isSplitMethod("credit")).toBe(false);
    expect(isSplitMethod("mixed")).toBe(false);
    expect(isSplitMethod("mtn_money")).toBe(true);
    expect(roundMoney(1.005 * 1000)).toBe(1005);
  });
});

describe("reçu — libellé du règlement", () => {
  it("détaille un paiement fractionné et laisse les autres inchangés", () => {
    expect(paymentLabel({ paymentMethod: "cash" })).toBe("Espèces");
    expect(
      paymentLabel({
        paymentMethod: "mixed",
        currencySymbol: "GNF",
        currencyPosition: "after",
        splitPayments: [
          { method: "cash", amount: 2000 },
          { method: "orange_money", amount: 1500, reference: "MP123" },
        ],
      }),
    ).toBe("Fractionné : Espèces 2.000 GNF + Orange Money 1.500 GNF (réf. MP123)");
    expect(paymentLabel({ paymentMethod: "mixed" })).toBe("Fractionné");
  });
});
