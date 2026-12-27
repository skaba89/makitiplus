/**
 * Forfaits MakitiPlus — la table `plans` est la seule source des prix (MKP-017).
 * Aucun montant n'est écrit dans l'interface.
 */
import { formatPrice, getCurrencyByCode } from "@/utils/currencies";

export const PLAN_NAMES: Record<string, string> = {
  starter: "Essai gratuit",
  pilot_national: "Pilote National",
  essentiel: "Essentiel",
  croissance: "Croissance",
  enterprise: "Enterprise",
};

export function planDisplayName(planId: string): string {
  return PLAN_NAMES[planId] ?? planId;
}

export interface PlanPrice {
  price_monthly: number;
  price_yearly: number | null;
  currency: string;
}

/** Montant dans la devise du contrat (GNF), jamais converti. */
export function formatContractPrice(amount: number, currencyCode: string): string {
  const currency = getCurrencyByCode(currencyCode);
  return currency ? formatPrice(amount, currency) : `${amount} ${currencyCode}`;
}

const MONTHS: Record<string, number> = { "1_month": 1, "3_months": 3, "6_months": 6 };

/** Montant à encaisser pour une durée de l'abonnement ; null si durée inconnue. */
export function planAmountDue(plan: PlanPrice, duration: string): number | null {
  if (duration === "1_year") return plan.price_yearly ?? plan.price_monthly * 12;
  const months = MONTHS[duration];
  return months ? plan.price_monthly * months : null;
}

interface UpgradablePlan extends PlanPrice {
  id: string;
  sort_order: number;
}

/** Forfaits payants supérieurs au forfait actuel (aucun pour le pilote). */
export function upgradePlansFor<T extends UpgradablePlan>(plans: T[] | undefined, planId: string | null | undefined): T[] {
  if (!plans || planId === "pilot_national") return [];
  const current = plans.find((plan) => plan.id === planId);
  return plans.filter((plan) =>
    plan.price_monthly > 0 && plan.id !== planId && (!current || plan.sort_order > current.sort_order));
}
