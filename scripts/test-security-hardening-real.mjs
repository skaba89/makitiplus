import assert from 'node:assert/strict';

// R90-18 — runs after the batch-3 RLS probe, on the same disposable migrated
// database (fixture users a/b, organizations oa/ob, profiles and an org-A
// product already exist). Executes migration 20261217100000 for real:
//   (1) catalog: the three legacy RPCs are not executable by anon or
//       authenticated; no SECURITY DEFINER function in public (owned by the
//       migration role, outside extensions) is left without search_path;
//   (2) runtime: an org-B session cannot call decrement_stock on an org-A
//       product (42501, stock unchanged), and cannot forge an org-A
//       user_activity_logs row (42501) while its own-org and org-less rows
//       are accepted. (action is the app_activity_action enum; probe rows
//       are tagged through description.)
export async function testSecurityHardeningReal(db, connect) {
  const a = '10000000-0000-4000-8000-000000000001';
  const oa = '20000000-0000-4000-8000-000000000001';
  const b = '10000000-0000-4000-8000-000000000002';
  const ob = '20000000-0000-4000-8000-000000000002';
  const productA = '9c000000-0000-4000-8000-000000000001';

  // Phase 1 — catalog facts.
  const legacy = [
    'public.decrement_stock(uuid, integer)',
    'public.earn_loyalty_points(uuid, uuid, numeric, numeric)',
    'public.redeem_loyalty_points(uuid, integer, uuid, text)',
  ];
  for (const sig of legacy) {
    const { rows: [r] } = await db.query(
      `SELECT to_regprocedure($1) IS NOT NULL AS present,
              has_function_privilege('authenticated', to_regprocedure($1), 'EXECUTE') AS auth_exec,
              has_function_privilege('anon', to_regprocedure($1), 'EXECUTE') AS anon_exec`, [sig]);
    assert.ok(r.present, `${sig} must still exist (revoked, not dropped)`);
    assert.equal(r.auth_exec, false, `${sig} must not be executable by authenticated`);
    assert.equal(r.anon_exec, false, `${sig} must not be executable by anon`);
  }
  const { rows: unpinned } = await db.query(
    `SELECT p.oid::regprocedure::text AS sig
       FROM pg_proc p
      WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef
        AND pg_has_role(current_user, p.proowner, 'MEMBER')
        AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
        AND NOT EXISTS (SELECT 1 FROM unnest(coalesce(p.proconfig,'{}'::text[])) c WHERE c LIKE 'search_path=%')`);
  assert.deepEqual(unpinned.map(r => r.sig), [], 'every SECURITY DEFINER function must pin search_path');
  console.log('Security facts: legacy RPCs revoked from anon/authenticated; all SECURITY DEFINER functions pin search_path');

  async function session(user) {
    const c = await connect();
    await c.query('SET ROLE authenticated');
    await c.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user]);
    await c.query("SET statement_timeout = '30s'");
    return c;
  }

  // Phase 2 — runtime on real authenticated sessions.
  const { rows: [before] } = await db.query('SELECT stock_quantity FROM public.products WHERE id=$1', [productA]);
  assert.ok(before, 'batch-3 org-A product fixture must exist');
  const cB = await session(b), cA = await session(a);
  try {
    await assert.rejects(
      cB.query('SELECT public.decrement_stock($1, 1)', [productA]),
      e => e.code === '42501', 'org-B session must not execute decrement_stock');
    const { rows: [after] } = await db.query('SELECT stock_quantity FROM public.products WHERE id=$1', [productA]);
    assert.equal(after.stock_quantity, before.stock_quantity, 'org-A stock must be unchanged');

    await assert.rejects(
      cB.query(`INSERT INTO public.user_activity_logs (user_id, organization_id, action, description) VALUES ($1,$2,'login','r90_probe_forged')`, [b, oa]),
      e => e.code === '42501', 'forged cross-org activity log must be rejected');
    await cB.query(`INSERT INTO public.user_activity_logs (user_id, organization_id, action, description) VALUES ($1,$2,'login','r90_probe_own')`, [b, ob]);
    await cB.query(`INSERT INTO public.user_activity_logs (user_id, organization_id, action, description) VALUES ($1,NULL,'login','r90_probe_no_org')`, [b]);
    await assert.rejects(
      cA.query(`INSERT INTO public.user_activity_logs (user_id, organization_id, action, description) VALUES ($1,$2,'login','r90_probe_other_user')`, [b, oa]),
      e => e.code === '42501', 'a user must not log on behalf of another user');
    const { rows: [counts] } = await db.query(
      `SELECT count(*) FILTER (WHERE description='r90_probe_forged')::int AS forged,
              count(*) FILTER (WHERE description IN ('r90_probe_own','r90_probe_no_org'))::int AS accepted
         FROM public.user_activity_logs WHERE user_id=$1`, [b]);
    assert.deepEqual(counts, { forged: 0, accepted: 2 });
    console.log('Security runtime: cross-tenant decrement_stock refused (42501), stock unchanged; forged activity-log org refused, own-org accepted');
  } finally {
    await cB.end().catch(() => {});
    await cA.end().catch(() => {});
  }
}
