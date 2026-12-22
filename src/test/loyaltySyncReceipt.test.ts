import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));

import { creditLoyaltyAfterSync, decideSyncedSaleLoyalty } from "@/lib/posLoyaltyCredit";
import { generateReceiptText, loyaltyLine, type ReceiptData } from "@/utils/receiptGenerator";

const SALE_ID = "6f1c2b8e-1a2b-4c3d-8e9f-0a1b2c3d4e5f";
const args = {
  p_sale_number: "VTE-OFF-12",
  p_customer_phone: "620000001",
  p_total_amount: 85000,
};

describe("MKP-011 — points des ventes hors-ligne à la synchro", () => {
  beforeEach(() => rpc.mockReset());

  it("demande le crédit pour une vente rejouée avec téléphone et total entier", () => {
    expect(decideSyncedSaleLoyalty("create_sale_with_limit", args, SALE_ID))
      .toEqual({ action: "earn", saleId: SALE_ID, saleNumber: "VTE-OFF-12" });
    expect(decideSyncedSaleLoyalty("create_credit_sale_atomic", args, SALE_ID).action).toBe("earn");
  });

  it.each([
    ["autre RPC", "set_store_role_limit", args, SALE_ID],
    ["sans téléphone", "create_sale_with_limit", { ...args, p_customer_phone: null }, SALE_ID],
    ["total non entier", "create_sale_with_limit", { ...args, p_total_amount: 10.5 }, SALE_ID],
    ["retour RPC non UUID", "create_sale_with_limit", args, { id: SALE_ID }],
    ["arguments absents", "create_sale_with_limit", null, SALE_ID],
  ])("ignore : %s", (_label, name, a, result) => {
    expect(decideSyncedSaleLoyalty(name as string, a, result).action).toBe("skip");
  });

  it("appelle la RPC idempotente une seule fois et renvoie le résultat", async () => {
    rpc.mockResolvedValue({ data: { idempotent_replay: false, points: 85, reason: "earned", balance: 95 }, error: null });
    const out = await creditLoyaltyAfterSync("create_sale_with_limit", args, SALE_ID);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("earn_loyalty_points_for_sale", { p_sale_id: SALE_ID, p_sale_number: "VTE-OFF-12" });
    expect(out).toMatchObject({ points: 85, balance: 95 });
  });

  it("n'appelle rien quand la vente ne donne pas droit aux points", async () => {
    expect(await creditLoyaltyAfterSync("create_sale_with_limit", { ...args, p_customer_phone: "" }, SALE_ID)).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("n'échoue jamais : l'erreur est remontée au rappel et la synchro continue", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    const onError = vi.fn();
    await expect(creditLoyaltyAfterSync("create_sale_with_limit", args, SALE_ID, onError)).resolves.toBeNull();
    expect(onError).toHaveBeenCalledTimes(1);
  });
});

describe("MKP-011 — solde de points sur le reçu", () => {
  const base: ReceiptData = {
    saleNumber: "VTE-1", date: new Date("2026-12-22T10:00:00Z"),
    items: [{ product_name: "Riz", quantity: 1, unit_price: 85000, total_price: 85000 }] as ReceiptData["items"],
    subtotal: 85000, total: 85000, paymentMethod: "cash", amountPaid: 85000, change: 0,
    businessName: "Diallo Test",
  };

  it("formate les points gagnés et le solde", () => {
    expect(loyaltyLine({ loyalty: { pointsEarned: 85, balance: 1250 } })).toBe("Fidélité : +85 pts · solde 1 250 pts");
  });

  it("n'affiche rien sans donnée fiable", () => {
    expect(loyaltyLine({})).toBeNull();
    expect(loyaltyLine({ loyalty: { pointsEarned: -1, balance: 3 } })).toBeNull();
    expect(loyaltyLine({ loyalty: { pointsEarned: 1.5, balance: 3 } })).toBeNull();
  });

  it.each(["default", "minimal", "detailed", "african"] as const)("le reçu texte %s porte la ligne fidélité", (template) => {
    const text = generateReceiptText({ ...base, template, loyalty: { pointsEarned: 85, balance: 95 } });
    expect(text).toContain("Fidélité : +85 pts · solde 95 pts");
    expect(generateReceiptText({ ...base, template })).not.toContain("Fidélité");
  });
});
