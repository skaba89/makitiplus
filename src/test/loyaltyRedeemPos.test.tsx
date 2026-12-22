import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock("@/hooks/useCurrency", () => ({
  useCurrency: () => ({
    formatPrice: (value: number) => `${value} GNF`,
    availablePaymentMethods: ["orange_money"],
    phoneCode: "+224",
  }),
}));

import { POSPaymentDialog } from "@/components/pos/POSPaymentDialog";
import { loyaltyRedeemErrorMessage, maxUsablePoints, normalizeLoyaltyRedeem, parseLoyaltyQuote } from "@/lib/loyaltyRedeem";
import { generateReceiptText, loyaltyLine } from "@/utils/receiptGenerator";
import { CRITICAL_RPC_NAMES } from "@/lib/offlineQueue";

describe("MKP-011 — règles pures de l'utilisation des points", () => {
  it("borne les points au solde et au reste à payer", () => {
    expect(maxUsablePoints(300, 100, 85000)).toBe(300);
    expect(maxUsablePoints(300, 100, 12050)).toBe(120);
    expect(maxUsablePoints(300, 100, 0)).toBe(0);
    expect(maxUsablePoints(0, 100, 85000)).toBe(0);
    expect(maxUsablePoints(300, 0, 85000)).toBe(0);
  });

  it("rejette un usage de points mal formé", () => {
    expect(normalizeLoyaltyRedeem({ points: 10, pointValue: 100 })).toEqual({ points: 10, pointValue: 100 });
    expect(normalizeLoyaltyRedeem({ points: 0, pointValue: 100 })).toBeNull();
    expect(normalizeLoyaltyRedeem({ points: 1.5, pointValue: 100 })).toBeNull();
    expect(normalizeLoyaltyRedeem({ points: 10, pointValue: -1 })).toBeNull();
    expect(normalizeLoyaltyRedeem(undefined)).toBeNull();
  });

  it("lit la réponse serveur de façon défensive", () => {
    expect(parseLoyaltyQuote({ available: true, balance: 300, point_value_minor: 100 })).toEqual({ available: true, balance: 300, pointValue: 100 });
    expect(parseLoyaltyQuote({ available: true, balance: "300", point_value_minor: 100 })).toEqual({ available: false, reason: "invalid" });
    expect(parseLoyaltyQuote({ available: false, reason: "no_points" })).toEqual({ available: false, reason: "no_points" });
    expect(parseLoyaltyQuote(null)).toEqual({ available: false, reason: "invalid" });
  });

  it("traduit les refus serveur pour le vendeur", () => {
    expect(loyaltyRedeemErrorMessage("points_insuffisants")).toMatch(/plus assez de points/);
    expect(loyaltyRedeemErrorMessage("total_fidelite_incoherent")).toMatch(/valeur du point a changé/);
    expect(loyaltyRedeemErrorMessage("autre")).toBeNull();
  });

  it("une vente avec points rejouée après coupure ne se perd jamais", () => {
    expect(CRITICAL_RPC_NAMES.has("create_sale_redeeming_loyalty")).toBe(true);
  });

  it("le reçu montre les points utilisés et le nouveau solde", () => {
    expect(loyaltyLine({ loyaltyRedeemed: { points: 200, amount: 20000 }, loyalty: { pointsEarned: 65, balance: 165 } }))
      .toBe("Points utilisés : 200 pts (remise 20 000) · Fidélité : +65 pts · solde 165 pts");
    const text = generateReceiptText({
      saleNumber: "VTE-1", date: new Date("2026-12-22T10:00:00Z"), items: [], subtotal: 85000, total: 65000,
      discount: 20000, paymentMethod: "cash", amountPaid: 65000, change: 0, businessName: "Test",
      loyaltyRedeemed: { points: 200, amount: 20000 },
    });
    expect(text).toContain("Points utilisés : 200 pts (remise 20 000)");
  });
});

describe("MKP-011 — fenêtre de paiement", () => {
  beforeEach(() => {
    rpc.mockReset();
    vi.useRealTimers();
  });

  function renderDialog(online: boolean) {
    const onConfirm = vi.fn();
    const utils = render(<POSPaymentDialog isOpen onClose={() => {}} total={85000} onConfirm={onConfirm} isLoading={false} online={online} />);
    return { onConfirm, ...utils };
  }

  it("applique les points, baisse le montant à payer et les transmet à la vente", async () => {
    rpc.mockResolvedValue({ data: { available: true, reason: "ok", balance: 300, point_value_minor: 100 }, error: null });
    const { onConfirm } = renderDialog(true);
    fireEvent.change(screen.getByLabelText("Téléphone (optionnel)"), { target: { value: "620000001" } });
    await waitFor(() => expect(screen.getByTestId("loyalty-redeem")).toBeInTheDocument(), { timeout: 2000 });
    expect(rpc).toHaveBeenCalledWith("get_loyalty_redeem_quote", { p_customer_phone: "620000001" });

    fireEvent.change(screen.getByLabelText(/Points à utiliser/), { target: { value: "200" } });
    fireEvent.click(screen.getByTestId("loyalty-apply"));
    expect(screen.getByTestId("payment-amount-due")).toHaveTextContent("65000 GNF");
    expect(screen.getByTestId("loyalty-applied")).toHaveTextContent("200 points utilisés");

    fireEvent.click(screen.getByTestId("confirm-sale-btn"));
    expect(onConfirm).toHaveBeenCalledWith("cash", 65000, undefined, "620000001", undefined, undefined, { points: 200, pointValue: 100 });
  });

  it("refuse plus de points que le maximum utilisable", async () => {
    rpc.mockResolvedValue({ data: { available: true, reason: "ok", balance: 300, point_value_minor: 1000 }, error: null });
    renderDialog(true);
    fireEvent.change(screen.getByLabelText("Téléphone (optionnel)"), { target: { value: "620000001" } });
    await waitFor(() => expect(screen.getByTestId("loyalty-redeem")).toBeInTheDocument(), { timeout: 2000 });
    expect(screen.getByLabelText(/Points à utiliser \(max 85\)/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Points à utiliser/), { target: { value: "86" } });
    expect(screen.getByTestId("loyalty-apply")).toBeDisabled();
  });

  it("hors connexion : aucun appel serveur, message explicite, vente sans points", async () => {
    const { onConfirm } = renderDialog(false);
    fireEvent.change(screen.getByLabelText("Téléphone (optionnel)"), { target: { value: "620000001" } });
    expect(screen.getByTestId("loyalty-offline")).toBeInTheDocument();
    await act(async () => { await new Promise((r) => setTimeout(r, 500)); });
    expect(rpc).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("confirm-sale-btn"));
    expect(onConfirm).toHaveBeenCalledWith("cash", 85000, undefined, "620000001", undefined);
  });

  it("n'affiche rien quand l'utilisation des points est désactivée", async () => {
    rpc.mockResolvedValue({ data: { available: false, reason: "redeem_disabled" }, error: null });
    renderDialog(true);
    fireEvent.change(screen.getByLabelText("Téléphone (optionnel)"), { target: { value: "620000001" } });
    await waitFor(() => expect(rpc).toHaveBeenCalled(), { timeout: 2000 });
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByTestId("loyalty-redeem")).toBeNull();
  });
});
