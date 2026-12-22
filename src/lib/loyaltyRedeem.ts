/**
 * MKP-011 partie 2 — utiliser ses points de fidélité en remise à la caisse.
 * Fonctions pures (testables) + lecture du solde côté serveur.
 */
import { supabase } from "@/integrations/supabase/client";

export interface LoyaltyRedeem {
  /** Nombre de points utilisés (entier > 0). */
  points: number;
  /** Valeur d'un point en GNF, telle que lue sur le serveur. */
  pointValue: number;
}

export type LoyaltyQuote =
  | { available: true; balance: number; pointValue: number }
  | { available: false; reason: "redeem_disabled" | "customer_unresolved" | "no_points" | "invalid" };

const MAX_POINTS = 2_147_483_647;

/** Rejette tout ce qui n'est pas un usage de points exploitable. */
export function normalizeLoyaltyRedeem(value: LoyaltyRedeem | null | undefined): LoyaltyRedeem | null {
  if (!value) return null;
  const { points, pointValue } = value;
  if (!Number.isSafeInteger(points) || points < 1 || points > MAX_POINTS) return null;
  if (!Number.isSafeInteger(pointValue) || pointValue < 1) return null;
  return { points, pointValue };
}

/** Points utilisables : ni plus que le solde, ni plus que ce qui reste à payer. */
export function maxUsablePoints(balance: number, pointValue: number, amountDue: number): number {
  if (!Number.isSafeInteger(balance) || balance <= 0) return 0;
  if (!Number.isSafeInteger(pointValue) || pointValue <= 0) return 0;
  if (!Number.isFinite(amountDue) || amountDue <= 0) return 0;
  return Math.max(0, Math.min(balance, Math.floor(amountDue / pointValue)));
}

export function parseLoyaltyQuote(data: unknown): LoyaltyQuote {
  if (!data || typeof data !== "object" || Array.isArray(data)) return { available: false, reason: "invalid" };
  const r = data as Record<string, unknown>;
  if (r.available === true) {
    const balance = r.balance;
    const pointValue = r.point_value_minor;
    if (typeof balance === "number" && Number.isSafeInteger(balance) && balance > 0 &&
        typeof pointValue === "number" && Number.isSafeInteger(pointValue) && pointValue > 0) {
      return { available: true, balance, pointValue };
    }
    return { available: false, reason: "invalid" };
  }
  const reason = r.reason;
  if (reason === "redeem_disabled" || reason === "customer_unresolved" || reason === "no_points") {
    return { available: false, reason };
  }
  return { available: false, reason: "invalid" };
}

export async function fetchLoyaltyQuote(customerPhone: string): Promise<LoyaltyQuote> {
  const { data, error } = await supabase.rpc("get_loyalty_redeem_quote" as never, { p_customer_phone: customerPhone } as never);
  if (error) throw error;
  return parseLoyaltyQuote(data);
}

/** Messages serveur → texte vendeur. */
export function loyaltyRedeemErrorMessage(message: string): string | null {
  if (/points_insuffisants/.test(message)) return "Le client n'a plus assez de points. Rechargez le solde.";
  if (/total_fidelite_incoherent/.test(message)) return "La valeur du point a changé. Rouvrez le paiement pour recalculer.";
  if (/fidelite_desactivee/.test(message)) return "L'utilisation des points est désactivée pour ce commerce.";
  if (/client_fidelite_introuvable/.test(message)) return "Client introuvable ou numéro partagé par plusieurs clients.";
  if (/remise_fidelite_excessive/.test(message)) return "La remise fidélité dépasse le montant de la vente.";
  return null;
}
