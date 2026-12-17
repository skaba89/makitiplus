/**
 * Transferts de stock entre boutiques (G10 / R90-11) — logique client pure.
 *
 * Le serveur fait foi (migration 20261211120000_g10_stock_transfer_gate.sql) :
 * create / send / mark_in_transit / receive / cancel_stock_transfer sont des
 * RPC transactionnelles, verrouillées et auditées. Ce module ne fait que :
 *  - décrire les statuts et les actions permises (mêmes règles que le SQL) ;
 *  - valider la saisie AVANT l'appel, pour des messages clairs ;
 *  - construire les charges utiles attendues par les RPC.
 * Il n'applique jamais un mouvement de stock lui-même.
 */

export type TransferStatus =
  | "draft"
  | "shipped"
  | "in_transit"
  | "partial_receipt"
  | "complete_receipt"
  | "cancelled";

export type TransferAction = "send" | "mark_in_transit" | "receive" | "cancel";

export const TRANSFER_STATUSES: readonly TransferStatus[] = [
  "draft", "shipped", "in_transit", "partial_receipt", "complete_receipt", "cancelled",
];

export function isTransferStatus(value: unknown): value is TransferStatus {
  return typeof value === "string" && (TRANSFER_STATUSES as readonly string[]).includes(value);
}

export const TRANSFER_STATUS_LABEL: Record<TransferStatus, string> = {
  draft: "Brouillon",
  shipped: "Expédié",
  in_transit: "En transit",
  partial_receipt: "Réception partielle",
  complete_receipt: "Reçu",
  cancelled: "Annulé",
};

export const TRANSFER_STATUS_TONE: Record<TransferStatus, "neutral" | "info" | "warning" | "success" | "danger"> = {
  draft: "neutral",
  shipped: "info",
  in_transit: "info",
  partial_receipt: "warning",
  complete_receipt: "success",
  cancelled: "danger",
};

/** Actions permises par statut — miroir exact des gardes SQL. */
export function allowedTransferActions(status: TransferStatus): TransferAction[] {
  switch (status) {
    case "draft":
      return ["send", "cancel"];
    case "shipped":
      return ["mark_in_transit", "receive", "cancel"];
    case "in_transit":
      return ["receive", "cancel"];
    case "partial_receipt":
      return ["receive", "cancel"];
    default:
      return [];
  }
}

/** Le stock source n'est retiré qu'à l'expédition : l'annulation d'un brouillon ne bouge rien. */
export function cancelReturnsStockToSource(status: TransferStatus): boolean {
  return status === "shipped" || status === "in_transit" || status === "partial_receipt";
}

export interface DraftLine {
  productId: string;
  productName: string;
  /** Saisie brute (champ texte) */
  quantity: string;
  /** Stock disponible en boutique source au moment de la saisie, si connu */
  available?: number | null;
}

export interface TransferDraft {
  fromStoreId: string;
  toStoreId: string;
  lines: DraftLine[];
  notes?: string;
}

const POSITIVE_INTEGER = /^[1-9][0-9]{0,8}$/;

/** Entier strictement positif, sans décimale (le SQL refuse 1,9 au lieu de tronquer). */
export function parsePositiveQuantity(raw: string): number | null {
  const text = raw.trim();
  return POSITIVE_INTEGER.test(text) ? Number(text) : null;
}

export type DraftError =
  | { kind: "stores_missing" }
  | { kind: "same_store" }
  | { kind: "no_lines" }
  | { kind: "duplicate_product"; productName: string }
  | { kind: "invalid_quantity"; productName: string }
  | { kind: "exceeds_stock"; productName: string; available: number };

export function validateTransferDraft(draft: TransferDraft): DraftError[] {
  const errors: DraftError[] = [];
  if (!draft.fromStoreId || !draft.toStoreId) errors.push({ kind: "stores_missing" });
  else if (draft.fromStoreId === draft.toStoreId) errors.push({ kind: "same_store" });
  if (draft.lines.length === 0) errors.push({ kind: "no_lines" });
  const seen = new Set<string>();
  for (const line of draft.lines) {
    if (seen.has(line.productId)) errors.push({ kind: "duplicate_product", productName: line.productName });
    seen.add(line.productId);
    const qty = parsePositiveQuantity(line.quantity);
    if (qty === null) errors.push({ kind: "invalid_quantity", productName: line.productName });
    else if (typeof line.available === "number" && qty > line.available) {
      errors.push({ kind: "exceeds_stock", productName: line.productName, available: line.available });
    }
  }
  return errors;
}

export function draftErrorMessage(error: DraftError): string {
  switch (error.kind) {
    case "stores_missing": return "Choisissez la boutique de départ et la boutique d'arrivée.";
    case "same_store": return "Les boutiques de départ et d'arrivée doivent être différentes.";
    case "no_lines": return "Ajoutez au moins un produit.";
    case "duplicate_product": return `${error.productName} figure deux fois.`;
    case "invalid_quantity": return `Quantité invalide pour ${error.productName} (nombre entier supérieur à 0).`;
    case "exceeds_stock": return `${error.productName} : seulement ${error.available} en stock dans la boutique de départ.`;
  }
}

/** Charge utile de create_stock_transfer. À n'appeler qu'après validation sans erreur. */
export function buildCreateTransferArgs(draft: TransferDraft) {
  return {
    p_from_store_id: draft.fromStoreId,
    p_to_store_id: draft.toStoreId,
    p_items: draft.lines.map((line) => ({
      product_id: line.productId,
      quantity: String(parsePositiveQuantity(line.quantity)),
    })),
    p_notes: draft.notes?.trim() ? draft.notes.trim() : null,
  };
}

export interface TransferLine {
  productId: string;
  productName: string;
  quantity: number;
  quantityReceived: number;
}

export type ReceiptError =
  | { kind: "nothing_to_receive" }
  | { kind: "invalid_quantity"; productName: string }
  | { kind: "decrease"; productName: string; alreadyReceived: number }
  | { kind: "exceeds_shipped"; productName: string; shipped: number };

/**
 * Réception cumulative : pour chaque ligne, l'utilisateur saisit le TOTAL reçu
 * à ce jour (pas le delta). Seules les lignes qui progressent sont envoyées :
 * renvoyer le total déjà enregistré serait refusé par le serveur (23505).
 */
export function buildReceiptPayload(
  lines: TransferLine[],
  cumulativeInput: Record<string, string>,
): { items: { product_id: string; quantity_received: string }[]; errors: ReceiptError[] } {
  const items: { product_id: string; quantity_received: string }[] = [];
  const errors: ReceiptError[] = [];
  for (const line of lines) {
    const raw = cumulativeInput[line.productId];
    if (raw === undefined || raw.trim() === "") continue;
    const text = raw.trim();
    if (!/^[0-9]{1,9}$/.test(text)) {
      errors.push({ kind: "invalid_quantity", productName: line.productName });
      continue;
    }
    const total = Number(text);
    if (total < line.quantityReceived) {
      errors.push({ kind: "decrease", productName: line.productName, alreadyReceived: line.quantityReceived });
      continue;
    }
    if (total > line.quantity) {
      errors.push({ kind: "exceeds_shipped", productName: line.productName, shipped: line.quantity });
      continue;
    }
    if (total === line.quantityReceived) continue; // ligne inchangée
    items.push({ product_id: line.productId, quantity_received: String(total) });
  }
  if (items.length === 0 && errors.length === 0) errors.push({ kind: "nothing_to_receive" });
  return { items, errors };
}

export function receiptErrorMessage(error: ReceiptError): string {
  switch (error.kind) {
    case "nothing_to_receive": return "Aucune quantité nouvelle à réceptionner.";
    case "invalid_quantity": return `Quantité invalide pour ${error.productName}.`;
    case "decrease": return `${error.productName} : ${error.alreadyReceived} déjà reçus, le total ne peut pas diminuer.`;
    case "exceeds_shipped": return `${error.productName} : ${error.shipped} expédiés au maximum.`;
  }
}

/** Progression de réception d'un transfert (unités). */
export function transferProgress(lines: TransferLine[]): { shipped: number; received: number; remaining: number } {
  const shipped = lines.reduce((sum, l) => sum + l.quantity, 0);
  const received = lines.reduce((sum, l) => sum + Math.min(l.quantityReceived, l.quantity), 0);
  return { shipped, received, remaining: shipped - received };
}

/** Message lisible pour les erreurs renvoyées par les RPC de transfert. */
export function transferRpcErrorMessage(error: { code?: string; message?: string } | null | undefined): string {
  if (!error) return "Opération impossible.";
  if (error.code === "42501") return "Action non autorisée pour votre rôle ou cette boutique.";
  if (error.code === "23505") return "Cette quantité a déjà été réceptionnée.";
  if (error.code === "22023" || error.code === "22P02") return error.message || "Données invalides.";
  if (error.code === "P0001" || error.code === "23514") return error.message || "Stock insuffisant.";
  return error.message || "Opération impossible.";
}
