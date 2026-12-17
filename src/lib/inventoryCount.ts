/**
 * Inventaires tournants (R90-09) — logique pure partagée par l'écran et les
 * tests. Elle reproduit les règles des RPC de la migration 20261218100000 :
 *   - quantité comptée = entier positif ou nul, sans signe ni décimale ;
 *   - l'écart d'une ligne = compté − attendu, l'attendu étant le stock système
 *     au moment où la ligne a été comptée (le serveur l'enregistre) ;
 *   - à la clôture, l'écart est AJOUTÉ au stock courant : une vente faite
 *     après le comptage d'un rayon n'est jamais écrasée ;
 *   - les produits non comptés sont conservés, ou remis à zéro sur demande.
 * Le serveur reste l'autorité : ces calculs servent à l'aperçu avant clôture.
 */

export const INVENTORY_STATUSES = ["in_progress", "completed", "cancelled"] as const;
export type InventoryStatus = (typeof INVENTORY_STATUSES)[number];
export type InventoryScope = "full" | "partial";
export type UncountedPolicy = "keep" | "zero";

export const INVENTORY_STATUS_LABEL: Record<InventoryStatus, string> = {
  in_progress: "En cours",
  completed: "Clôturé",
  cancelled: "Annulé",
};

export const INVENTORY_STATUS_TONE: Record<InventoryStatus, "info" | "success" | "danger"> = {
  in_progress: "info",
  completed: "success",
  cancelled: "danger",
};

export const INVENTORY_SCOPE_LABEL: Record<InventoryScope, string> = {
  full: "Complet",
  partial: "Partiel",
};

export function isInventoryStatus(value: unknown): value is InventoryStatus {
  return typeof value === "string" && (INVENTORY_STATUSES as readonly string[]).includes(value);
}

export function isInventoryScope(value: unknown): value is InventoryScope {
  return value === "full" || value === "partial";
}

export interface CountLine {
  productId: string;
  productName: string;
  barcode: string | null;
  unitCost: number | null;
  /** Stock à l'ouverture de l'inventaire (information). */
  snapshotQuantity: number;
  /** Stock système au moment du comptage, null si la ligne n'est pas comptée. */
  expectedQuantity: number | null;
  countedQuantity: number | null;
  /** Écart réellement appliqué à la clôture. */
  appliedDelta: number | null;
}

/** Saisie en cours, non encore enregistrée : productId → texte tapé. */
export type CountDrafts = Record<string, string>;

export type ParsedCount = { kind: "empty" } | { kind: "value"; value: number } | { kind: "invalid" };

const COUNT_PATTERN = /^[0-9]{1,9}$/;

export function parseCountInput(raw: string): ParsedCount {
  const t = raw.trim();
  if (t === "") return { kind: "empty" };
  return COUNT_PATTERN.test(t) ? { kind: "value", value: Number(t) } : { kind: "invalid" };
}

/** Quantité comptée effective : brouillon si présent, sinon valeur enregistrée. */
export function effectiveCount(line: CountLine, drafts: CountDrafts): number | null {
  const draft = drafts[line.productId];
  if (draft === undefined) return line.countedQuantity;
  const parsed = parseCountInput(draft);
  return parsed.kind === "value" ? parsed.value : null;
}

/**
 * Écart affiché. Pour une ligne enregistrée, l'attendu est celui du serveur ;
 * pour un brouillon, le stock d'ouverture sert d'estimation (le serveur fixera
 * l'attendu exact à l'enregistrement).
 */
export function lineVariance(line: CountLine, drafts: CountDrafts): number | null {
  const counted = effectiveCount(line, drafts);
  if (counted === null) return null;
  const isDraft = drafts[line.productId] !== undefined;
  const expected = !isDraft && line.expectedQuantity !== null ? line.expectedQuantity : line.snapshotQuantity;
  return counted - expected;
}

/** Lignes modifiées et valides, prêtes pour record_inventory_count. */
export function buildRecordPayload(
  lines: readonly CountLine[],
  drafts: CountDrafts,
): { payload: { product_id: string; counted_quantity: string | null }[]; invalid: string[] } {
  const payload: { product_id: string; counted_quantity: string | null }[] = [];
  const invalid: string[] = [];
  for (const line of lines) {
    const draft = drafts[line.productId];
    if (draft === undefined) continue;
    const parsed = parseCountInput(draft);
    if (parsed.kind === "invalid") {
      invalid.push(line.productName);
    } else if (parsed.kind === "empty") {
      if (line.countedQuantity !== null) payload.push({ product_id: line.productId, counted_quantity: null });
    } else if (parsed.value !== line.countedQuantity) {
      payload.push({ product_id: line.productId, counted_quantity: String(parsed.value) });
    }
  }
  return { payload, invalid };
}

export interface CountSummary {
  total: number;
  counted: number;
  uncounted: number;
  linesWithVariance: number;
  /** Écart total en unités (négatif = manquant). */
  varianceQuantity: number;
  /** Écart valorisé au coût d'achat ; les produits sans coût comptent pour 0. */
  varianceValue: number;
  /** Produits comptés dont le coût d'achat est inconnu. */
  missingCost: number;
}

/** Aperçu de la clôture, sur les valeurs enregistrées et la politique choisie. */
export function summarizeCount(lines: readonly CountLine[], policy: UncountedPolicy): CountSummary {
  const summary: CountSummary = {
    total: lines.length, counted: 0, uncounted: 0, linesWithVariance: 0,
    varianceQuantity: 0, varianceValue: 0, missingCost: 0,
  };
  for (const line of lines) {
    let delta: number;
    if (line.countedQuantity !== null && line.expectedQuantity !== null) {
      summary.counted += 1;
      delta = line.countedQuantity - line.expectedQuantity;
    } else {
      summary.uncounted += 1;
      if (policy !== "zero") continue;
      delta = -Math.max(line.snapshotQuantity, 0);
    }
    if (delta === 0) continue;
    summary.linesWithVariance += 1;
    summary.varianceQuantity += delta;
    if (line.unitCost === null) summary.missingCost += 1;
    else summary.varianceValue += delta * line.unitCost;
  }
  summary.varianceValue = Math.round(summary.varianceValue * 100) / 100;
  return summary;
}

export type LineFilter = "all" | "uncounted" | "variance";

function normalize(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export function filterLines(lines: readonly CountLine[], drafts: CountDrafts, filter: LineFilter, term: string): CountLine[] {
  const q = normalize(term.trim());
  return lines.filter((line) => {
    if (filter === "uncounted" && effectiveCount(line, drafts) !== null) return false;
    if (filter === "variance") {
      const v = lineVariance(line, drafts);
      if (v === null || v === 0) return false;
    }
    if (!q) return true;
    return normalize(line.productName).includes(q) || (line.barcode ?? "").toLowerCase() === q;
  });
}

/**
 * Lecture d'un code-barres (douchette ou saisie + Entrée) : un code exact
 * ajoute 1 au comptage de la ligne. Renvoie les brouillons mis à jour, ou
 * null si aucun produit de l'inventaire ne porte ce code.
 */
export function applyScan(
  lines: readonly CountLine[],
  drafts: CountDrafts,
  code: string,
): { drafts: CountDrafts; productId: string; value: number } | null {
  const c = code.trim();
  if (!c) return null;
  const line = lines.find((l) => l.barcode !== null && l.barcode === c);
  if (!line) return null;
  const current = effectiveCount(line, drafts) ?? 0;
  const value = current + 1;
  return { drafts: { ...drafts, [line.productId]: String(value) }, productId: line.productId, value };
}

export function startArgs(input: {
  storeId: string;
  scope: InventoryScope;
  productIds: readonly string[];
  blind: boolean;
  note: string;
}) {
  return {
    p_store_id: input.storeId,
    p_scope: input.scope,
    p_product_ids: input.scope === "partial" ? Array.from(new Set(input.productIds)) : null,
    p_blind: input.blind,
    p_note: input.note.trim() ? input.note.trim().slice(0, 500) : null,
  };
}

export function inventoryRpcErrorMessage(error: { code?: string; message?: string } | null | undefined): string {
  switch (error?.code) {
    case "42501":
      return "Action réservée aux gérants et administrateurs de cette organisation.";
    case "23505":
      return "Un inventaire est déjà en cours pour cette boutique. Terminez-le ou annulez-le d'abord.";
    case "22P02":
      return "Quantité invalide : saisissez un nombre entier positif ou nul.";
    case "22023":
      return error.message?.trim() || "Opération impossible dans l'état actuel de l'inventaire.";
    default:
      return "Le serveur n'a pas pu traiter la demande. Réessayez.";
  }
}
