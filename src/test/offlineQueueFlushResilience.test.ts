import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import "fake-indexeddb/auto";

/**
 * MKP-A — flush resilience regression tests.
 *
 * 1. A flush without an authenticated session must NOT look like a successful
 *    no-op: it must report blockedNoSession + the pending count and dispatch
 *    the "mkp:offline-flush-blocked" event (surfaced by OfflineContext).
 * 2. An INSERT that fails on a network-level error is ambiguous: the row may
 *    already exist server-side. It must be parked with reviewReason
 *    "ambiguous_network", excluded from automatic retry and from cleanup, and
 *    re-armable only explicitly (creator + organization).
 * 3. A business error (server answered, e.g. Postgres code) is NOT ambiguous:
 *    normal failed status, still auto-retryable.
 */

// Hoisted mutable mock state so each describe can rewire Supabase behavior.
const sb = vi.hoisted(() => ({
  getUserImpl: vi.fn(() => Promise.resolve({ data: { user: { id: "user-1" } } })),
  profileImpl: vi.fn(() => Promise.resolve({ data: { organization_id: "org-1" }, error: null })),
  fromInsertImpl: vi.fn(() => Promise.resolve({ error: null })),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: vi.fn(() => ({
      insert: (...args: unknown[]) => sb.fromInsertImpl(...args),
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          single: vi.fn(() => sb.profileImpl()),
        })),
      })),
    })),
    rpc: vi.fn(() => Promise.resolve({ data: null, error: null })),
    auth: {
      getUser: (...args: unknown[]) => sb.getUserImpl(...args),
      getSession: vi.fn(),
    },
  },
}));

vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/sentry", () => ({
  reportError: vi.fn(),
}));

async function resetDatabase() {
  const { getDB } = await import("@/lib/indexedDBStorage");
  try {
    const db = await getDB();
    db.close();
  } catch {
    // DB might not be open
  }
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase("malikiplus_offline");
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
  vi.resetModules();
}

function defaultMocks() {
  sb.getUserImpl.mockImplementation(() =>
    Promise.resolve({ data: { user: { id: "user-1" } } })
  );
  sb.profileImpl.mockImplementation(() =>
    Promise.resolve({ data: { organization_id: "org-1" }, error: null })
  );
  sb.fromInsertImpl.mockImplementation(() => Promise.resolve({ error: null }));
}

async function insertRecord(storeName: string, record: Record<string, unknown>) {
  const { getDB } = await import("@/lib/indexedDBStorage");
  const db = await getDB();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    store.put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function readRecord(storeName: string, key: string) {
  const { getDB } = await import("@/lib/indexedDBStorage");
  const db = await getDB();
  return new Promise<any>((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const store = tx.objectStore(storeName);
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(tx.error);
  });
}

beforeEach(async () => {
  await resetDatabase();
  defaultMocks();
});

afterEach(async () => {
  await resetDatabase();
});

describe("MKP-A — flushQueue sans session authentifiée", () => {
  it("signale blockedNoSession + pendingCount et émet l'événement au lieu d'un no-op silencieux", async () => {
    const { enqueueMutation, flushQueueWithMutex } = await import("@/lib/offlineQueue");
    const { STORES } = await import("@/lib/indexedDBStorage");

    // One pending non-RPC mutation + one critical RPC (offline sale).
    await enqueueMutation({
      table: "expenses",
      operation: "INSERT",
      data: { amount: 25000 },
      userId: "user-1",
      organizationId: "org-1",
    });
    await insertRecord(STORES.RPC_QUEUE, {
      id: "rpc-held-1",
      table: "__rpc__",
      operation: "RPC",
      rpcName: "create_sale_with_limit",
      data: { p_sale_number: "V-2026-0001" },
      createdAt: new Date().toISOString(),
      retryCount: 0,
      status: "pending",
    });

    sb.getUserImpl.mockImplementation(() => Promise.resolve({ data: { user: null } }));

    const events: Array<Record<string, unknown>> = [];
    const listener = (e: Event) => events.push((e as CustomEvent).detail as Record<string, unknown>);
    window.addEventListener("mkp:offline-flush-blocked", listener);

    try {
      const result = await flushQueueWithMutex();
      expect(result.synced).toBe(0);
      expect(result.failed).toBe(0);
      expect(result.blockedNoSession).toBe(true);
      expect(result.pendingCount).toBe(2);
      expect(events).toHaveLength(1);
      expect(events[0].pendingCount).toBe(2);
    } finally {
      window.removeEventListener("mkp:offline-flush-blocked", listener);
    }

    // The queued sale is intact and still pending.
    const held = await readRecord(STORES.RPC_QUEUE, "rpc-held-1");
    expect(held.status).toBe("pending");
  });

  it("n'émet aucun événement quand la queue est vide", async () => {
    const { flushQueueWithMutex } = await import("@/lib/offlineQueue");

    sb.getUserImpl.mockImplementation(() => Promise.resolve({ data: { user: null } }));

    const events: unknown[] = [];
    const listener = (e: Event) => events.push(e);
    window.addEventListener("mkp:offline-flush-blocked", listener);
    try {
      const result = await flushQueueWithMutex();
      expect(result.blockedNoSession).toBe(true);
      expect(result.pendingCount).toBe(0);
      expect(events).toHaveLength(0);
    } finally {
      window.removeEventListener("mkp:offline-flush-blocked", listener);
    }
  });
});

describe("MKP-A — INSERT en échec réseau ambigu", () => {
  it("marque reviewReason=ambiguous_network et n'est ni auto-retenté ni nettoyé", async () => {
    const { enqueueMutation, flushQueueWithMutex, retryFailedMutations, cleanupExpiredMutations } =
      await import("@/lib/offlineQueue");
    const { STORES } = await import("@/lib/indexedDBStorage");

    sb.fromInsertImpl.mockImplementation(() => {
      throw new TypeError("Failed to fetch");
    });

    const entry = await enqueueMutation({
      table: "expenses",
      operation: "INSERT",
      data: { amount: 100000, label: "Achat carburant" },
      userId: "user-1",
      organizationId: "org-1",
    });

    const result = await flushQueueWithMutex();
    expect(result.failed).toBe(1);
    expect(result.synced).toBe(0);

    const parked = await readRecord(STORES.MUTATION_QUEUE, entry.id);
    expect(parked.status).toBe("failed");
    expect(parked.reviewReason).toBe("ambiguous_network");
    expect(parked.reviewAt).toBeDefined();

    // Not automatically retried...
    const { retried } = await retryFailedMutations();
    expect(retried).toBe(0);
    const stillParked = await readRecord(STORES.MUTATION_QUEUE, entry.id);
    expect(stillParked.status).toBe("failed");

    // ...and never silently cleaned, even past the 24h retention window.
    const aged = { ...stillParked, createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString() };
    await insertRecord(STORES.MUTATION_QUEUE, aged);
    const { removed } = await cleanupExpiredMutations();
    expect(removed).toBe(0);
    const survived = await readRecord(STORES.MUTATION_QUEUE, entry.id);
    expect(survived).toBeDefined();
    expect(survived.reviewReason).toBe("ambiguous_network");
  });

  it("ne considère pas ambigus les échecs business (le serveur a répondu)", async () => {
    const { enqueueMutation, flushQueueWithMutex, retryFailedMutations } = await import("@/lib/offlineQueue");
    const { STORES } = await import("@/lib/indexedDBStorage");

    sb.fromInsertImpl.mockImplementation(() =>
      Promise.resolve({ error: { message: "new row violates check constraint", code: "23514" } })
    );

    const entry = await enqueueMutation({
      table: "expenses",
      operation: "INSERT",
      data: { amount: -5 },
      userId: "user-1",
      organizationId: "org-1",
    });

    const result = await flushQueueWithMutex();
    expect(result.failed).toBe(1);

    const failedEntry = await readRecord(STORES.MUTATION_QUEUE, entry.id);
    expect(failedEntry.status).toBe("failed");
    expect(failedEntry.reviewReason).toBeUndefined();

    const { retried } = await retryFailedMutations();
    expect(retried).toBe(1);
  });

  it("les entrées legacy sans reviewReason conservent leur comportement historique (auto-retry + cleanup)", async () => {
    // La classification ambiguë est faite au moment de l'échec (erreur réelle
    // vue par le flush) et persistée via reviewReason. Aucune heuristique
    // rétrospective sur le message stocké : des entrées legacy bénignes
    // ("Timeout", "Network error") ne doivent PAS être figées.
    const { isAmbiguousInsertConflict } = await import("@/lib/offlineQueue");
    expect(
      isAmbiguousInsertConflict({ operation: "INSERT", status: "failed", error: "TypeError: Failed to fetch", reviewReason: undefined })
    ).toBe(false);
    expect(
      isAmbiguousInsertConflict({ operation: "INSERT", status: "failed", error: "Timeout", reviewReason: undefined })
    ).toBe(false);
    expect(
      isAmbiguousInsertConflict({ operation: "INSERT", status: "failed", error: "Timeout", reviewReason: "ambiguous_network" })
    ).toBe(true);
    expect(
      isAmbiguousInsertConflict({ operation: "UPDATE", status: "failed", error: "anything", reviewReason: "ambiguous_network" })
    ).toBe(false);
    expect(
      isAmbiguousInsertConflict({ operation: "INSERT", status: "pending", error: undefined, reviewReason: "ambiguous_network" })
    ).toBe(false);
  });
});

describe("MKP-A — rearmAmbiguousInsertMutation", () => {
  it("réarme uniquement pour le créateur, dans son organisation, et préserve l'historique", async () => {
    const { enqueueMutation, flushQueueWithMutex, rearmAmbiguousInsertMutation } = await import("@/lib/offlineQueue");
    const { STORES } = await import("@/lib/indexedDBStorage");

    sb.fromInsertImpl.mockImplementation(() => {
      throw new TypeError("fetch failed");
    });

    const entry = await enqueueMutation({
      table: "customers",
      operation: "INSERT",
      data: { name: "Client Comptoir" },
      userId: "user-1",
      organizationId: "org-1",
    });
    await flushQueueWithMutex();

    // Wrong organization → refused.
    expect(await rearmAmbiguousInsertMutation(entry.id, "user-1", "org-other")).toBe(false);
    // Wrong user → refused.
    expect(await rearmAmbiguousInsertMutation(entry.id, "user-9", "org-1")).toBe(false);
    const refused = await readRecord(STORES.MUTATION_QUEUE, entry.id);
    expect(refused.status).toBe("failed");

    // Creator + own organization → re-armed with a fresh retry budget.
    expect(await rearmAmbiguousInsertMutation(entry.id, "user-1", "org-1")).toBe(true);
    const rearmed = await readRecord(STORES.MUTATION_QUEUE, entry.id);
    expect(rearmed.status).toBe("pending");
    expect(rearmed.reviewReason).toBeUndefined();
    expect(rearmed.retryCount).toBe(0);
    expect(rearmed.totalRetryCount).toBeGreaterThanOrEqual(1);
    // Payload untouched.
    expect(rearmed.data).toEqual({ name: "Client Comptoir" });
  });

  it("refuse de réarmer une entrée qui n'est pas un INSERT ambigu", async () => {
    const { rearmAmbiguousInsertMutation } = await import("@/lib/offlineQueue");
    const { STORES } = await import("@/lib/indexedDBStorage");

    await insertRecord(STORES.MUTATION_QUEUE, {
      id: "stock-conflict-rpc",
      table: "__rpc__",
      operation: "RPC",
      rpcName: "create_sale_with_limit",
      data: {},
      createdAt: new Date().toISOString(),
      retryCount: 1,
      status: "failed",
      reviewReason: "stock_insufficient",
    });
    expect(await rearmAmbiguousInsertMutation("stock-conflict-rpc", "user-1", "org-1")).toBe(false);
  });
});
