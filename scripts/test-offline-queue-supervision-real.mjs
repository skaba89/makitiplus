import assert from 'node:assert/strict';

// Called only after the cash concurrency suite succeeds, on the same
// disposable migrated database. The MKP-004 supervision migration adds a
// per-device offline queue snapshot table (RLS FORCED, organization_id filled
// by a server-side default) and a consolidated security_invoker view. This
// suite proves the runtime properties on real concurrent sessions:
// simultaneous publications of different devices never lose a row, a double
// publication of the same device stays one row (unique index + upsert), the
// RLS rejects a forged organization_id (42501) and hides other tenants, and
// the consolidated view keeps the exact arithmetic (5 + 2 = 7, then the
// upserted device replaces its own count only). Deterministic end state per
// device: the snapshot is an upsert, not a log, so the suite is re-runnable.
export async function testOfflineQueueSupervisionReal(db, connect) {
  const a = '10000000-0000-4000-8000-000000000001';
  const oa = '20000000-0000-4000-8000-000000000001';
  const b = '10000000-0000-4000-8000-000000000002';
  const ob = '20000000-0000-4000-8000-000000000002';
  const { rows: [storeA] } = await db.query(
    'SELECT id FROM public.stores WHERE organization_id=$1 AND is_active ORDER BY is_headquarters DESC,created_at,id LIMIT 1', [oa]);
  const { rows: [storeB] } = await db.query(
    'SELECT id FROM public.stores WHERE organization_id=$1 AND is_active ORDER BY is_headquarters DESC,created_at,id LIMIT 1', [ob]);
  assert.ok(storeA?.id, 'Fixture main store of org A missing');
  assert.ok(storeB?.id, 'Fixture main store of org B missing');
  async function session(user) {
    const c = await connect();
    await c.query('SET ROLE authenticated');
    await c.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user]);
    // Any unexpected lock deadlock must fail fast, never hang the replay job.
    await c.query("SET statement_timeout = '30s'");
    return c;
  }
  const c1 = await session(a), c2 = await session(a), cB = await session(b);
  // The device never sends organization_id: the server-side default fills it
  // with the authenticated member's organization (this is the MKP-007-style
  // tenant hardening of the publication path itself).
  const publish = (c, deviceId, count, oldest) => c.query(
    `INSERT INTO public.device_offline_queue_snapshots
       (device_id, device_name, store_id, pending_mutations_count, oldest_pending_mutation_at)
     VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (organization_id, device_id) DO UPDATE
       SET device_name = EXCLUDED.device_name,
           store_id = EXCLUDED.store_id,
           pending_mutations_count = EXCLUDED.pending_mutations_count,
           oldest_pending_mutation_at = EXCLUDED.oldest_pending_mutation_at,
           reported_at = now(), updated_at = now()`,
    [deviceId, 'Replay device', storeA.id, count, oldest]);
  const viewRow = (c, orgId, storeId) => c.query(
    `SELECT devices_reporting_24h, devices_known, pending_mutations_total,
            oldest_pending_mutation_at, last_report_at
       FROM public.offline_queue_supervision
      WHERE organization_id=$1 AND store_id=$2`, [orgId, storeId]);
  async function deviceRowCount(deviceId) {
    const { rows: [r] } = await db.query(
      'SELECT count(*)::int AS n FROM public.device_offline_queue_snapshots WHERE device_id=$1', [deviceId]);
    return r.n;
  }
  try {
    // Race 1 — two different devices publish simultaneously. Both rows must
    // land (no lost update on concurrent inserts of distinct devices).
    const twoHoursAgo = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
    const oneHourAgo = new Date(Date.now() - 3600 * 1000).toISOString();
    const race1 = await Promise.allSettled([
      publish(c1, 'dev-superv-a1', 5, twoHoursAgo),
      publish(c2, 'dev-superv-a2', 2, oneHourAgo),
    ]);
    for (const p of race1) if (p.status === 'rejected') throw p.reason;
    assert.equal(await deviceRowCount('dev-superv-a1'), 1);
    assert.equal(await deviceRowCount('dev-superv-a2'), 1);
    console.log('Supervision race 1: simultaneous publications of two devices kept both rows');
    // Race 2 — the SAME device publishes twice simultaneously. The unique
    // index (organization_id, device_id) serializes the upserts: exactly one
    // row remains, carrying one of the two submitted counts.
    const race2 = await Promise.allSettled([
      publish(c1, 'dev-superv-a1', 3, oneHourAgo),
      publish(c2, 'dev-superv-a1', 1, oneHourAgo),
    ]);
    for (const p of race2) if (p.status === 'rejected') throw p.reason;
    assert.equal(await deviceRowCount('dev-superv-a1'), 1,
      'a double publication of the same device must stay one row');
    const { rows: [a1] } = await db.query(
      'SELECT pending_mutations_count AS n FROM public.device_offline_queue_snapshots WHERE device_id=$1',
      ['dev-superv-a1']);
    assert.ok([3, 1].includes(a1.n), `upserted count must be one of the submitted values, got ${a1.n}`);
    console.log(`Supervision race 2: same-device double publication stayed one row (count=${a1.n})`);
    // Tenant forgery — the other organization can neither publish into org A
    // (forged organization_id rejected by WITH CHECK) nor update its rows.
    await assert.rejects(
      cB.query(
        `INSERT INTO public.device_offline_queue_snapshots
           (organization_id, device_id, store_id, pending_mutations_count)
         VALUES ($1,'dev-superv-forge',$2,9)`, [oa, storeA.id]),
      { code: '42501' });
    const forgedUpdate = await cB.query(
      'UPDATE public.device_offline_queue_snapshots SET pending_mutations_count=0 WHERE organization_id=$1',
      [oa]);
    assert.equal(forgedUpdate.rowCount, 0,
      'another tenant must not update any row of org A');
    console.log('Supervision race 3: forged organization_id rejected (42501) and cross-tenant update refused');
    // Org B publishes its own device; the consolidated view must expose only
    // the calling organization's rows to each session.
    await cB.query(
      `INSERT INTO public.device_offline_queue_snapshots
         (device_id, store_id, pending_mutations_count, oldest_pending_mutation_at)
       VALUES ('dev-superv-b1',$1,7,$2)
       ON CONFLICT (organization_id, device_id) DO UPDATE
         SET pending_mutations_count = EXCLUDED.pending_mutations_count,
             reported_at = now(), updated_at = now()`,
      [storeB.id, twoHoursAgo]);
    const { rows: rowsA } = await viewRow(c1, oa, storeA.id);
    assert.ok(rowsA.length >= 1, 'org A must see its own consolidated row');
    // Stated arithmetic: 5 + 2 initially, then A1's upsert replaced its own
    // count (a1.n) — the view total must be exactly a1.n + 2, never 7 + 2.
    assert.equal(Number(rowsA[0].pending_mutations_total), a1.n + 2);
    assert.ok(Number(rowsA[0].devices_reporting_24h) >= 2, 'both devices reported in the last 24h');
    assert.ok(rowsA[0].last_report_at && rowsA[0].oldest_pending_mutation_at, 'timestamps must be present');
    // The consolidated view groups by organization/store (no device_id by
    // design); its scoping is proven on organization_id: every row returned
    // to a session belongs to that session's organization.
    const { rows: scopedA } = await c1.query(
      'SELECT organization_id, pending_mutations_total FROM public.offline_queue_supervision');
    assert.ok(scopedA.length >= 1, 'org A must see its own consolidated rows');
    assert.ok(scopedA.every(r => r.organization_id === oa),
      'the view must expose only the calling organization rows — org B must be invisible');
    const { rows: rowsB } = await viewRow(cB, ob, storeB.id);
    assert.ok(rowsB.length >= 1, 'org B must see its own consolidated row');
    assert.equal(Number(rowsB[0].pending_mutations_total), 7, 'org B device reported 7 pending mutations');
    console.log('Supervision race 4: consolidated view is tenant-scoped and exact (org A total = upserted + 2, org B total = 7)');
  } finally {
    await Promise.all([c1.end(), c2.end(), cB.end()]);
  }
}
