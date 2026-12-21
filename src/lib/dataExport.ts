/**
 * MKP-019 — Réversibilité : export complet des données d'une organisation.
 *
 * L'administrateur télécharge une archive ZIP : un fichier CSV par table, limité à
 * son organisation, plus un LISEZMOI. Rien n'est calculé ni transformé : chaque
 * ligne est la ligne enregistrée, pour pouvoir quitter MakitiPlus avec ses données
 * (la fermeture de Kippa en 2024 a privé des commerçants des leurs).
 *
 * Garanties :
 * - double cloisonnement : chaque requête filtre `organization_id` explicitement,
 *   en plus des politiques RLS de la base ;
 * - pagination par curseur sur `id` (jamais par décalage) : 100 000 ventes se
 *   lisent par pages de 1 000 sans ralentir ni sauter de lignes ;
 * - l'export est journalisé dans `user_audit_log` AVANT toute lecture ; si le
 *   journal refuse l'écriture, rien n'est exporté. La fin est journalisée avec le
 *   nombre de lignes par fichier.
 */
import { strToU8, zipSync } from "fflate";

export const PAGE_SIZE = 1000;

export interface ExportTable {
  /** Nom du fichier dans l'archive, sans extension. */
  file: string;
  table: string;
  label: string;
  /** Colonnes placées en tête, dans cet ordre ; les autres suivent, triées. */
  columns: string[];
}

export const EXPORT_TABLES: ExportTable[] = [
  {
    file: "produits", table: "products", label: "Produits",
    columns: ["id", "name", "barcode", "category_id", "supplier_id", "store_id", "price", "cost_price",
      "stock_quantity", "min_stock_alert", "unit", "tax_rate", "expiry_date", "is_active", "description",
      "created_at", "updated_at"],
  },
  {
    file: "clients", table: "customers", label: "Clients",
    columns: ["id", "name", "phone", "email", "address", "store_id", "credit_ceiling", "credit_term_days",
      "total_credit", "total_purchases", "notes", "created_at", "updated_at"],
  },
  {
    file: "dettes", table: "customer_credits", label: "Dettes et remboursements clients",
    columns: ["id", "customer_id", "sale_id", "type", "amount", "open_amount", "due_date", "description",
      "created_at"],
  },
  {
    file: "ventes", table: "sales", label: "Ventes",
    columns: ["id", "sale_number", "store_id", "customer_id", "customer_name", "customer_phone", "subtotal",
      "discount_amount", "tax_amount", "total_amount", "amount_paid", "change_amount", "payment_method",
      "payment_reference", "seller_name", "notes", "created_at"],
  },
  {
    file: "lignes_ventes", table: "sale_items", label: "Lignes de ventes",
    columns: ["id", "sale_id", "product_id", "product_name", "quantity", "unit_price", "cost_price",
      "total_price", "store_id", "created_at"],
  },
  {
    file: "paiements_ventes", table: "sale_payments", label: "Paiements des ventes",
    columns: ["id", "sale_id", "position", "method", "amount", "reference", "store_id", "created_at"],
  },
  {
    file: "depenses", table: "expenses", label: "Dépenses",
    columns: ["id", "expense_date", "category", "amount", "payment_method", "description", "store_id",
      "created_at"],
  },
  {
    file: "fournisseurs", table: "suppliers", label: "Fournisseurs",
    columns: ["id", "name", "phone", "email", "address", "city", "country", "store_id", "is_active", "notes",
      "created_at", "updated_at"],
  },
  {
    file: "categories", table: "categories", label: "Catégories de produits",
    columns: ["id", "name", "description", "color", "icon", "sort_order", "is_default", "store_id", "created_at"],
  },
  {
    file: "magasins", table: "stores", label: "Magasins",
    columns: ["id", "name", "slug", "is_headquarters", "is_active", "address", "city", "country", "phone",
      "currency", "category", "created_at", "updated_at"],
  },
];

type Row = Record<string, unknown>;
interface QueryResult {
  data: Row[] | null;
  error: { message: string } | null;
}
/** Sous-ensemble du constructeur de requêtes Supabase utilisé ici (remplaçable en test). */
export interface ExportQuery {
  eq(column: string, value: unknown): ExportQuery;
  gt(column: string, value: unknown): ExportQuery;
  order(column: string, options: { ascending: boolean }): ExportQuery;
  limit(count: number): PromiseLike<QueryResult>;
}
export interface ExportClient {
  from(table: string): { select(columns: string): ExportQuery };
  insertAudit(entry: { action: string; details: Record<string, unknown> }): PromiseLike<{
    error: { message: string } | null;
  }>;
}

export interface ExportProgress {
  table: string;
  label: string;
  rows: number;
  done: number;
  total: number;
}

export class DataExportError extends Error {}

/** Lit toutes les lignes de l'organisation, page par page (curseur sur `id`). */
export async function fetchOrganizationRows(
  client: ExportClient,
  table: string,
  organizationId: string,
  onPage?: (rows: number) => void,
): Promise<Row[]> {
  const rows: Row[] = [];
  let cursor: string | null = null;
  for (;;) {
    let query = client.from(table).select("*").eq("organization_id", organizationId);
    if (cursor !== null) query = query.gt("id", cursor);
    const { data, error } = await query.order("id", { ascending: true }).limit(PAGE_SIZE);
    if (error) throw new DataExportError(`Lecture de « ${table} » impossible : ${error.message}`);
    const page = data ?? [];
    for (const row of page) {
      // Défense en profondeur : une ligne d'une autre organisation arrête tout.
      if (row.organization_id !== organizationId) {
        throw new DataExportError(`Ligne hors organisation reçue pour « ${table} » : export annulé.`);
      }
      rows.push(row);
    }
    onPage?.(rows.length);
    if (page.length < PAGE_SIZE) return rows;
    const last = page[page.length - 1].id;
    if (typeof last !== "string" || last === cursor) {
      throw new DataExportError(`Pagination de « ${table} » impossible (identifiant manquant).`);
    }
    cursor = last;
  }
}

const FORMULA_START = /^[=+\-@\t\r]/;
const NUMBER = /^-?\d+(\.\d+)?$/;

/** Une cellule CSV : guillemets si nécessaire ; une formule de tableur est neutralisée
 * par une apostrophe (sauf les nombres négatifs, laissés intacts). */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let text = typeof value === "object" ? JSON.stringify(value) : String(value);
  if (FORMULA_START.test(text) && !NUMBER.test(text)) text = `'${text}`;
  return /[",\n\r;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function orderedColumns(preferred: string[], rows: Row[]): string[] {
  const seen = new Set<string>();
  for (const row of rows) for (const key of Object.keys(row)) seen.add(key);
  const known = preferred.filter((c) => rows.length === 0 || seen.has(c));
  const extra = [...seen].filter((c) => !preferred.includes(c) && c !== "organization_id").sort();
  return [...known, ...extra];
}

export function toCsv(columns: string[], rows: Row[]): string {
  const lines = [columns.join(",")];
  for (const row of rows) lines.push(columns.map((c) => csvCell(row[c])).join(","));
  // BOM : Excel lit l'UTF-8 (accents) sans réglage.
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

function readme(orgName: string, exportedAt: string, counts: Record<string, number>): string {
  const lines = [
    "MakitiPlus — export complet des données",
    "",
    `Organisation : ${orgName}`,
    `Date de l'export (UTC) : ${exportedAt}`,
    "",
    "Un fichier CSV par table (UTF-8, séparateur virgule, une ligne d'en-tête).",
    "Les montants sont dans la devise de vos magasins, tels qu'enregistrés.",
    "Les colonnes *_id relient les fichiers entre eux (ex. lignes_ventes.sale_id = ventes.id).",
    "Une cellule commençant par une apostrophe était une formule de tableur neutralisée.",
    "",
    "Fichiers :",
    ...EXPORT_TABLES.map((t) => `- ${t.file}.csv : ${t.label} (${counts[t.file] ?? 0} lignes)`),
    "",
  ];
  return lines.join("\r\n");
}

export interface ExportResult {
  archive: Uint8Array;
  fileName: string;
  counts: Record<string, number>;
  /** Faux si la fin de l'export n'a pas pu être journalisée (le début l'a été). */
  completionLogged: boolean;
}

export async function exportOrganizationData(
  client: ExportClient,
  organization: { id: string; name: string },
  onProgress?: (progress: ExportProgress) => void,
  now: Date = new Date(),
): Promise<ExportResult> {
  const exportedAt = now.toISOString();
  const started = await client.insertAudit({
    action: "data_export_started",
    details: { org_id: organization.id, tables: EXPORT_TABLES.map((t) => t.file) },
  });
  if (started.error) {
    throw new DataExportError(`Export refusé : journalisation impossible (${started.error.message}).`);
  }
  const files: Record<string, Uint8Array> = {};
  const counts: Record<string, number> = {};
  for (const [index, spec] of EXPORT_TABLES.entries()) {
    const rows = await fetchOrganizationRows(client, spec.table, organization.id, (n) =>
      onProgress?.({ table: spec.file, label: spec.label, rows: n, done: index, total: EXPORT_TABLES.length }),
    );
    counts[spec.file] = rows.length;
    files[`${spec.file}.csv`] = strToU8(toCsv(orderedColumns(spec.columns, rows), rows));
  }
  files["LISEZMOI.txt"] = strToU8(readme(organization.name, exportedAt, counts));
  const archive = zipSync(files, { level: 6, mtime: now });
  // La fin est journalisée au mieux : l'archive est prête et le début est déjà tracé ;
  // un échec est signalé à l'appelant, qui le remonte (jamais ignoré en silence).
  const completed = await client.insertAudit({
    action: "data_export_completed",
    details: { org_id: organization.id, counts, bytes: archive.length },
  });
  const day = exportedAt.slice(0, 10);
  return {
    archive,
    fileName: `makitiplus-export-${day}.zip`,
    counts,
    completionLogged: completed.error === null,
  };
}
