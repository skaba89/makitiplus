/**
 * Paiements fractionnés (R90-06) — logique pure, sans React ni réseau.
 *
 * Modèle « standard caisse » validé par le métier : une vente, 2 à 4 moyens
 * immédiats distincts ; la somme reçue couvre le total ; la monnaie se rend
 * uniquement en espèces. Le crédit client n'entre jamais dans un paiement
 * fractionné. Ces règles sont la copie exacte de normalize_split_payments
 * (migration 20261219100100) : le serveur reste juge, ce module évite
 * seulement d'envoyer une vente que le serveur refuserait.
 */

export const SPLIT_METHODS = [
  "cash",
  "orange_money",
  "mtn_money",
  "wave",
  "moov_money",
  "mpesa",
  "card",
] as const;

export type SplitMethod = (typeof SPLIT_METHODS)[number];

export const MIN_SPLIT_LINES = 2;
export const MAX_SPLIT_LINES = 4;
export const MAX_SPLIT_AMOUNT = 100_000_000;
export const MAX_REFERENCE_LENGTH = 100;

const MOBILE_MONEY: ReadonlySet<string> = new Set(["wave", "orange_money", "mtn_money", "moov_money", "mpesa"]);

export interface SplitLine {
  method: SplitMethod;
  amount: number;
  reference: string;
}

export type SplitIssue =
  | "too_few_lines"
  | "too_many_lines"
  | "duplicate_method"
  | "invalid_amount"
  | "reference_too_long"
  | "insufficient"
  | "change_without_cash";

export interface SplitSummary {
  /** Somme reçue, toutes lignes confondues. */
  paid: number;
  /** Part en espèces (0 sans ligne espèces). */
  cash: number;
  /** Ce qui manque encore pour couvrir le total (0 si couvert). */
  remaining: number;
  /** Monnaie à rendre, en espèces (0 si rien à rendre). */
  change: number;
  issues: SplitIssue[];
  ok: boolean;
}

export function isSplitMethod(value: string): value is SplitMethod {
  return (SPLIT_METHODS as readonly string[]).includes(value);
}

export function isMobileMoney(method: string): boolean {
  return MOBILE_MONEY.has(method);
}

/** Arrondi au centime, sans artefact binaire (0,1 + 0,2). */
export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function isValidAmount(amount: number): boolean {
  return (
    Number.isFinite(amount) &&
    amount > 0 &&
    amount <= MAX_SPLIT_AMOUNT &&
    Math.abs(amount * 100 - Math.round(amount * 100)) < 1e-6
  );
}

export function summarizeSplit(lines: readonly SplitLine[], total: number): SplitSummary {
  const issues: SplitIssue[] = [];
  if (lines.length < MIN_SPLIT_LINES) issues.push("too_few_lines");
  if (lines.length > MAX_SPLIT_LINES) issues.push("too_many_lines");
  if (new Set(lines.map((line) => line.method)).size !== lines.length) issues.push("duplicate_method");
  if (lines.some((line) => !isValidAmount(line.amount))) issues.push("invalid_amount");
  if (lines.some((line) => line.reference.trim().length > MAX_REFERENCE_LENGTH)) issues.push("reference_too_long");

  const paid = roundMoney(lines.reduce((sum, line) => sum + (Number.isFinite(line.amount) ? line.amount : 0), 0));
  const cash = roundMoney(lines.find((line) => line.method === "cash")?.amount ?? 0);
  const remaining = roundMoney(Math.max(0, total - paid));
  const change = roundMoney(Math.max(0, paid - total));
  if (remaining > 0) issues.push("insufficient");
  if (change > cash) issues.push("change_without_cash");

  return { paid, cash, remaining, change, issues, ok: issues.length === 0 && total > 0 };
}

export interface SplitPayload {
  payments: { method: SplitMethod; amount: number; reference?: string }[];
  amountPaid: number;
  change: number;
}

/** Charge utile de la RPC, ou null si le serveur la refuserait. */
export function buildSplitPayload(lines: readonly SplitLine[], total: number): SplitPayload | null {
  const summary = summarizeSplit(lines, total);
  if (!summary.ok) return null;
  return {
    payments: lines.map((line) => {
      const reference = isMobileMoney(line.method) ? line.reference.trim() : "";
      return reference
        ? { method: line.method, amount: roundMoney(line.amount), reference }
        : { method: line.method, amount: roundMoney(line.amount) };
    }),
    amountPaid: summary.paid,
    change: summary.change,
  };
}

/** Premier moyen proposé et pas encore utilisé, ou null s'il n'en reste aucun. */
export function nextAvailableMethod(
  lines: readonly SplitLine[],
  offered: readonly SplitMethod[],
): SplitMethod | null {
  const used = new Set(lines.map((line) => line.method));
  return offered.find((method) => !used.has(method)) ?? null;
}

/** Lignes de départ : espèces + premier autre moyen proposé. */
export function initialSplitLines(offered: readonly SplitMethod[]): SplitLine[] {
  const first: SplitMethod = offered.includes("cash") ? "cash" : offered[0] ?? "cash";
  const second = offered.find((method) => method !== first) ?? null;
  const lines: SplitLine[] = [{ method: first, amount: 0, reference: "" }];
  if (second) lines.push({ method: second, amount: 0, reference: "" });
  return lines;
}

/** Montant qui solde la vente sur une ligne : son montant + ce qui manque. */
export function settleOnLine(lines: readonly SplitLine[], index: number, total: number): SplitLine[] {
  const others = lines.reduce((sum, line, i) => (i === index || !Number.isFinite(line.amount) ? sum : sum + line.amount), 0);
  const amount = roundMoney(Math.max(0, total - others));
  return lines.map((line, i) => (i === index ? { ...line, amount } : line));
}

export const SPLIT_ISSUE_MESSAGES: Record<SplitIssue, string> = {
  too_few_lines: "Ajoutez au moins deux moyens de paiement.",
  too_many_lines: "Quatre moyens de paiement au maximum.",
  duplicate_method: "Chaque moyen ne peut apparaître qu'une fois.",
  invalid_amount: "Chaque montant doit être positif, avec deux décimales au plus.",
  reference_too_long: "Une référence compte 100 caractères au plus.",
  insufficient: "Le montant reçu ne couvre pas le total.",
  change_without_cash: "La monnaie se rend uniquement en espèces : réduisez les autres moyens.",
};
