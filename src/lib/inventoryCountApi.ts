/**
 * Accès aux inventaires tournants (R90-09). Les tables inventory_counts /
 * inventory_count_lines et leurs RPC (migration 20261218100000) ne figurent
 * pas encore dans les types générés : ce module les appelle via une
 * interface minimale et relit chaque réponse défensivement. Lecture : RLS
 * ENABLE + FORCE, organisation et rôle de gestion (sonde PostgreSQL réelle
 * scripts/test-inventory-counts-real.mjs). Écriture : RPC transactionnelles.
 */
import { supabase } from "@/integrations/supabase/client";
import {
  isInventoryScope,
  isInventoryStatus,
  startArgs,
  type CountLine,
  type InventoryScope,
  type InventoryStatus,
  type UncountedPolicy,
} from "@/lib/inventoryCount";

interface RpcError { code?: string; message?: string }
interface Result<T> { data: T | null; error: RpcError | null }

interface Query<T> extends PromiseLike<Result<T>> {
  eq(column: string, value: string): Query<T>;
  order(column: string, options: { ascending: boolean }): Query<T>;
  limit(count: number): Query<T>;
}

interface UntypedClient {
  rpc(name: string, args?: Record<string, unknown>): PromiseLike<Result<unknown>>;
  from(table: string): { select(columns: string): Query<unknown[]> };
}

const db = supabase as unknown as UntypedClient;

export interface InventoryCount {
  id: string;
  number: string;
  storeId: string;
  scope: InventoryScope;
  blind: boolean;
  status: InventoryStatus;
  note: string | null;
  createdAt: string;
  completedAt: string | null;
  adjustedLines: number | null;
  varianceQuantity: number | null;
  varianceValue: number | null;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function int(value: unknown, { allowNegative = false } = {}): number | null {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof n === "number" && Number.isSafeInteger(n) && (allowNegative || n >= 0) ? n : null;
}

function money(value: unknown): number | null {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function fail(error: RpcError, fallback: string): never {
  throw Object.assign(new Error(error.message ?? fallback), { code: error.code });
}

/** Ligne illisible → inventaire écarté (jamais affiché à moitié). */
export function parseInventoryCountRow(value: unknown): InventoryCount | null {
  const row = record(value);
  if (!row) return null;
  const { id, count_number, store_id, scope, status, created_at } = row;
  if (typeof id !== "string" || typeof count_number !== "string" || typeof store_id !== "string"
    || !isInventoryScope(scope) || !isInventoryStatus(status) || typeof created_at !== "string") {
    return null;
  }
  return {
    id,
    number: count_number,
    storeId: store_id,
    scope,
    blind: row.blind === true,
    status,
    note: text(row.note),
    createdAt: created_at,
    completedAt: text(row.completed_at),
    adjustedLines: int(row.adjusted_lines),
    varianceQuantity: int(row.variance_quantity, { allowNegative: true }),
    varianceValue: money(row.variance_value),
  };
}

export function parseCountLineRow(value: unknown): CountLine | null {
  const row = record(value);
  if (!row) return null;
  const snapshot = int(row.snapshot_quantity, { allowNegative: true });
  if (typeof row.product_id !== "string" || typeof row.product_name !== "string" || snapshot === null) return null;
  const expected = row.expected_quantity === null || row.expected_quantity === undefined ? null : int(row.expected_quantity, { allowNegative: true });
  const counted = row.counted_quantity === null || row.counted_quantity === undefined ? null : int(row.counted_quantity);
  // Le serveur garantit que les deux sont renseignés ensemble.
  if ((expected === null) !== (counted === null)) return null;
  return {
    productId: row.product_id,
    productName: row.product_name,
    barcode: text(row.barcode),
    unitCost: money(row.unit_cost),
    snapshotQuantity: snapshot,
    expectedQuantity: expected,
    countedQuantity: counted,
    appliedDelta: row.applied_delta === null || row.applied_delta === undefined ? null : int(row.applied_delta, { allowNegative: true }),
  };
}

const COUNT_COLUMNS = "id, count_number, store_id, scope, blind, status, note, created_at, completed_at, adjusted_lines, variance_quantity, variance_value";

export async function listInventoryCounts(limit = 50): Promise<InventoryCount[]> {
  const { data, error } = await db.from("inventory_counts").select(COUNT_COLUMNS)
    .order("created_at", { ascending: false }).limit(limit);
  if (error) fail(error, "Inventaires indisponibles");
  return (data ?? []).map(parseInventoryCountRow).filter((c): c is InventoryCount => c !== null);
}

export async function listCountLines(countId: string): Promise<CountLine[]> {
  const { data, error } = await db.from("inventory_count_lines")
    .select("product_id, product_name, barcode, unit_cost, snapshot_quantity, expected_quantity, counted_quantity, applied_delta")
    .eq("count_id", countId)
    .order("product_name", { ascending: true })
    .limit(5000);
  if (error) fail(error, "Lignes d'inventaire indisponibles");
  const rows = data ?? [];
  const lines = rows.map(parseCountLineRow).filter((l): l is CountLine => l !== null);
  // Une ligne illisible fausserait l'aperçu de clôture : refuser plutôt que masquer.
  if (lines.length !== rows.length) throw new Error("Lignes d'inventaire illisibles");
  return lines;
}

async function call(name: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await db.rpc(name, args);
  if (error) fail(error, name);
  return data;
}

export async function startInventoryCount(input: Parameters<typeof startArgs>[0]): Promise<string> {
  const id = await call("start_inventory_count", startArgs(input));
  if (typeof id !== "string") throw new Error("Réponse d'ouverture illisible");
  return id;
}

export const recordInventoryCount = (countId: string, lines: { product_id: string; counted_quantity: string | null }[]) =>
  call("record_inventory_count", { p_count_id: countId, p_lines: lines });

export interface CompletionResult { adjustedLines: number; varianceQuantity: number; varianceValue: number }

export async function completeInventoryCount(countId: string, policy: UncountedPolicy): Promise<CompletionResult> {
  const data = record(await call("complete_inventory_count", { p_count_id: countId, p_uncounted: policy }));
  return {
    adjustedLines: int(data?.adjusted_lines) ?? 0,
    varianceQuantity: int(data?.variance_quantity, { allowNegative: true }) ?? 0,
    varianceValue: money(data?.variance_value) ?? 0,
  };
}

export const cancelInventoryCount = (countId: string, reason: string | null) =>
  call("cancel_inventory_count", { p_count_id: countId, p_reason: reason });
