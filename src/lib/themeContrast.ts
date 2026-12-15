/** Select black or white using WCAG relative luminance for HSL theme tokens. */
export function readableThemeForeground(value: string): string {
  const match = /^\s*(-?\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)%\s+(\d+(?:\.\d+)?)%\s*$/.exec(value);
  if (!match) return "0 0% 100%";
  const h = ((Number(match[1]) % 360) + 360) % 360;
  const s = Number(match[2]) / 100;
  const l = Number(match[3]) / 100;
  if (![h,s,l].every(Number.isFinite) || s > 1 || l > 1) return "0 0% 100%";
  const a = s * Math.min(l, 1 - l);
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(0) + 0.7152 * channel(8) + 0.0722 * channel(4);
  return (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05) ? "0 0% 0%" : "0 0% 100%";
}

export type ThemeChannel = "primary" | "secondary" | "accent" | "success";

/**
 * Valeurs « par défaut » historiques : celles posées par la base à la création
 * d'un store_settings (DEFAULT de la migration) et celles de l'ancien thème
 * Émeraude Prestige. Une boutique qui a encore ces valeurs n'a rien
 * personnalisé : on laisse alors s'appliquer les tokens Sahel Pro (clair,
 * sombre, plein soleil) au lieu de figer ces couleurs en style inline.
 */
const LEGACY_DEFAULTS: Record<ThemeChannel, string[]> = {
  primary: ["16 80% 50%", "161 94% 24%"],
  secondary: ["38 60% 92%", "152 39% 90%"],
  accent: ["38 70% 88%", "40 49% 84%"],
  success: ["152 60% 42%", "153 65% 25%"],
};

const normalizeHsl = (value: string) => value.trim().replace(/\s+/g, " ");

export function isCustomThemeColor(channel: ThemeChannel, value: string | null | undefined): value is string {
  if (!value || !value.trim()) return false;
  return !LEGACY_DEFAULTS[channel].includes(normalizeHsl(value));
}

/**
 * La sidebar est sombre dans tous les thèmes : une couleur de marque foncée
 * y serait illisible. On garde la teinte et on remonte la luminosité.
 */
export function sidebarAccentFor(value: string): string {
  const match = /^\s*(-?\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)%\s+(\d+(?:\.\d+)?)%\s*$/.exec(value);
  if (!match) return value;
  const [h, s, l] = [Number(match[1]), Number(match[2]), Number(match[3])];
  return `${h} ${Math.min(s, 70)}% ${Math.max(l, 64)}%`;
}
