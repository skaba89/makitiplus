import assert from 'node:assert/strict';

// R90 — store removal (migration 20261221100000). Runs after the credit
// schedule probe, on the same disposable migrated database. No auth user is
// created: the MKP-005 restore drill requires exactly the four fixture users
// (a/b admins of oa/ob, accountant 'comptable' of oa).
//   (1) catalog: the activity helper is internal; delete_store and
//       reactivate_store are closed to anon;
//   (2) runtime on real authenticated sessions:
//       - an empty store is deleted (row gone, audit entry 'store_deleted');
//       - a store with history (a product) is archived, not deleted: the row
//         and its product stay, is_active = false, profiles pointing to it are
//         reset, audit entry 'store_archived';
//       - archiving again is harmless; reactivate_store makes it active again;
//       - the accountant (not admin) and another organization's admin are
//         refused (42501) and nothing changes;
//       - the last active store of an organization is never removed (22023).
export async function testStoreRemovalReal(db, connect) {
  const a = '10000000-0000-4000-8000-000000000001';
  const oa = '20000000-0000-4000-8000-000000000001';
  const b = '10000000-0000-4000-8000-000000000002';
  const ob = '20000000-0000-4000-8000-000000000002';
  const accountant = '10000000-0000-4000-8000-000000000004';
  const empty = '95000000-0000-4000-8000-000000000065';
  const busy = '95000000-0000-4000-8000-000000000066';
  const product = '96000000-0000-4000-8000-000000000066';

  const { rows: [fn] } = await db.query(
    `SELECT has_function_privilege('authenticated', 'public.store_has_activity(uuid)', 'EXECUTE') AS helper,
            has_function_privilege('anon', 'public.delete_store(uuid)', 'EXECUTE') AS anon_delete,
            has_function_privilege('anon', 'public.reactivate_store(uuid)', 'EXECUTE') AS anon_reactivate,
            has_function_privilege('authenticated', 'public.reactivate_store(uuid)', 'EXECUTE') AS reactivate`);
  assert.deepEqual(fn, { helper: false, anon_delete: false, anon_reactivate: false, reactivate: true });
  console.log('Store removal facts: activity helper internal; delete/reactivate closed to anon');

  await db.query(
    `INSERT INTO public.stores (id, organization_id, name, slug) VALUES
       ($1,$3,'Removal Empty Store','removal-empty-store'), ($2,$3,'Removal Busy Store','removal-busy-store')
     ON CONFLICT DO NOTHING`, [empty, busy, oa]);
  await db.query(
    `INSERT INTO public.products (id, user_id, organization_id, store_id, name, price, cost_price, stock_quantity, is_active)
     VALUES ($1,$2,$3,$4,'Removal Probe Thé',500,300,5,true) ON CONFLICT DO NOTHING`, [product, a, oa, busy]);
  await db.query('UPDATE public.profiles SET current_store_id=$1 WHERE user_id=$2', [busy, accountant]);

  async function session(user) {
    const c = await connect();
    await c.query('SET ROLE authenticated');
    await c.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user]);
    await c.query("SET statement_timeout = '30s'");
    return c;
  }
  const remove = (c, id) => c.query('SELECT public.delete_store($1) AS r', [id]).then(r => r.rows[0].r);
  const reactivate = (c, id) => c.query('SELECT public.reactivate_store($1) AS r', [id]).then(r => r.rows[0].r);
  const store = async id => (await db.query('SELECT is_active FROM public.stores WHERE id=$1', [id])).rows[0];
  const audits = async (action, id) => (await db.query(
    `SELECT count(*)::int AS n FROM public.user_audit_log WHERE action=$1 AND details->>'store_id'=$2`, [action, id])).rows[0].n;

  const ca = await session(a);
  const cacc = await session(accountant);
  const cb = await session(b);
  try {
    // Refusals first: nothing may change.
    await assert.rejects(remove(cacc, empty), { code: '42501' });
    await assert.rejects(remove(cb, empty), { code: '42501' });
    await assert.rejects(reactivate(cb, busy), { code: '42501' });
    assert.deepEqual(await store(empty), { is_active: true });
    console.log('Store removal: accountant and other organization refused (42501), nothing changed');

    // Empty store: really deleted.
    const r1 = await remove(ca, empty);
    assert.deepEqual([r1.action, r1.store_name], ['deleted', 'Removal Empty Store']);
    assert.equal(await store(empty), undefined);
    assert.equal(await audits('store_deleted', empty), 1);

    // Store with history: archived, data kept, profiles reset.
    const r2 = await remove(ca, busy);
    assert.equal(r2.action, 'archived');
    assert.deepEqual(await store(busy), { is_active: false });
    assert.equal((await db.query('SELECT count(*)::int AS n FROM public.products WHERE id=$1 AND store_id=$2', [product, busy])).rows[0].n, 1);
    assert.equal((await db.query('SELECT current_store_id FROM public.profiles WHERE user_id=$1', [accountant])).rows[0].current_store_id, null);
    assert.equal(await audits('store_archived', busy), 1);
    assert.equal((await remove(ca, busy)).action, 'archived', 'archiving twice is harmless');
    console.log('Store removal: empty store deleted; store with history archived, product kept, profile reset');

    // Reactivation.
    assert.equal((await reactivate(ca, busy)).action, 'reactivated');
    assert.deepEqual(await store(busy), { is_active: true });
    assert.equal(await audits('store_reactivated', busy), 1);

    // Last active store of organization B: never removed.
    const { rows: active } = await db.query('SELECT id FROM public.stores WHERE organization_id=$1 AND is_active', [ob]);
    assert.equal(active.length, 1, 'fixture: organization B has exactly one active store');
    await assert.rejects(remove(cb, active[0].id), { code: '22023' });
    assert.deepEqual(await store(active[0].id), { is_active: true });
    console.log('Store removal: reactivation works; the last active store is refused (22023)');
  } finally {
    await Promise.allSettled([ca, cacc, cb].map(c => c.end()));
  }
}
