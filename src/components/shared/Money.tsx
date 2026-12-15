import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { useCurrency } from "@/hooks/useCurrency";
import type { CurrencyConfig } from "@/utils/currencies";
import { formatMoney, formatMoneyParts, type MoneyFormatOptions } from "./money-format";

type MoneySize = "sm" | "md" | "lg" | "xl" | "display";
type MoneyTone = "default" | "muted" | "positive" | "negative" | "auto";

const SIZE: Record<MoneySize, { value: string; symbol: string }> = {
  sm: { value: "text-sm font-semibold", symbol: "text-xs" },
  md: { value: "text-base font-semibold", symbol: "text-xs" },
  lg: { value: "text-xl font-bold", symbol: "text-sm" },
  xl: { value: "text-amount-lg", symbol: "text-sm font-semibold" },
  display: { value: "text-display", symbol: "text-base font-semibold" },
};

const TONE: Record<Exclude<MoneyTone, "auto">, string> = {
  default: "text-foreground",
  muted: "text-muted-foreground",
  positive: "text-success",
  negative: "text-destructive",
};

export interface MoneyTextProps extends MoneyFormatOptions {
  amount: number;
  currency: CurrencyConfig;
  size?: MoneySize;
  tone?: MoneyTone;
  /** Masque le symbole de devise (colonnes de tableau à devise unique) */
  hideSymbol?: boolean;
  className?: string;
  "data-testid"?: string;
}

/**
 * Montant formaté, chiffres tabulaires, devise plus petite et atténuée.
 * Version pure (devise fournie) — utiliser `<Money>` dans l'app.
 */
export function MoneyText({
  amount, currency, size = "md", tone = "default", hideSymbol = false, className, compact, compactFrom, showPlus,
  "data-testid": testId,
}: MoneyTextProps) {
  const { t } = useTranslation("ui");
  const scaleLabels = { thousand: t("money.thousand"), million: t("money.million"), billion: t("money.billion") };
  const opts = { compact, compactFrom, showPlus, scaleLabels };
  const parts = formatMoneyParts(amount, currency, opts);
  const resolvedTone = tone === "auto" ? (amount < 0 ? "negative" : amount > 0 ? "positive" : "default") : tone;
  const symbol = hideSymbol ? null : (
    <span className={cn("font-medium text-muted-foreground", SIZE[size].symbol)}>{parts.symbol}</span>
  );

  return (
    <span
      className={cn("inline-flex items-baseline gap-1 whitespace-nowrap tabular-nums", TONE[resolvedTone], className)}
      title={parts.scale ? formatMoney(amount, currency, { showPlus }) : undefined}
      data-testid={testId}
    >
      {parts.position === "before" && symbol}
      <span className={SIZE[size].value}>
        {parts.sign}{parts.value}{parts.scale && `\u00A0${parts.scale}`}
      </span>
      {parts.position === "after" && symbol}
    </span>
  );
}

export type MoneyProps = Omit<MoneyTextProps, "currency"> & { currency?: CurrencyConfig };

/** Montant dans la devise de la boutique (ou celle fournie). */
export function Money({ currency, ...props }: MoneyProps) {
  const { currency: storeCurrency } = useCurrency();
  return <MoneyText currency={currency ?? storeCurrency} {...props} />;
}
