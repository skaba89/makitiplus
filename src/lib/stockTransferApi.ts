/**
 * Accès aux transferts de stock (R90-11). Les tables stock_transfers /
 * stock_transfer_items et les RPC G10 ne figurent pas encore dans les types
 * générés : cet unique module les appelle via une interface minimale, et
 * relit chaque réponse défensivement (aucune donnée non vérifiée n'atteint
 * l'écran). Lecture : RLS par organisation (sonde CI batch 3). Écriture :
 * uniquement par les RPC transactionnelles du serveur.
 */
import { supabase } from "@/integrations/supabase/client";
import {
  isTransferStatus,
  type TransferDraft,
  type TransferLine,
  type TransferStatus,
  buildCreateTransferArgs,
} from "@/lib/stockTransfer";

export interface RpcError { code?: string; message?: string }
interface Result<T> { data: T | null; error: RpcError | null }

interface UntypedClient {
  rpc(name: string, args?: Record<string, unknown>): PromiseLike<Result<unknown>>;
  from(table: string): {
    select(columns: string): {
      order(column: string, options: { ascending: boolean }): {
        limit(count: number): PromiseLike<Result<unknown[]>>;
      };
    };
  };
}

const db = supabase as unknown as UntypedClient;

export interface StockTransfer {
  id: string;
  number: string;
  status: TransferStatus;
  fromStoreId: string;
  toStoreId: string;
  notes: string | null;
  createdAt: string;
  lines: TransferLine[];
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function nonNegativeInt(value: unknown): number | null {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : null;
}

/** Ligne illisible → transfert écarté (jamais affiché à moitié). */
export function parseTransferRow(value: unknown): StockTransfer | null {
  const row = record(value);
  if (!row) return null;
  const { id, transfer_number, status, from_store_id, to_store_id, created_at } = row;
  if (typeof id !== "string" || typeof transfer_number !== "string" || !isTransferStatus(status)
    || typeof from_store_id !== "string" || typeof to_store_id !== "string" || typeof created_at !== "string") {
    return null;
  }
  const rawLines = Array.isArray(row.stock_transfer_items) ? row.stock_transfer_items : [];
  const lines: TransferLine[] = [];
  for (const raw of rawLines) {
    const line = record(raw);
    const quantity = nonNegativeInt(line?.quantity);
    const received = nonNegativeInt(line?.quantity_received ?? 0);
    if (!line || typeof line.product_id !== "string" || typeof line.product_name !== "string" || quantity === null || received === null) {
      return null;
    }
    lines.push({ productId: line.product_id, productName: line.product_name, quantity, quantityReceived: received });
  }
  return {
    id,
    number: transfer_number,
    status,
    fromStoreId: from_store_id,
    toStoreId: to_store_id,
    notes: typeof row.notes === "string" && row.notes.trim() ? row.notes : null,
    createdAt: created_at,
    lines: lines.sort((a, b) => a.productName.localeCompare(b.productName, "fr")),
  };
}

export async function listStockTransfers(limit = 50): Promise<StockTransfer[]> {
  const { data, error } = await db
    .from("stock_transfers")
    .select("id, transfer_number, status, from_store_id, to_store_id, notes, created_at, stock_transfer_items(product_id, product_name, quantity, quantity_received)")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw Object.assign(new Error(error.message ?? "Transferts indisponibles"), { code: error.code });
  return (data ?? []).map(parseTransferRow).filter((t): t is StockTransfer => t !== null);
}

async function call(name: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await db.rpc(name, args);
  if (error) throw Object.assign(new Error(error.message ?? name), { code: error.code });
  return data;
}

export async function createStockTransfer(draft: TransferDraft): Promise<string> {
  const id = await call("create_stock_transfer", buildCreateTransferArgs(draft));
  if (typeof id !== "string") throw new Error("Réponse de création illisible");
  return id;
}

export const sendStockTransfer = (id: string) => call("send_stock_transfer", { p_transfer_id: id });
export const markStockTransferInTransit = (id: string) => call("mark_stock_transfer_in_transit", { p_transfer_id: id });
export const receiveStockTransfer = (id: string, items: { product_id: string; quantity_received: string }[]) =>
  call("receive_stock_transfer", { p_transfer_id: id, p_received_items: items });
export const cancelStockTransfer = (id: string, reason: string | null) =>
  call("cancel_stock_transfer", { p_transfer_id: id, p_reason: reason });
