/**
 * MKP-004 supervision UI contract. The consolidated screen reads the
 * tenant-scoped server view only: no local IndexedDB source, no write, and
 * the same management guard, refresh cadence and 24 h thresholds as the
 * device-side screens. These checks pin the wiring (route, nav, view query)
 * so the consolidated supervision cannot silently regress to a local view.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const screen = fs.readFileSync(path.join(process.cwd(), "src/pages/OfflineQueueSupervision.tsx"), "utf8");
const app = fs.readFileSync(path.join(process.cwd(), "src/App.tsx"), "utf8");
const layout = fs.readFileSync(path.join(process.cwd(), "src/components/dashboard/DashboardLayout.tsx"), "utf8");

describe("MKP-004 offline queue supervision UI contract", () => {
  it("reads the consolidated server view through the dynamic-query adapter, scoped by the org selector", () => {
    expect(screen).toContain('const VIEW = "offline_queue_supervision";');
    expect(screen).toContain("supabase.from(VIEW as never) as unknown as DynamicSupabaseQuery");
    expect(screen).toContain(
      'select("store_id,store_name,devices_known,devices_reporting_24h,pending_mutations_total,oldest_pending_mutation_at,last_report_at")',
    );
    expect(screen).toContain('.eq("organization_id", orgId)');
    expect(screen).toContain(".order(\"pending_mutations_total\", { ascending: false })");
  });

  it("is a read-only consolidated view: no local queue source and no write path", () => {
    expect(screen).not.toContain("getPendingMutations");
    expect(screen).not.toContain("rearmOneFailedMutation");
    expect(screen).not.toMatch(/\.(insert|update|upsert|delete)\(/);
    expect(screen).toContain("store_id,store_name");
  });

  it("keeps the management guard and the protected route and nav entry", () => {
    expect(screen).toContain("MANAGEMENT_ROLES.includes(userRole)");
    expect(app).toContain('path="/dashboard/offline-supervision"');
    expect(app).toContain("OfflineQueueSupervision = lazyWithRecovery");
    expect(app).toContain("<SafePage><OfflineQueueSupervision /></SafePage>");
    expect(layout).toContain('href: "/dashboard/offline-supervision"');
    const navEntry = layout.slice(
      layout.indexOf('href: "/dashboard/offline-supervision"'),
      layout.indexOf('href: "/dashboard/offline-supervision"') + 200,
    );
    expect(navEntry).toContain("roles: MANAGEMENT_ROLES");
  });

  it("refreshes at the publication heartbeat cadence (30 s) and flags the 24 h thresholds", () => {
    expect(screen).toContain("30_000");
    expect(screen).toContain("STALE_MS = 86_400_000");
    expect(screen).toContain("isSilent");
    expect(screen).toContain("isOverdue");
    expect(screen).toContain("devices_reporting_24h");
  });

  it("never sends organization data to writes: the view scopes itself through RLS", () => {
    // The org filter is a client-side narrowing for the org selector, not a
    // credential: the security_invoker view plus table RLS remain the real
    // boundary (proven natively by the replay probe, races 3 and 4).
    expect(screen).not.toMatch(/organization_id:\s/);
    expect(screen).not.toContain("service_role");
  });
});
