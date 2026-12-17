import { Banknote, Clock, CreditCard, Shuffle, Wallet, type LucideIcon } from "lucide-react";

/**
 * Registre visuel des moyens de paiement — présentation uniquement.
 * Les valeurs (`cash`, `orange_money`…) sont celles stockées en base et
 * utilisées par la logique de vente : ne pas les renommer ici.
 */
export type PaymentMethodKey =
  | "cash" | "orange_money" | "mtn_money" | "wave" | "moov_money" | "mpesa" | "card" | "credit" | "mixed";

export interface PaymentMethodVisual {
  key: PaymentMethodKey;
  /** Classe de texte/fond plein (token --pay-*) */
  solid: string;
  /** Classe de fond doux + texte */
  soft: string;
  /** Icône lucide pour les moyens génériques */
  icon?: LucideIcon;
  /** Monogramme pour les opérateurs Mobile Money (aucun logo n'est redessiné) */
  monogram?: string;
}

/**
 * Ordre d'affichage. Choix « réalités de la Guinée » : espèces d'abord, puis
 * Orange Money (opérateur dominant), MTN MoMo, puis les autres opérateurs ;
 * la carte est rare, le crédit vient en dernier car il engage la boutique.
 * Le filtre par pays (src/utils/currencies.ts) décide lesquels apparaissent.
 */
export const PAYMENT_METHOD_ORDER: PaymentMethodKey[] = [
  "cash", "orange_money", "mtn_money", "wave", "moov_money", "mpesa", "card", "mixed", "credit",
];

export const PAYMENT_METHODS: Record<PaymentMethodKey, PaymentMethodVisual> = {
  cash: { key: "cash", solid: "bg-pay-cash text-pay-foreground", soft: "bg-pay-cash-soft text-pay-cash", icon: Banknote },
  orange_money: { key: "orange_money", solid: "bg-pay-orange text-pay-foreground", soft: "bg-pay-orange-soft text-pay-orange", monogram: "OM" },
  mtn_money: { key: "mtn_money", solid: "bg-pay-mtn text-pay-foreground", soft: "bg-pay-mtn-soft text-pay-mtn", monogram: "MTN" },
  wave: { key: "wave", solid: "bg-pay-wave text-pay-foreground", soft: "bg-pay-wave-soft text-pay-wave", monogram: "W" },
  moov_money: { key: "moov_money", solid: "bg-pay-moov text-pay-foreground", soft: "bg-pay-moov-soft text-pay-moov", monogram: "MV" },
  mpesa: { key: "mpesa", solid: "bg-pay-mpesa text-pay-foreground", soft: "bg-pay-mpesa-soft text-pay-mpesa", monogram: "MP" },
  card: { key: "card", solid: "bg-pay-card text-pay-foreground", soft: "bg-pay-card-soft text-pay-card", icon: CreditCard },
  credit: { key: "credit", solid: "bg-pay-credit text-pay-foreground", soft: "bg-pay-credit-soft text-pay-credit", icon: Clock },
  mixed: { key: "mixed", solid: "bg-foreground text-background", soft: "bg-muted text-foreground", icon: Shuffle },
};

/**
 * Logos officiels des opérateurs, servis depuis public/payment-logos/ (aucune
 * ressource externe : CSP). MakitiPlus ne redessine aucune marque : ce sont
 * les logos des opérateurs, mis au format carré 128 px. Sources et licences :
 * public/payment-logos/SOURCES.md. Le monogramme coloré reste l'affichage de
 * repli pour un moyen sans logo.
 */
export const PAYMENT_LOGOS: Partial<Record<PaymentMethodKey, string>> = {
  orange_money: "/payment-logos/orange_money.png",
  mtn_money: "/payment-logos/mtn_money.png",
  wave: "/payment-logos/wave.png",
  moov_money: "/payment-logos/moov_money.png",
  mpesa: "/payment-logos/mpesa.png",
};

export function isPaymentMethodKey(value: string): value is PaymentMethodKey {
  return value in PAYMENT_METHODS;
}

export function sortPaymentMethods<T extends string>(methods: readonly T[]): T[] {
  const rank = (m: string) => {
    const i = PAYMENT_METHOD_ORDER.indexOf(m as PaymentMethodKey);
    return i === -1 ? PAYMENT_METHOD_ORDER.length : i;
  };
  return [...methods].sort((a, b) => rank(a) - rank(b));
}

export const FALLBACK_PAYMENT_ICON = Wallet;

const PAYMENT_CHART_VAR: Record<PaymentMethodKey, string> = {
  cash: "--pay-cash", orange_money: "--pay-orange", mtn_money: "--pay-mtn", wave: "--pay-wave",
  moov_money: "--pay-moov", mpesa: "--pay-mpesa", card: "--pay-card", credit: "--pay-credit", mixed: "--foreground",
};

/** Couleur Recharts (fill/stroke) d'un moyen de paiement, alignée sur les tokens --pay-*. */
export function paymentChartColor(method: string): string {
  return `hsl(var(${isPaymentMethodKey(method) ? PAYMENT_CHART_VAR[method] : "--chart-muted"}))`;
}
