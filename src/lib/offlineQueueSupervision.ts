/**
 * MKP-004: publish this device's offline queue snapshot to the server.
 *
 * The offline queue lives in IndexedDB, i.e. per device. To give the
 * supervisor a consolidated multi-device view (server-side), each device
 * periodically publishes a small snapshot row: pending mutation count, the
 * age of the oldest pending mutation, and its identity.
 *
 * Publication is strictly fire-and-forget: it never blocks the queue, never
 * throws, and is skipped silently when the device is not authenticated or
 * the snapshot table is missing (aged environment).
 */
import { supabase } from "@/integrations/supabase/client";
import { getPendingMutations } from "@/lib/offlineQueue";
import type { DynamicSupabaseQuery } from "@/lib/supabaseDynamicQuery";
import { logger } from "@/lib/logger";

const DEVICE_ID_KEY = "mkp_device_id";
const DEVICE_NAME_KEY = "mkp_device_name";
const TABLE = "device_offline_queue_snapshots";

export interface DeviceIdentity {
  deviceId: string;
  deviceName: string | null;
}

/** Stable per-browser device identity, created on first use. */
export function getDeviceIdentity(): DeviceIdentity {
  let deviceId = localStorage.getItem(DEVICE_ID_KEY);
  if (!deviceId) {
    deviceId =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(DEVICE_ID_KEY, deviceId);
  }
  const deviceName = localStorage.getItem(DEVICE_NAME_KEY);
  return { deviceId, deviceName: deviceName || null };
}

/** Set a human-readable device label (optional, shown in the supervision view). */
export function setDeviceName(name: string): void {
  localStorage.setItem(DEVICE_NAME_KEY, name);
}

/**
 * Publish the current queue state. Called from OfflineContext at the same
 * moments the UI refreshes its counters (mount, 30 s heartbeat, after each
 * flush/retry) — so the supervision view always reflects what each device
 * sees locally. Resolves to false when nothing was published.
 */
export async function publishOfflineQueueSnapshot(): Promise<boolean> {
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData?.session) return false; // anonymous: nothing to publish
    const pending = await getPendingMutations();
    const createdAts = pending
      .map((m) => new Date(m.createdAt).getTime())
      .filter((t) => Number.isFinite(t));
    const oldest = createdAts.length ? new Date(Math.min(...createdAts)).toISOString() : null;
    const { deviceId, deviceName } = getDeviceIdentity();
    // The table is not in the generated types yet (fresh migration), so the
    // query goes through the dynamic-query adapter used everywhere else.
    const payload = {
      device_id: deviceId,
      device_name: deviceName,
      pending_mutations_count: pending.length,
      oldest_pending_mutation_at: oldest,
      reported_at: new Date().toISOString(),
    };
    const { error } = await (
      supabase.from(TABLE as never) as unknown as DynamicSupabaseQuery
    ).upsert(payload, { onConflict: "organization_id,device_id" });
    if (error) {
      const message = (error as { message?: string })?.message ?? "unknown";
      logger.debug(`[Supervision] snapshot publish skipped: ${message}`);
      return false;
    }
    return true;
  } catch (err) {
    logger.debug(`[Supervision] snapshot publish skipped: ${String(err)}`);
    return false;
  }
}
