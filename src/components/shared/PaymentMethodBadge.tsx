import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import {
  FALLBACK_PAYMENT_ICON, PAYMENT_LOGOS, PAYMENT_METHODS, isPaymentMethodKey, type PaymentMethodKey,
} from "./payment-methods";

type Size = "sm" | "md" | "lg";

const MARK_SIZE: Record<Size, string> = {
  sm: "h-5 w-5 rounded-md text-[9px]",
  md: "h-6 w-6 rounded-md text-[10px]",
  lg: "h-9 w-9 rounded-lg text-xs",
};
const ICON_SIZE: Record<Size, string> = { sm: "h-3 w-3", md: "h-3.5 w-3.5", lg: "h-5 w-5" };

/**
 * Pastille de marque d'un moyen de paiement : logo officiel s'il est déclaré
 * dans PAYMENT_LOGOS, sinon monogramme ou icône sur la couleur du moyen.
 * Décorative : le libellé est toujours rendu à côté (jamais la couleur seule).
 */
export function PaymentMethodMark({ method, size = "md", className }: { method: string; size?: Size; className?: string }) {
  const key: PaymentMethodKey | null = isPaymentMethodKey(method) ? method : null;
  const visual = key ? PAYMENT_METHODS[key] : null;
  const logo = key ? PAYMENT_LOGOS[key] : undefined;

  if (logo) {
    return (
      <img src={logo} alt="" aria-hidden="true" loading="lazy" decoding="async"
        className={cn("shrink-0 bg-card object-contain", MARK_SIZE[size], className)} />
    );
  }
  const Icon = visual?.icon ?? (visual?.monogram ? null : FALLBACK_PAYMENT_ICON);
  return (
    <span aria-hidden="true"
      className={cn("inline-flex shrink-0 items-center justify-center font-extrabold leading-none tracking-tight",
        MARK_SIZE[size], visual?.solid ?? "bg-muted text-foreground", className)}>
      {Icon ? <Icon className={ICON_SIZE[size]} strokeWidth={2.4} /> : visual?.monogram}
    </span>
  );
}

export function usePaymentMethodLabel() {
  const { t } = useTranslation("ui");
  return (method: string) => t(`payment.${isPaymentMethodKey(method) ? method : "other"}`);
}

export interface PaymentMethodBadgeProps {
  method: string;
  size?: Size;
  /** Libellé imposé (ex. libellé déjà traduit par l'écran appelant) */
  label?: string;
  className?: string;
}

/** Badge « pastille + libellé », pour tableaux, reçus, historiques. */
export function PaymentMethodBadge({ method, size = "md", label, className }: PaymentMethodBadgeProps) {
  const getLabel = usePaymentMethodLabel();
  const visual = isPaymentMethodKey(method) ? PAYMENT_METHODS[method] : null;
  return (
    <span className={cn(
      "inline-flex items-center gap-1.5 rounded-full py-0.5 pl-0.5 pr-2.5 font-semibold",
      size === "lg" ? "text-sm" : "text-xs",
      visual?.soft ?? "bg-muted text-foreground",
      className,
    )}>
      <PaymentMethodMark method={method} size={size === "lg" ? "md" : "sm"} className="rounded-full" />
      {label ?? getLabel(method)}
    </span>
  );
}
