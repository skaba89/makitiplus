import type { CurrencyConfig } from "@/utils/currencies";

export interface MoneyParts {
  /** Signe explicite ("+", "−" ou "") */
  sign: string;
  /** Partie numérique formatée, sans signe ni devise (ex. "1 250 000" ou "1,2") */
  value: string;
  /** Suffixe d'échelle pour l'affichage compact (ex. "M"), sinon "" */
  scale: string;
  /** Symbole de devise affiché (ex. "GNF", "F") */
  symbol: string;
  /** Position du symbole */
  position: "before" | "after";
}

export interface MoneyFormatOptions {
  /** Affichage compact au-delà du seuil : 1 250 000 → 1,3 M */
  compact?: boolean;
  /** Seuil à partir duquel le compact s'applique (défaut : 1 000 000) */
  compactFrom?: number;
  /** Afficher "+" devant les montants positifs */
  showPlus?: boolean;
  /** Libellés d'échelle localisés */
  scaleLabels?: { thousand: string; million: string; billion: string };
}

const DEFAULT_SCALES = { thousand: "k", million: "M", billion: "Md" };

/**
 * Découpe un montant en parties affichables. Fonction pure : même résultat que
 * `formatPrice` (src/utils/currencies.ts) pour l'affichage non compact, mais
 * avec le signe, le nombre et la devise séparés pour pouvoir les styler.
 * Espaces fines insécables normalisées en espaces insécables simples pour
 * rester lisibles sur les polices système Android anciennes.
 */
export function formatMoneyParts(amount: number, currency: CurrencyConfig, options: MoneyFormatOptions = {}): MoneyParts {
  const { compact = false, compactFrom = 1_000_000, showPlus = false, scaleLabels = DEFAULT_SCALES } = options;
  const safe = Number.isFinite(amount) ? amount : 0;
  const abs = Math.abs(safe);
  const sign = safe < 0 ? "−" : showPlus && safe > 0 ? "+" : "";

  let value: string;
  let scale = "";
  if (compact && abs >= compactFrom) {
    const [divisor, label] =
      abs >= 1_000_000_000 ? [1_000_000_000, scaleLabels.billion]
      : abs >= 1_000_000 ? [1_000_000, scaleLabels.million]
      : [1_000, scaleLabels.thousand];
    const scaled = abs / divisor;
    value = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: scaled < 10 ? 1 : 0 }).format(scaled);
    scale = label;
  } else {
    value = new Intl.NumberFormat("fr-FR", {
      minimumFractionDigits: currency.decimals,
      maximumFractionDigits: currency.decimals,
    }).format(abs);
  }

  return {
    sign,
    value: value.replace(/[\u202F\u00A0]/g, "\u00A0"),
    scale,
    symbol: currency.displaySymbol || currency.symbol,
    position: currency.position,
  };
}

/** Version texte (lecteurs d'écran, exports, attributs title). */
export function formatMoney(amount: number, currency: CurrencyConfig, options: MoneyFormatOptions = {}): string {
  const p = formatMoneyParts(amount, currency, options);
  const number = `${p.sign}${p.value}${p.scale ? `\u00A0${p.scale}` : ""}`;
  return p.position === "before" ? `${p.symbol}${number}` : `${number}\u00A0${p.symbol}`;
}
