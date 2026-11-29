/**
 * MKP-004 supervision contracts. The consolidated multi-device offline queue
 * supervision is server-side: devices publish a queue snapshot through RLS
 * (no SECURITY DEFINER), and the supervisor reads a security_invoker view so
 * the table RLS always applies. These checks pin the migration shape and the
 * fire-and-forget publication contract.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const migration = fs.readFileSync(
  path.join(process.cwd(), "supabase/migrations/20261129210000_offline_queue_snapshots_supervision.sql"),
  "utf8",
);
const supervision = fs.readFileSync(path.join(process.cwd(), "src/lib/offlineQueueSupervision.ts"), "utf8");
const offlineContext = fs.readFileSync(path.join(process.cwd(), "src/contexts/OfflineContext.tsx"), "utf8");

describe("MKP-004 offline queue supervision contract", () => {
  it("stores tenant-scoped snapshots with RLS enabled and forced, org policies on every action", () => {
    expect(migration).toContain("CREATE TABLE IF NOT EXISTS public.device_offline_queue_snapshots");
    expect(migration).toMatch(/ALTER TABLE public\.device_offline_queue_snapshots ENABLE ROW LEVEL SECURITY/);
    expect(migration).toMatch(/ALTER TABLE public\.device_offline_queue_snapshots FORCE ROW LEVEL SECURITY/);
    expect(migration).toContain("DEFAULT public.get_user_organization_id()");
    expect(migration.match(/CREATE POLICY "Org members can (view|publish|update) device queue snapshots"/g)?.length).toBe(3);
    expect(migration.match(/organization_id = public\.get_user_organization_id\(\)/g)?.length).toBeGreaterThanOrEqual(4);
  });
  it("has exactly one snapshot per device per org, and no SECURITY DEFINER", () => {
    expect(migration).toContain("device_offline_queue_snapshots_org_device_uq");
    expect(migration).toContain("(organization_id, device_id)");
    expect(migration).not.toMatch(/SECURITY\s+DEFINER/i);
  });
  it("grants the Supabase roles the exact ACL the publication needs (no delete)", () => {
    expect(migration).toContain("GRANT SELECT, INSERT, UPDATE ON public.device_offline_queue_snapshots TO authenticated;");
    expect(migration).toContain("GRANT SELECT ON public.offline_queue_supervision TO authenticated;");
    expect(migration).not.toMatch(/GRANT DELETE ON public\.device_offline_queue_snapshots/i);
    expect(migration).not.toMatch(/GRANT[^;]*TO\s+anon/i);
  });
  it("exposes a security_invoker view so the table RLS always applies", () => {
    expect(migration).toContain("CREATE VIEW public.offline_queue_supervision");
    expect(migration).toContain("WITH (security_invoker = true)");
    expect(migration).toContain("devices_reporting_24h");
    expect(migration).toContain("pending_mutations_total");
  });
  it("publishes fire-and-forget from the device: session-gated, upsert by device, silent on failure", () => {
    expect(supervision).toContain('supabase.auth.getSession()');
    expect(supervision).toContain('onConflict: "organization_id,device_id"');
    expect(supervision).toContain("pending_mutations_count: pending.length");
    expect(supervision).toContain("oldest_pending_mutation_at: oldest");
    // Fire-and-forget: every failure path is caught and returns false.
    expect(supervision.match(/return false;/g)?.length).toBeGreaterThanOrEqual(3);
  });
  it("is wired into OfflineContext at the same moments as the counter refresh", () => {
    expect(offlineContext).toContain('import { publishOfflineQueueSnapshot } from "@/lib/offlineQueueSupervision";');
    expect(offlineContext).toContain("void publishOfflineQueueSnapshot();");
    expect(offlineContext.indexOf("void publishOfflineQueueSnapshot();")).toBeGreaterThan(
      offlineContext.indexOf("setFailedCount(failed);"),
    );
  });
});
