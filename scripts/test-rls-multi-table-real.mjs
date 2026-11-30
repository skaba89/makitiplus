import assert from 'node:assert/strict';

// Called only after the supervision suite succeeds, on the same disposable
// migrated database. This suite extends the native RLS coverage beyond the
// supervision snapshot table (proven by the MKP-004 probe) to the critical
// business tables the audit flagged as not exercised by the current races:
// products, customers, sales, sale_items, stock_movements. Two phases:
// (1) catalog facts — every critical table is both RLS enabled and FORCED
// (owner sessions included), proven from pg_catalog, not assumed;
// (2) runtime behavior on real authenticated sessions of two organizations:
// a cross-tenant INSERT carrying a forged organization_id is rejected 42501,
// a cross-tenant UPDATE changes zero rows, rows of org A are invisible to
// org B (including the sales and their line items created by the cash
// probe), and the legitimate own-organization write stays visible only to
// its org. Deterministic: dedicated fixture UUIDs are cleaned before use
// (the replay connection bypasses RLS as superuser, by design of the
// disposable database — the sessions under test never do).
export async function testRlsMultiTableReal(db, connect) {
  const a = '10000000-0000-4000-8000-000000000001';
  const oa = '20000000-0000-4000-8000-000000000001';
  const b = '10000000-0000-4000-8000-000000000002';
  const ob = '20000000-0000-4000-8000-000000000002';
  const productId = '30000000-0000-4000-8000-000000000021';
  const customerId = '40000000-0000-4000-8000-000000000021';
  // Phase 1 — catalog facts: enabled AND forced, with no exception.
  const tables = ['products', 'customers', 'sales', 'sale_items', 'stock_movements'];
  const { rows: rls } = await db.query(
    `SELECT c.relname AS table, c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = ANY($1::text[])`, [tables]);
  assert.equal(rls.length, tables.length, 'every critical business table must exist');
  for (const r of rls) {
    assert.ok(r.enabled && r.forced, `${r.table} must have RLS enabled AND FORCED`);
  }
  console.log('RLS facts: products, customers, sales, sale_items, stock_movements are all ENABLE + FORCE');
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
    // Phase 2 — runtime behavior. Dedicated fixtures, cleaned beforehand.
    await db.query('DELETE FROM public.products WHERE id=$1', [productId]);
    await db.query('DELETE FROM public.customers WHERE id=$1', [customerId]);
    // Own-organization write stays allowed and visible to its own org.
    await c1.query(
      `INSERT INTO public.products (id, user_id, organization_id, store_id, name, price, stock_quantity)
       VALUES ($1, $2, $3, $4, 'RLS Probe Product', 50, 10)`,
      [productId, a, oa, store.id]);
    const own = await c1.query('SELECT count(*)::int AS n FROM public.products WHERE id=$1', [productId]);
    assert.equal(own.rows[0].n, 1, 'org A must see its own inserted product under RLS');
    console.log('RLS products: own-organization insert allowed and visible to its org');
    // Tenant forgery — the other organization cannot write rows into org A.
    await assert.rejects(
      cB.query(
        `INSERT INTO public.customers (id, user_id, name, organization_id)
         VALUES ($1, $2, 'RLS Probe Forged', $3)`, [customerId, b, oa]),
      { code: '42501' });
    console.log('RLS customers: forged organization_id insert rejected (42501)');
    // Cross-tenant UPDATE and reads: zero rows changed, zero rows returned.
    const forgedUpdate = await cB.query(
      'UPDATE public.products SET price=0 WHERE id=$1', [productId]);
    assert.equal(forgedUpdate.rowCount, 0, 'org B must not update any row of org A');
    const hidden = await cB.query('SELECT count(*)::int AS n FROM public.products WHERE id=$1', [productId]);
    assert.equal(hidden.rows[0].n, 0, 'org A product must be invisible to org B');
    const hiddenCustomers = await cB.query(
      'SELECT count(*)::int AS n FROM public.customers WHERE organization_id=$1', [oa]);
    assert.equal(hiddenCustomers.rows[0].n, 0, 'org A customers must be invisible to org B');
    console.log('RLS products/customers: cross-tenant update refused and cross-tenant reads empty');
    // The sales created by the cash probe belong to org A: its own session
    // sees them, org B sees none — direct table reads (not the RPC paths)
    // are the exact surface the audit asked to cover beyond the RPCs.
    const ownSales = await c1.query(
      `SELECT (SELECT count(*)::int FROM public.sales WHERE organization_id=$1) AS sales,
              (SELECT count(*)::int FROM public.sale_items i JOIN public.sales s ON s.id = i.sale_id WHERE s.organization_id=$1) AS items,
              (SELECT count(*)::int FROM public.stock_movements m JOIN public.products p ON p.id = m.product_id WHERE p.organization_id=$1) AS movements`,
      [oa]);
    assert.ok(ownSales.rows[0].sales >= 1, 'org A must see its own sales under RLS');
    assert.ok(ownSales.rows[0].items >= 1, 'org A must see its own sale items under RLS');
    const foreign = await cB.query(
      `SELECT (SELECT count(*)::int FROM public.sales WHERE organization_id=$1) AS sales,
              (SELECT count(*)::int FROM public.sale_items i JOIN public.sales s ON s.id = i.sale_id WHERE s.organization_id=$1) AS items,
              (SELECT count(*)::int FROM public.stock_movements m JOIN public.products p ON p.id = m.product_id WHERE p.organization_id=$1) AS movements`,
      [oa]);
    assert.equal(foreign.rows[0].sales, 0, 'org A sales must be invisible to org B');
    assert.equal(foreign.rows[0].items, 0, 'org A sale items must be invisible to org B');
    assert.equal(foreign.rows[0].movements, 0, 'org A stock movements must be invisible to org B');
    console.log('RLS sales/sale_items/stock_movements: cash-probe rows visible to org A only (cross-tenant reads empty)');
  } finally {
    await Promise.all([c1.end(), cB.end()]);
  }
}
