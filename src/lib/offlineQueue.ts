/**
 * Offline Mutation Queue for MakitiPlus
 *
 * When the app is offline, mutations (INSERT/UPDATE/DELETE/RPC) are stored in IndexedDB.
 * When connectivity is restored, the queue is flushed in order.
 *
 * Each queued operation stores:
 * - The Supabase table/RPC, operation type, and data
 * - A unique ID for deduplication
 * - Timestamp and retry count
 *
 * IMPORTANT: This module uses the shared getDB() from indexedDBStorage.ts
 * to avoid the dual-singleton race condition that existed before.
 */

import { STORES, getDB, type StoreName } from "./indexedDBStorage";
import type { DynamicSupabaseQuery } from "./supabaseDynamicQuery";
import { isAmbiguousNetworkFailure } from "./networkError";
import { logger } from "@/lib/logger";

// Re-export STORES for backward compatibility with consumers
export const OFFLINE_STORES = STORES;
export type OfflineStoreName = StoreName;

/**
 * H4 fix: Maximum age for a queued mutation before it's considered stale.
 * Mutations older than this are marked as failed during flush to prevent
 * replaying outdated operations (e.g., inserting a product that was deleted
 * 3 days ago). Set to 7 days.
 */
const MUTATION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface QueuedMutation {
  id: string;
  table: string;
  operation: "INSERT" | "UPDATE" | "DELETE" | "RPC";
  data: Record<string, unknown>;
  filter?: Record<string, unknown>; // For UPDATE/DELETE: which row(s) to target
  rpcName?: string; // For RPC: the Supabase RPC function name
  organizationId?: string; // Organization scope — used for security validation on flush
  userId?: string; // User who created the mutation — validated on flush
  createdAt: string;
  retryCount: number;
  status: "pending" | "syncing" | "failed";
  error?: string;
  /** MKP-002: persisted reason for manual stock-conflict review. */
  /** MKP-A: "ambiguous_network" — an INSERT whose outcome is unknown (the
   *  request may have committed server-side before the response was lost).
   *  Replaying it blindly could duplicate the row, so it waits for a manual
   *  re-arm instead of an automatic retry. */
  reviewReason?: "stock_insufficient" | "ambiguous_network";
  reviewAt?: string;
  /** Historical attempts remain visible after a manager-authorized retry. */
  totalRetryCount?: number;
  /** Set when the mutation enters "syncing" — used to recover entries left
   *  in "syncing" by a tab/app that was killed mid-request. */
  syncStartedAt?: string;
}

// H3: Allowlist of permitted tables for offline mutations — prevents arbitrary table writes
const ALLOWED_TABLES = new Set([
  "sales",
  "sale_items",
  "products",
  "expenses",
  "customer_credits",
  "customers",
  "stock_movements",
  "categories",
]);

// Allowlist of permitted RPC names for offline RPC queue
const ALLOWED_RPCS = new Set([
  "create_sale_with_limit",
  // MKP-011 : vente avec points de fidélité, rejouée seulement après une
  // coupure réseau ambiguë pendant l'envoi en ligne (idempotente).
  "create_sale_redeeming_loyalty",
  "create_credit_sale_atomic",
  "increment_customer_credit",
  "increment_customer_credit_by_phone",
]);

/**
 * RPCs that carry money or a completed customer transaction. A sale made
 * offline has physically happened (goods left, cash taken): its queued
 * mutation must NEVER be silently dropped. These entries are:
 *   - never deleted by cleanupExpiredMutations()
 *   - never expired by the 7-day staleness rule
 *   - always re-armable by retryFailedMutations()
 * Replaying them is safe because the server RPCs are idempotent on
 * (organization_id, sale_number) — see 20260723130000_fix_sale_idempotency.sql
 * and 20261102100000_credit_by_phone_idempotent.sql.
 */
export const CRITICAL_RPC_NAMES: ReadonlySet<string> = new Set([
  "create_sale_with_limit",
  "create_sale_redeeming_loyalty",
  "create_credit_sale_atomic",
  "increment_customer_credit_by_phone",
]);

export function isCriticalMutation(m: Pick<QueuedMutation, "operation" | "rpcName">): boolean {
  return m.operation === "RPC" && !!m.rpcName && CRITICAL_RPC_NAMES.has(m.rpcName);
}

/** Stock errors are business conflicts, not transient connectivity failures.
 * A legacy failed entry may predate the persisted reviewReason marker.
 */
export function isStockConflict(m: Pick<QueuedMutation, "operation" | "rpcName" | "status" | "error" | "reviewReason">): boolean {
  return m.status === "failed" &&
    m.operation === "RPC" &&
    (m.rpcName === "create_sale_with_limit" || m.rpcName === "create_credit_sale_atomic" || m.rpcName === "create_sale_redeeming_loyalty") &&
    (m.reviewReason === "stock_insufficient" ||
      /stock insuffisant|insufficient stock|stock insufficient|quantit[ée] insuffisante/i.test(m.error ?? ""));
}

/** A "syncing" entry older than this is assumed orphaned (app killed mid-sync). */
export const SYNCING_STALE_MS = 2 * 60 * 1000;

/** MKP-A: an INSERT whose failure was ambiguous (network-level). The server may
 * have already committed the row before the response was lost, so an automatic
 * retry could duplicate it. Unlike UPDATE/DELETE (idempotent by filter) and
 * unlike sales RPCs (idempotent by sale_number), a plain INSERT has no server
 * deduplication key yet — human review first, explicit re-arm then.
 *
 * The classification is made ONCE, live, by flushMutationQueue (which sees the
 * real thrown error) and persisted via reviewReason. Deliberately NO regex
 * fallback on the stored message for legacy entries: generic strings like
 * "Network error" or "Timeout" would freeze benign legacy entries forever
 * (never auto-retried, never cleaned). Legacy data keeps its previous
 * behavior; only failures observed from now on can be parked as ambiguous.
 */
export function isAmbiguousInsertConflict(m: Pick<QueuedMutation, "operation" | "status" | "error" | "reviewReason">): boolean {
  return m.status === "failed" &&
    m.operation === "INSERT" &&
    m.reviewReason === "ambiguous_network";
}

const MAX_AUTO_RETRIES = 5;

/** Code SQL des écritures refusées à un client suspendu (20270101070000_saas_billing_suspension.sql). */
export const SUSPENDED_CODE = "MKSUS";

// ---------------------------------------------------------------------------
// Mutation Queue (generic table-level operations)
// ---------------------------------------------------------------------------

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Enqueue a mutation for later sync.
 * Returns the queued mutation with its ID.
 */
export async function enqueueMutation(mutation: Omit<QueuedMutation, "id" | "createdAt" | "retryCount" | "status">): Promise<QueuedMutation> {
  // Validate table against allowlist (H3: prevent arbitrary table writes)
  if (mutation.operation === "RPC") {
    if (!mutation.rpcName || !ALLOWED_RPCS.has(mutation.rpcName)) {
      throw new Error(`Offline queue: RPC "${mutation.rpcName}" is not in the allowed list`);
    }
  } else {
    if (!ALLOWED_TABLES.has(mutation.table)) {
      throw new Error(`Offline queue: table "${mutation.table}" is not in the allowed list`);
    }
  }

  const db = await getDB();
  const entry: QueuedMutation = {
    ...mutation,
    id: generateId(),
    createdAt: new Date().toISOString(),
    retryCount: 0,
    status: "pending",
  };

  return new Promise((resolve, reject) => {
    const storeName = mutation.operation === "RPC" ? STORES.RPC_QUEUE : STORES.MUTATION_QUEUE;
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    // A successful put is not a committed transaction. Never acknowledge a
    // queued sale (and clear the cart) until IndexedDB confirms the commit.
    tx.oncomplete = () => resolve(entry);
    tx.onabort = () => reject(tx.error ?? new Error("Offline queue transaction aborted"));
    tx.onerror = () => reject(tx.error ?? new Error("Offline queue transaction failed"));
    store.put(entry);
  });
}

/**
 * Get all pending mutations, ordered by creation time.
 * Includes both regular mutations and RPC mutations.
 */
export async function getPendingMutations(): Promise<QueuedMutation[]> {
  const db = await getDB();

  const getFromStore = (storeName: StoreName): Promise<QueuedMutation[]> =>
    new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const store = tx.objectStore(storeName);
      const index = store.index("createdAt");
      const request = index.getAll();
      request.onsuccess = () => {
        const all = request.result as QueuedMutation[];
        const now = Date.now();
        resolve(
          all.filter((m) => {
            if (m.status === "pending" || m.status === "failed") return true;
            // Recover entries orphaned in "syncing" (tab closed / app killed
            // while the request was in flight). Server-side idempotency makes
            // the replay safe for sales.
            if (m.status === "syncing") {
              const startedAt = new Date(m.syncStartedAt ?? m.createdAt).getTime();
              return now - startedAt > SYNCING_STALE_MS;
            }
            return false;
          })
        );
      };
      request.onerror = () => reject(request.error);
    });

  const [regular, rpc] = await Promise.all([
    getFromStore(STORES.MUTATION_QUEUE),
    getFromStore(STORES.RPC_QUEUE),
  ]);

  // Merge and sort by createdAt
  return [...regular, ...rpc].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
}

/**
 * Get the count of pending mutations (both regular + RPC).
 */
export async function getPendingCount(): Promise<{ count: number }> {
  const db = await getDB();

  const countStore = (storeName: StoreName): Promise<number> =>
    new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const store = tx.objectStore(storeName);
      const index = store.index("status");
      const request = index.count("pending");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

  const [regular, rpc] = await Promise.all([
    countStore(STORES.MUTATION_QUEUE),
    countStore(STORES.RPC_QUEUE),
  ]);

  return { count: regular + rpc };
}

/**
 * Update a mutation's status in the queue.
 * reviewReasonOverride: persisted explicit reason (e.g. "ambiguous_network")
 * set by the flush path — takes precedence over the automatic stock-conflict mark.
 */
async function updateMutationStatus(
  id: string,
  status: QueuedMutation["status"],
  error?: string,
  isRPC: boolean = false,
  reviewReasonOverride?: QueuedMutation["reviewReason"]
): Promise<void> {
  const db = await getDB();
  const storeName = isRPC ? STORES.RPC_QUEUE : STORES.MUTATION_QUEUE;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    const getReq = store.get(id);
    getReq.onsuccess = () => {
      const entry = getReq.result as QueuedMutation | undefined;
      if (!entry) { resolve(); return; }
      entry.status = status;
      // Count only real failures. Previously "syncing" also incremented the
      // counter, so each failed attempt consumed 2 retries and a sale was
      // abandoned after ~3 attempts.
      if (status === "failed") {
        entry.retryCount += 1;
        entry.totalRetryCount = (entry.totalRetryCount ?? entry.retryCount - 1) + 1;
      }
      if (status === "syncing") entry.syncStartedAt = new Date().toISOString();
      if (error) entry.error = error;
      if (status === "failed" && isStockConflict(entry)) {
        entry.reviewReason = "stock_insufficient";
        entry.reviewAt ??= new Date().toISOString();
      }
      if (status === "failed" && reviewReasonOverride) {
        entry.reviewReason = reviewReasonOverride;
        entry.reviewAt ??= new Date().toISOString();
      }
      store.put(entry);
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Remove a mutation from the queue after successful sync.
 */
async function removeMutation(id: string, isRPC: boolean = false): Promise<void> {
  const db = await getDB();
  const storeName = isRPC ? STORES.RPC_QUEUE : STORES.MUTATION_QUEUE;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    store.delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Flush the regular mutation queue: attempt to sync all pending mutations to Supabase.
 * Returns stats about how many succeeded/failed.
 */
async function flushMutationQueue(
  pending: QueuedMutation[],
  user: { id: string },
  currentUserOrgId: string | null | undefined
): Promise<{ synced: number; failed: number }> {
  const { supabase } = await import("@/integrations/supabase/client");

  let synced = 0;
  let failed = 0;

  for (const mutation of pending) {
    if (mutation.operation === "RPC") continue; // RPC mutations handled separately

    if (mutation.retryCount >= 5) {
      await updateMutationStatus(mutation.id, "failed", "Max retries exceeded", false);
      failed++;
      continue;
    }

    // H4 fix: Skip mutations that are too old (stale)
    const mutationAge = Date.now() - new Date(mutation.createdAt).getTime();
    if (mutationAge > MUTATION_MAX_AGE_MS) {
      await updateMutationStatus(mutation.id, "failed", `Mutation expirée (${Math.floor(mutationAge / (24 * 60 * 60 * 1000))}j) — trop ancienne pour être rejouée`, false);
      failed++;
      continue;
    }

    // Security: Validate that the mutation belongs to the current user's organization
    if (mutation.organizationId && currentUserOrgId && mutation.organizationId !== currentUserOrgId) {
      await updateMutationStatus(mutation.id, "failed", "Organization mismatch — mutation rejected for security", false);
      failed++;
      continue;
    }

    // Security: Validate that the mutation was created by the current user
    if (mutation.userId && mutation.userId !== user.id) {
      await updateMutationStatus(mutation.id, "failed", "User mismatch — mutation rejected for security", false);
      failed++;
      continue;
    }

    // Security: Ensure mutation data includes the correct organization_id
    const dataWithOrg = currentUserOrgId ? {
      ...mutation.data,
      organization_id: mutation.data.organization_id || currentUserOrgId,
    } : mutation.data;

    await updateMutationStatus(mutation.id, "syncing", undefined, false);

    try {
      let result;

      switch (mutation.operation) {
        case "INSERT":
          result = await (supabase.from(mutation.table as never) as unknown as DynamicSupabaseQuery).insert(dataWithOrg as never);
          break;
        case "UPDATE": {
          let query: DynamicSupabaseQuery = (supabase.from(mutation.table as never) as unknown as DynamicSupabaseQuery).update(dataWithOrg as never);
          if (mutation.filter) {
            for (const [key, value] of Object.entries(mutation.filter)) {
              query = query.eq(key, value as string | number | boolean);
            }
          }
          result = await query;
          break;
        }
        case "DELETE": {
          let query: DynamicSupabaseQuery = (supabase.from(mutation.table as never) as unknown as DynamicSupabaseQuery).delete();
          if (mutation.filter) {
            for (const [key, value] of Object.entries(mutation.filter)) {
              query = query.eq(key, value as string | number | boolean);
            }
          }
          result = await query;
          break;
        }
        default:
          continue;
      }

      if (result?.error) {
        const errMessage = result.error instanceof Error ? result.error.message : String(result.error);
        await updateMutationStatus(mutation.id, "failed", errMessage, false);
        failed++;
      } else {
        await removeMutation(mutation.id, false);
        synced++;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // MKP-A: an INSERT thrown on a network-level failure is ambiguous — the
      // row may already exist server-side. Park it for manual review instead
      // of burning retries that could duplicate the row.
      if (mutation.operation === "INSERT" && isAmbiguousNetworkFailure(err)) {
        await updateMutationStatus(mutation.id, "failed", message, false, "ambiguous_network");
      } else {
        await updateMutationStatus(mutation.id, "failed", message, false);
      }
      failed++;
    }
  }

  return { synced, failed };
}

/**
 * Flush the RPC mutation queue: replay RPC calls (e.g., create_sale_with_limit).
 * RPC mutations are replayed in order — they represent atomic operations
 * that cannot be decomposed into individual table mutations.
 */
async function flushRPCQueue(
  pending: QueuedMutation[],
  user: { id: string },
  currentUserOrgId: string | null | undefined
): Promise<{ synced: number; failed: number }> {
  const { supabase } = await import("@/integrations/supabase/client");

  let synced = 0;
  let failed = 0;

  const rpcMutations = pending.filter((m) => m.operation === "RPC");

  for (const mutation of rpcMutations) {
    // A physically completed offline sale may conflict with newer server
    // stock. Do not burn retries every minute: human reconciliation first.
    if (isStockConflict(mutation)) {
      failed++;
      continue;
    }
    const critical = isCriticalMutation(mutation);
    if (mutation.retryCount >= MAX_AUTO_RETRIES) {
      if (critical) {
        // Keep it as-is (status "failed", counter untouched): it stays
        // visible in the failed count and is re-armed by retryFailedMutations().
        failed++;
        continue;
      }
      await updateMutationStatus(mutation.id, "failed", "Max retries exceeded", true);
      failed++;
      continue;
    }

    // H4 fix: Skip RPC mutations that are too old (stale) — except sales and
    // credits, which record something that already happened in the shop.
    const mutationAge = Date.now() - new Date(mutation.createdAt).getTime();
    if (!critical && mutationAge > MUTATION_MAX_AGE_MS) {
      await updateMutationStatus(mutation.id, "failed", `RPC expirée (${Math.floor(mutationAge / (24 * 60 * 60 * 1000))}j) — trop ancienne pour être rejouée`, true);
      failed++;
      continue;
    }

    // Security: Validate org and user
    if (mutation.organizationId && currentUserOrgId && mutation.organizationId !== currentUserOrgId) {
      await updateMutationStatus(mutation.id, "failed", "Organization mismatch — RPC rejected for security", true);
      failed++;
      continue;
    }

    if (mutation.userId && mutation.userId !== user.id) {
      await updateMutationStatus(mutation.id, "failed", "User mismatch — RPC rejected for security", true);
      failed++;
      continue;
    }

    if (!mutation.rpcName) {
      await updateMutationStatus(mutation.id, "failed", "Missing rpcName", true);
      failed++;
      continue;
    }

    await updateMutationStatus(mutation.id, "syncing", undefined, true);

    try {
      let { data: rpcData, error: rpcError } = await supabase.rpc(mutation.rpcName as never, mutation.data as never);
      // Client suspendu : une vente faite avant la suspension reste enregistrable.
      // Faite après, elle est refusée, reste dans la file et passera une fois la facture réglée.
      if (critical && rpcError?.code === SUSPENDED_CODE) {
        ({ data: rpcData, error: rpcError } = await supabase.rpc("record_sale_before_suspension" as never, {
          p_rpc: mutation.rpcName,
          p_args: mutation.data,
          p_queued_at: mutation.createdAt,
        } as never));
      }

      if (rpcError) {
        await updateMutationStatus(mutation.id, "failed", rpcError.message, true);
        failed++;
      } else {
        await removeMutation(mutation.id, true);
        synced++;
        // MKP-011 : points de fidélité de la vente hors-ligne, crédités une
        // seule fois (idempotent par numéro de vente côté serveur).
        try {
          const { creditLoyaltyAfterSync } = await import("@/lib/posLoyaltyCredit");
          await creditLoyaltyAfterSync(mutation.rpcName, mutation.data, rpcData, (e) =>
            logger.warn("[OfflineQueue] Loyalty credit after sync failed", e)
          );
        } catch (e) {
          logger.warn("[OfflineQueue] Loyalty credit after sync failed", e);
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await updateMutationStatus(mutation.id, "failed", message, true);
      failed++;
    }
  }

  return { synced, failed };
}

/**
 * MKP-A: result of a flush attempt. blockedNoSession=true means the queue was
 * NOT replayed because no authenticated session was available (persistSession:
 * false) — the entries are intact but the user must sign in again. Callers
 * (OfflineContext) surface this instead of silently reporting zero activity.
 */
export interface FlushResult {
  synced: number;
  failed: number;
  /** True when the flush was skipped entirely for lack of an authenticated session. */
  blockedNoSession?: boolean;
  /** Number of queued entries waiting when the flush was blocked (0 when unknown). */
  pendingCount?: number;
}

/**
 * Flush all queues: regular mutations + RPC mutations.
 * Returns stats about how many succeeded/failed.
 */
export async function flushQueue(): Promise<FlushResult> {
  const { supabase } = await import("@/integrations/supabase/client");
  const pending = await getPendingMutations();

  // Security: Get current user's organization_id to validate mutations
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    const { count: pendingCount } = await getPendingCount();
    if (pendingCount > 0) {
      logger.warn(`[flushQueue] No authenticated session — ${pendingCount} queued operation(s) held until sign-in`);
      // MKP-A: surface the block instead of silently doing nothing. With
      // persistSession:false, a queue captured offline shortly before the
      // session expiry would otherwise stall invisibly until a manual flush
      // after re-login.
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("mkp:offline-flush-blocked", {
          detail: { pendingCount },
        }));
      }
    }
    return { synced: 0, failed: 0, blockedNoSession: true, pendingCount };
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("organization_id")
    .eq("user_id", user.id)
    .single();

  const currentUserOrgId = profile?.organization_id;

  // Flush regular mutations first (they're typically simpler and non-atomic)
  const regularResult = await flushMutationQueue(pending, user, currentUserOrgId);

  // Then flush RPC mutations (atomic operations like sales)
  const rpcResult = await flushRPCQueue(pending, user, currentUserOrgId);

  return {
    synced: regularResult.synced + rpcResult.synced,
    failed: regularResult.failed + rpcResult.failed,
  };
}

// ---------------------------------------------------------------------------
// Data Cache (offline-first reads)
// ---------------------------------------------------------------------------

/**
 * Cache data to IndexedDB for offline access.
 *
 * FIX (C2): Uses upsert (put) instead of clear+put to avoid data loss
 * if the app crashes between clear and put. Each entry is upserted
 * individually, so a crash mid-write only loses the entries not yet written —
 * previously cached entries remain intact.
 *
 * For full replacement (e.g. refreshing the entire product catalog),
 * use `replaceAllCache()` instead.
 */
export async function cacheData<T extends { id: string }>(
  storeName: OfflineStoreName,
  data: T[]
): Promise<void> {
  const db = await getDB();
  const timestamp = new Date().toISOString();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    for (const entry of data) {
      store.put({ ...entry, _cachedAt: timestamp });
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Replace ALL data in a cache store atomically.
 *
 * This is the safe version of the old clear+put pattern:
 * 1. Write all new entries first (upsert)
 * 2. Delete any entries whose IDs are NOT in the new dataset
 * This ensures the store is never empty mid-transaction.
 */
export async function replaceAllCache<T extends { id: string }>(
  storeName: OfflineStoreName,
  data: T[]
): Promise<void> {
  const db = await getDB();
  const timestamp = new Date().toISOString();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);

    // Collect IDs of incoming data for stale cleanup
    const incomingIds = new Set(data.map((d) => d.id));

    // Upsert all new entries first
    for (const entry of data) {
      store.put({ ...entry, _cachedAt: timestamp });
    }

    // Remove stale entries (IDs not in the new dataset)
    const getAllReq = store.getAll();
    getAllReq.onsuccess = () => {
      const existing = getAllReq.result as (T & { _cachedAt?: string })[];
      for (const entry of existing) {
        if (!incomingIds.has(entry.id)) {
          store.delete(entry.id as IDBValidKey);
        }
      }
    };

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Read cached data from IndexedDB.
 */
export async function getCachedData<T>(storeName: OfflineStoreName): Promise<T[]> {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const store = tx.objectStore(storeName);
    const request = store.getAll();
    request.onsuccess = () => resolve(request.result as T[]);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Get a single cached item by ID.
 */
export async function getCachedItem<T>(storeName: OfflineStoreName, id: string): Promise<T | undefined> {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const store = tx.objectStore(storeName);
    const request = store.get(id);
    request.onsuccess = () => resolve(request.result as T | undefined);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Get cache age in seconds.
 */
export async function getCacheAge(storeName: OfflineStoreName): Promise<number | null> {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const store = tx.objectStore(storeName);
    const request = store.openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (cursor) {
        const cachedAt = cursor.value._cachedAt as string | undefined;
        if (cachedAt) {
          resolve(Math.floor((Date.now() - new Date(cachedAt).getTime()) / 1000));
          return;
        }
      }
      resolve(null);
    };
    request.onerror = () => reject(request.error);
  });
}

/**
 * Clear all cached data for a store.
 */
export async function clearCache(storeName: OfflineStoreName): Promise<void> {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    store.clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// ---------------------------------------------------------------------------
// Offline stock decrement (C1 fix)
// ---------------------------------------------------------------------------

/**
 * Decrement stock_quantity for sold products in the local product cache.
 *
 * When a sale is made offline, the server-side stock decrement won't happen
 * until sync. This function updates the local IndexedDB product cache so
 * that subsequent offline sales see the reduced stock, preventing
 * double-selling items that are actually out of stock.
 *
 * This is a best-effort optimistic update — the server's
 * `create_sale_with_limit` RPC is the source of truth at sync time.
 */
export async function decrementLocalStock(
  saleItems: Array<{ product_id: string; quantity: number }>
): Promise<void> {
  try {
    const db = await getDB();
    const tx = db.transaction(STORES.PRODUCT_CACHE, "readwrite");
    const store = tx.objectStore(STORES.PRODUCT_CACHE);

    for (const item of saleItems) {
      const getReq = store.get(item.product_id);
      getReq.onsuccess = () => {
        const product = getReq.result as Record<string, unknown> | undefined;
        if (product && typeof product.stock_quantity === "number") {
          product.stock_quantity = Math.max(0, product.stock_quantity - item.quantity);
          store.put(product);
        }
      };
    }

    tx.oncomplete = () => {
      logger.info(`[OfflineStock] Decremented local stock for ${saleItems.length} item(s)`);
    };
    tx.onerror = () => {
      logger.warn("[OfflineStock] Failed to decrement local stock", tx.error);
    };
  } catch (e) {
    // Best-effort — never block a sale
    logger.warn("[OfflineStock] decrementLocalStock failed (non-blocking)", e);
  }
}

// ---------------------------------------------------------------------------
// Convenience: Enqueue an RPC mutation
// ---------------------------------------------------------------------------

/**
 * Enqueue an RPC call for later sync when offline.
 * Use this for atomic operations like create_sale_with_limit.
 */
export async function enqueueRPCMutation(params: {
  rpcName: string;
  data: Record<string, unknown>;
  userId?: string;
  organizationId?: string;
}): Promise<QueuedMutation> {
  return enqueueMutation({
    table: "__rpc__", // Placeholder — RPC mutations don't map to a table
    operation: "RPC",
    rpcName: params.rpcName,
    data: params.data,
    userId: params.userId,
    organizationId: params.organizationId,
  });
}

// ---------------------------------------------------------------------------
// Flush mutex (H1 fix)
// ---------------------------------------------------------------------------

let flushInProgress = false;

/**
 * Check if a flush is currently in progress.
 * Used by OfflineContext to prevent concurrent flush operations.
 */
export function isFlushInProgress(): boolean {
  return flushInProgress;
}

/**
 * Wraps flushQueue with a mutex to prevent concurrent flushes.
 *
 * Without this, the auto-sync on "online" event and a manual
 * "Synchroniser" button click could both call flushQueue()
 * simultaneously, leading to duplicate mutations being replayed.
 */
export async function flushQueueWithMutex(): Promise<FlushResult> {
  if (flushInProgress) {
    logger.info("[flushQueue] Flush already in progress — skipping");
    return { synced: 0, failed: 0 };
  }

  flushInProgress = true;
  try {
    return await flushQueue();
  } finally {
    flushInProgress = false;
  }
}

// ---------------------------------------------------------------------------
// Mutation cleanup & retry utilities
// ---------------------------------------------------------------------------

/**
 * Remove failed mutations older than 24 hours from both queues.
 *
 * Without this, failed mutations accumulate indefinitely in IndexedDB,
 * consuming storage and confusing the pending count. We keep failed
 * mutations for 24h so the user can review them, then clean up.
 *
 * Also removes mutations that have exceeded the retry limit (retryCount >= 5)
 * regardless of age — these are permanently stuck and should not persist.
 *
 * EXCEPTION: critical RPCs (offline sales and credit entries, see
 * CRITICAL_RPC_NAMES) are never removed — deleting them would silently lose
 * a sale that physically happened.
 */
export async function cleanupExpiredMutations(): Promise<{ removed: number }> {
  const db = await getDB();
  const FAILED_RETENTION_MS = 24 * 60 * 60 * 1000; // 24h
  const MAX_RETRIES = 5;
  const now = Date.now();
  let removed = 0;

  const cleanStore = (storeName: StoreName): Promise<number> =>
    new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      const store = tx.objectStore(storeName);
      const getAllReq = store.getAll();
      getAllReq.onsuccess = () => {
        const mutations = getAllReq.result as QueuedMutation[];
        for (const m of mutations) {
          // MKP-A: never silently delete an ambiguous INSERT — the row may
          // already exist server-side; deletion would destroy the only trace.
          if (m.status === "failed" && !isCriticalMutation(m) && !isAmbiguousInsertConflict(m)) {
            const age = now - new Date(m.createdAt).getTime();
            // Remove if older than retention period OR permanently stuck
            if (age > FAILED_RETENTION_MS || m.retryCount >= MAX_RETRIES) {
              store.delete(m.id as IDBValidKey);
              removed++;
            }
          }
        }
      };
      tx.oncomplete = () => resolve(removed);
      tx.onerror = () => reject(tx.error);
    });

  await Promise.all([
    cleanStore(STORES.MUTATION_QUEUE),
    cleanStore(STORES.RPC_QUEUE),
  ]);

  if (removed > 0) {
    logger.info(`[cleanupExpiredMutations] Removed ${removed} expired/failed mutation(s)`);
  }

  return { removed };
}

/**
 * Reset failed mutations back to "pending" status so they can be retried
 * on the next flush cycle.
 *
 * Only resets mutations that haven't exceeded the max retry count, except
 * critical RPCs (sales/credits) which are always re-armed with a fresh counter.
 * Returns the count of mutations that were reset.
 */
export async function retryFailedMutations(): Promise<{ retried: number }> {
  const db = await getDB();
  const MAX_RETRIES = 5;
  let retried = 0;

  const resetStore = (storeName: StoreName): Promise<number> =>
    new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      const store = tx.objectStore(storeName);
      const getAllReq = store.getAll();
      getAllReq.onsuccess = () => {
        const mutations = getAllReq.result as QueuedMutation[];
        for (const m of mutations) {
          // MKP-A: ambiguous INSERT conflicts need a human decision — an
          // automatic retry could duplicate a row that was already committed.
          const critical = isCriticalMutation(m);
          if (m.status === "failed" && !isStockConflict(m) && !isAmbiguousInsertConflict(m) && (critical || m.retryCount < MAX_RETRIES)) {
            m.status = "pending";
            m.error = undefined;
            // Re-arm critical entries (sales/credits) for a fresh round of
            // automatic attempts — they must never be abandoned.
            if (critical) m.retryCount = 0;
            store.put(m);
            retried++;
          }
        }
      };
      tx.oncomplete = () => resolve(retried);
      tx.onerror = () => reject(tx.error);
    });

  await Promise.all([
    resetStore(STORES.MUTATION_QUEUE),
    resetStore(STORES.RPC_QUEUE),
  ]);

  if (retried > 0) {
    logger.info(`[retryFailedMutations] Reset ${retried} failed mutation(s) to pending`);
  }

  return { retried };
}

/**
 * Get count of failed mutations across both queues.
 * Used by UI to show a "retry" button when there are failed operations.
 */
export async function getFailedCount(): Promise<{ count: number }> {
  const db = await getDB();

  const countFailed = (storeName: StoreName): Promise<number> =>
    new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const store = tx.objectStore(storeName);
      const index = store.index("status");
      const request = index.count("failed");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

  const [regular, rpc] = await Promise.all([
    countFailed(STORES.MUTATION_QUEUE),
    countFailed(STORES.RPC_QUEUE),
  ]);

  return { count: regular + rpc };
}


/**
 * MKP-004: re-arm exactly one failed entry from the CURRENT signed-in user's
 * organization. The server RPC still enforces tenant membership on replay.
 * Never delete or rewrite the payment payload when retrying a sale.
 */
export async function rearmOneFailedMutation(
  id: string, userId: string, organizationId: string,
  allowStockConflictRetry = false
): Promise<boolean> {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.RPC_QUEUE, "readwrite");
    const store = tx.objectStore(STORES.RPC_QUEUE);
    const request = store.get(id);
    let changed = false;
    request.onsuccess = () => {
      const mutation = request.result as QueuedMutation | undefined;
      if (!mutation || !isCriticalMutation(mutation) ||
          mutation.userId !== userId ||
          mutation.organizationId !== organizationId ||
          mutation.status !== "failed") return;
      if (isStockConflict(mutation) && !allowStockConflictRetry) return;
      mutation.status = "pending";
      mutation.error = undefined;
      mutation.reviewReason = undefined;
      // History is preserved while a fresh attempt budget is granted.
      mutation.totalRetryCount ??= mutation.retryCount;
      mutation.retryCount = 0;
      store.put(mutation);
      changed = true;
    };
    tx.oncomplete = () => resolve(changed);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/**
 * MKP-A: re-arm exactly one INSERT parked as ambiguous_network, after a human
 * confirmed the row was not created server-side (or accepted the duplicate
 * risk knowingly). Only the creator, in their own organization, can re-arm —
 * the server RLS remains the final authority at replay time. The payload is
 * never rewritten; history is preserved (totalRetryCount) while a fresh
 * automatic attempt budget is granted.
 */
export async function rearmAmbiguousInsertMutation(
  id: string, userId: string, organizationId: string
): Promise<boolean> {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.MUTATION_QUEUE, "readwrite");
    const store = tx.objectStore(STORES.MUTATION_QUEUE);
    const request = store.get(id);
    let changed = false;
    request.onsuccess = () => {
      const mutation = request.result as QueuedMutation | undefined;
      if (!mutation ||
          mutation.operation !== "INSERT" ||
          mutation.status !== "failed" ||
          !isAmbiguousInsertConflict(mutation) ||
          mutation.userId !== userId ||
          mutation.organizationId !== organizationId) return;
      mutation.status = "pending";
      mutation.error = undefined;
      mutation.reviewReason = undefined;
      mutation.reviewAt = undefined;
      mutation.totalRetryCount ??= mutation.retryCount;
      mutation.retryCount = 0;
      store.put(mutation);
      changed = true;
    };
    tx.oncomplete = () => resolve(changed);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
