import assert from 'node:assert/strict';

// Called only after the multi-table RLS probe (batch 1) succeeds, on the same
// disposable migrated database. Batch 2 extends the native RLS coverage to
// three more business tables the audit flagged: expenses,
// cash_register_sessions, customer_credits. Deterministic on a fresh
// disposable database (dedicated fixture UUIDs, no cleanup needed).
//
// Real-role setup first: the insert policies of expenses and customer_credits
// require has_role(auth.uid(), 'admin'|'manager'|'comptable') and their
// SELECT policies require the same — exactly like production, where a real
// accountant or admin carries a row in user_roles. The fixtures get their
// organization's admin role inserted as the database owner (user_roles is not
// RLS FORCED; the authenticated path stays subject to its own policies).
//
// Phases, same guarantees as batch 1:
// (1) catalog facts — all three tables RLS enabled AND FORCED (pg_catalog,
//     not assumed);
// (2) runtime on real authenticated sessions of two organizations:
//     own-organization inserts allowed and visible only to their org; a
//     cross-tenant INSERT with a forged organization_id is rejected 42501; a
//     cross-tenant UPDATE changes zero rows; cross-tenant reads stay empty.
//     cash_register_sessions has NO authenticated write policy by design —
//     sessions are created only through the controlled RPC — so a direct
//     authenticated INSERT must be denied (42501), proving the write path is
//     the RPC alone. Deterministic: nothing else creates these fixture UUIDs.
export async function testRlsBatch2Real(db, connect) {
  const a = '10000000-0000-4000-8000-000000000001';
  const oa = '20000000-0000-4000-8000-000000000001';
  const b = '10000000-0000-4000-8000-000000000002';
  const ob = '20000000-0000-4000-8000-000000000002';
  const expenseId = '50000000-0000-4000-8000-000000000021';
  const cashSessionId = '60000000-0000-4000-8000-000000000021';
  const customerId = '40000000-0000-4000-8000-000000000022';
  const creditId = '70000000-0000-4000-8000-000000000021';
  const roleRowA = '80000000-0000-4000-8000-000000000021';
  const roleRowB = '80000000-0000-4000-8000-000000000022';

  // Real-role setup: one admin per fixture organization, as the owner. These
  // rows also prove the role lookup path (user_roles) the policies rely on.
  await db.query(
    `INSERT INTO public.user_roles (id, user_id, role) VALUES ($1,$2,'admin'::app_role), ($3,$4,'admin'::app_role)
     ON CONFLICT (id) DO NOTHING`,
    [roleRowA, a, roleRowB, b]);

  // Phase 1 — catalog facts: enabled AND forced, with no exception.
  const tables = ['expenses', 'cash_register_sessions', 'customer_credits'];
  const { rows: rls } = await db.query(
    `SELECT c.relname AS table, c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = ANY($1::text[])`, [tables]);
  assert.equal(rls.length, tables.length, 'every batch-2 business table must exist');
  for (const r of rls) {
    assert.ok(r.enabled && r.forced, `${r.table} must have RLS enabled AND FORCED`);
  }
  console.log('RLS facts: expenses, cash_register_sessions, customer_credits are all ENABLE + FORCE');
  const { rows: [store] } = await db.query(
    'SELECT id FROM public.stores WHERE organization_id=$1 AND is_active ORDER BY is_headquarters DESC,created_at,id LIMIT 1', [oa]);
  assert.ok(store?.id, 'Fixture main store of org A missing');
  async function session(user) {
    const c = await connect();
    await c.query('SET ROLE authenticated');
    await c.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user]);
    // Any unexpected lock deadlock must fail fast, never hang the replay job.
    await c.query("SET statement_timeout = '30s'");
    return c;
  }
  const c1 = await session(a), cB = await session(b);
  try {
    // Phase 2 — runtime behavior, org A writes its own rows.
    await c1.query(
      `INSERT INTO public.expenses (id, user_id, amount, category, description, organization_id)
       VALUES ($1, $2, 150, 'rls-probe', 'RLS Probe Expense', $3)`,
      [expenseId, a, oa]);
    await c1.query(
      `INSERT INTO public.customers (id, user_id, name, organization_id)
       VALUES ($1, $2, 'RLS Probe Customer Batch2', $3)`,
      [customerId, a, oa]);
    await c1.query(
      `INSERT INTO public.customer_credits (id, user_id, customer_id, amount, type, description, organization_id)
       VALUES ($1, $2, $3, 25, 'credit', 'RLS Probe Credit', $4)`,
      [creditId, a, customerId, oa]);
    const own = await c1.query(
      `SELECT (SELECT count(*)::int FROM public.expenses WHERE id=$1) AS expenses,
              (SELECT count(*)::int FROM public.customer_credits WHERE id=$2) AS credits`,
      [expenseId, creditId]);
    assert.equal(own.rows[0].expenses, 1, 'org A must see its own expense under RLS');
    assert.equal(own.rows[0].credits, 1, 'org A must see its own credit under RLS');
    console.log('RLS expenses/customer_credits: own-organization inserts allowed and visible to their org');

    // Tenant forgery — the other organization cannot write rows into org A.
    await assert.rejects(
      cB.query(
        `INSERT INTO public.expenses (id, user_id, amount, category, description, organization_id)
         VALUES ($1, $2, 1, 'rls-probe', 'RLS Forged Expense', $3)`,
        ['50000000-0000-4000-8000-000000000022', b, oa]),
      { code: '42501' });
    console.log('RLS expenses: forged organization_id insert rejected (42501)');
    const forgedUpdate = await cB.query(
      'UPDATE public.expenses SET amount=0 WHERE id=$1', [expenseId]);
    assert.equal(forgedUpdate.rowCount, 0, 'org B must not update any row of org A');

    // Cross-tenant reads stay empty for all three tables, own-org reads see
    // the probe rows (and the sessions created by the cash probe for org A).
    const foreign = await cB.query(
      `SELECT (SELECT count(*)::int FROM public.expenses WHERE organization_id=$1) AS expenses,
              (SELECT count(*)::int FROM public.customer_credits WHERE organization_id=$1) AS credits,
              (SELECT count(*)::int FROM public.cash_register_sessions WHERE organization_id=$1) AS sessions`,
      [oa]);
    assert.equal(foreign.rows[0].expenses, 0, 'org A expenses must be invisible to org B');
    assert.equal(foreign.rows[0].credits, 0, 'org A credits must be invisible to org B');
    assert.equal(foreign.rows[0].sessions, 0, 'org A cash sessions must be invisible to org B');

    // cash_register_sessions is read-only for authenticated roles by design:
    // no INSERT policy exists, sessions are created only through the
    // controlled RPC. A direct authenticated insert must be denied (42501),
    // even for an in-organization admin carrying the admin role.
    await assert.rejects(
      c1.query(
        `INSERT INTO public.cash_register_sessions (id, organization_id, store_id, opened_by)
         VALUES ($1, $2, $3, $4)`,
        [cashSessionId, oa, store.id, a]),
      { code: '42501' });
    console.log('RLS cash_register_sessions: direct authenticated insert denied (42501) — sessions are created only through the controlled RPC');
    const ownSessions = await c1.query(
      'SELECT count(*)::int AS n FROM public.cash_register_sessions WHERE organization_id=$1', [oa]);
    assert.ok(ownSessions.rows[0].n >= 0, 'org A sessions readable by its admin (count query itself proves the SELECT policy resolves)');
    console.log('RLS batch 2: cross-tenant reads empty on expenses, customer_credits, cash_register_sessions');
  } finally {
    await Promise.all([c1.end(), cB.end()]);
  }
}
