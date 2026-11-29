/**
 * MKP-004 replay contracts. The supervision probe must stay a genuine
 * concurrent publication probe between three authenticated sessions (two in
 * the main org, one in another tenant), run only on the disposable replay
 * database; these checks pin that contract statically (execution happens in
 * the replay job).
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const probe = fs.readFileSync(path.join(process.cwd(), "scripts/test-offline-queue-supervision-real.mjs"), "utf8");
const replay = fs.readFileSync(path.join(process.cwd(), "scripts/test-postgres-replay.mjs"), "utf8");

describe("MKP-004 supervision replay contract", () => {
  it("submits real concurrent publications calling the snapshot upsert directly", () => {
    expect(probe).toContain("Promise.allSettled");
    expect(probe).toContain("dev-superv-a1");
    expect(probe).toContain("ON CONFLICT (organization_id, device_id) DO UPDATE");
    expect(probe).not.toContain("await c1.query('BEGIN')");
  });
  it("publishes without sending organization_id (server-side default), as three authenticated sessions", () => {
    expect(probe).toContain("SET ROLE authenticated");
    expect(probe).toContain("set_config('request.jwt.claim.sub'");
    expect(probe).toContain("SET statement_timeout = '30s'");
    // The publish() call itself must not contain organization_id in its INSERT column list.
    const insertBlock = probe.slice(probe.indexOf("INSERT INTO public.device_offline_queue_snapshots"), probe.indexOf("ON CONFLICT"));
    expect(insertBlock).not.toContain("organization_id,");
  });
  it("rejects tenant forgery and asserts the tenant-scoped consolidated view", () => {
    expect(probe).toContain("{ code: '42501' }");
    expect(probe).toContain("public.offline_queue_supervision");
    expect(probe).toContain("a1.n + 2");
    expect(probe).toContain("dev-superv-b1");
  });
  it("is wired into the replay chain after the cash probe and knows no remote connection", () => {
    expect(replay).toContain("test-offline-queue-supervision-real.mjs");
    expect(replay).toContain("await testOfflineQueueSupervisionReal(client, openSession)");
    const order = replay.indexOf("testCashConcurrencyReal(client, openSession)");
    expect(replay.indexOf("testOfflineQueueSupervisionReal(client, openSession)")).toBeGreaterThan(order);
    expect(probe).not.toMatch(/DATABASE_URL|PGHOST|new Client\(/);
  });
});
