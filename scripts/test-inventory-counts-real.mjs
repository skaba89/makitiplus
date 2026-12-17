import assert from 'node:assert/strict';

// R90-09 — runs after the security-hardening probe, on the same disposable
// migrated database (fixture users a/b are admins of organizations oa/ob,
// with profiles). Executes migration 20261218100000 for real:
//   (1) catalog: both tables RLS ENABLE + FORCE; authenticated can only
//       SELECT them; the internal helpers are not executable by clients;
//   (2) runtime on real authenticated sessions:
//       - a full count lists every active product of the store; a second
//         open count on the same store is refused (23505);
//       - another organization cannot start, record, complete or read (42501
//         / zero rows), and a 'vendeur' of the same organization cannot either;
//       - invalid counted quantities (-1, 1.5, 1e3) are refused (22P02);
//       - a sale made AFTER a shelf was counted is preserved: the delta
//         counted - expected is applied to the current stock, never an
//         absolute overwrite; a stock_movements row is written per change;
//       - completing twice is refused and moves nothing;
//       - the explicit 'zero' policy zeroes uncounted lines only;
//       - cancelling moves nothing.
export async function testInventoryCountsReal(db, connect) {
  const a = '10000000-0000-4000-8000-000000000001';
  const oa = '20000000-0000-4000-8000-000000000001';
  const b = '10000000-0000-4000-8000-000000000002';
  const seller = '10000000-0000-4000-8000-000000000091';
  const store = '95000000-0000-4000-8000-000000000091';
  const p1 = '96000000-0000-4000-8000-000000000091';
  const p2 = '96000000-0000-4000-8000-000000000092';
  const p3 = '96000000-0000-4000-8000-000000000093';

  // Phase 1 — catalog facts.
  const { rows: rls } = await db.query(
    `SELECT c.relname AS t, c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced,
            has_table_privilege('authenticated', c.oid, 'SELECT') AS sel,
            has_table_privilege('authenticated', c.oid, 'INSERT,UPDATE,DELETE') AS write,
            has_table_privilege('anon', c.oid, 'SELECT') AS anon_sel
       FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace
        AND c.relname IN ('inventory_counts','inventory_count_lines') ORDER BY 1`);
  assert.equal(rls.length, 2, 'both inventory tables must exist');
  for (const r of rls) {
    assert.ok(r.enabled && r.forced, `${r.t} must be RLS ENABLE + FORCE`);
    assert.deepEqual([r.sel, r.write, r.anon_sel], [true, false, false], `${r.t}: authenticated read-only, anon none`);
  }
  for (const sig of ['public.inventory_count_guard()', 'public.inventory_count_quantity(text)']) {
    const { rows: [r] } = await db.query(
      `SELECT has_function_privilege('authenticated', to_regprocedure($1), 'EXECUTE') AS x`, [sig]);
    assert.equal(r.x, false, `${sig} must not be executable by authenticated`);
  }
  console.log('Inventory facts: both tables ENABLE + FORCE, read-only for authenticated; helpers internal');

  // Fixtures (owner, bypasses RLS): a dedicated store of org A, three
  // products, and a seller of org A without a management role.
  await db.query(
    `INSERT INTO public.stores (id, organization_id, name, slug) VALUES ($1,$2,'Inventory Probe Store','inv-probe-store')
     ON CONFLICT DO NOTHING`, [store, oa]);
  await db.query(
    `INSERT INTO public.products (id, user_id, organization_id, store_id, name, price, cost_price, stock_quantity, is_active)
     VALUES ($1,$4,$5,$6,'Inv Probe Riz',1500,1000,10,true),
            ($2,$4,$5,$6,'Inv Probe Huile',2500,2000,5,true),
            ($3,$4,$5,$6,'Inv Probe Archivé',100,50,7,false)
     ON CONFLICT DO NOTHING`, [p1, p2, p3, a, oa, store]);
  await db.query(
    `INSERT INTO public.profiles (id, user_id, business_name, owner_name, organization_id)
     VALUES ($1,$1,'Inventory Probe Seller','Seller',$2) ON CONFLICT DO NOTHING`, [seller, oa]);
  await db.query(
    `INSERT INTO public.user_roles (user_id, role) VALUES ($1,'vendeur'::app_role) ON CONFLICT DO NOTHING`, [seller]);

  async function session(user) {
    const c = await connect();
    await c.query('SET ROLE authenticated');
    await c.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user]);
    await c.query("SET statement_timeout = '30s'");
    return c;
  }
  const stock = async id => (await db.query('SELECT stock_quantity AS q FROM public.products WHERE id=$1', [id])).rows[0].q;
  const movements = async countId => (await db.query(
    `SELECT m.product_id, m.quantity, m.previous_quantity, m.new_quantity
       FROM public.stock_movements m JOIN public.inventory_counts c ON m.reason = 'Inventaire ' || c.count_number
      WHERE c.id = $1 AND m.type = 'inventory_count' AND m.organization_id = c.organization_id
      ORDER BY m.product_id`, [countId])).rows;

  const cA = await session(a), cB = await session(b), cS = await session(seller);
  try {
    // Full count: active products only.
    const { rows: [{ id: full }] } = await cA.query(
      `SELECT public.start_inventory_count($1,'full',NULL,true,'Probe full') AS id`, [store]);
    const { rows: lines } = await cA.query(
      `SELECT product_id, snapshot_quantity FROM public.inventory_count_lines WHERE count_id=$1 ORDER BY product_id`, [full]);
    assert.deepEqual(lines.map(l => [l.product_id, l.snapshot_quantity]), [[p1, 10], [p2, 5]], 'full count = active products');
    const { rows: [hdr] } = await cA.query(`SELECT count_number, status, blind FROM public.inventory_counts WHERE id=$1`, [full]);
    assert.match(hdr.count_number, /^INV-\d{6}$/);
    assert.deepEqual([hdr.status, hdr.blind], ['in_progress', true]);

    await assert.rejects(cA.query(`SELECT public.start_inventory_count($1,'full')`, [store]),
      e => e.code === '23505', 'second open count on the same store must be refused');

    // Tenant and role isolation.
    await assert.rejects(cB.query(`SELECT public.start_inventory_count($1,'full')`, [store]),
      e => e.code === '42501', 'org B must not start a count on an org-A store');
    await assert.rejects(cB.query(`SELECT public.record_inventory_count($1,$2::jsonb)`,
      [full, JSON.stringify([{ product_id: p1, counted_quantity: 0 }])]),
      e => e.code === '42501', 'org B must not record on an org-A count');
    await assert.rejects(cB.query(`SELECT public.complete_inventory_count($1,'zero')`, [full]),
      e => e.code === '42501', 'org B must not complete an org-A count');
    await assert.rejects(cS.query(`SELECT public.record_inventory_count($1,$2::jsonb)`,
      [full, JSON.stringify([{ product_id: p1, counted_quantity: 0 }])]),
      e => e.code === '42501', 'a vendeur must not record counts');
    const { rows: leakB } = await cB.query(`SELECT id FROM public.inventory_count_lines WHERE count_id=$1`, [full]);
    const { rows: leakS } = await cS.query(`SELECT id FROM public.inventory_counts WHERE id=$1`, [full]);
    assert.deepEqual([leakB.length, leakS.length], [0, 0], 'no read outside the organization or without a management role');
    await assert.rejects(cA.query(`INSERT INTO public.inventory_counts (organization_id, store_id, count_number, scope, created_by)
      VALUES ($1,$2,'INV-FORGED','full',$3)`, [oa, store, a]), e => e.code === '42501', 'direct insert must be refused');

    // Strict quantities.
    for (const bad of ['-1', '1.5', '1e3', 'abc']) {
      await assert.rejects(cA.query(`SELECT public.record_inventory_count($1,$2::jsonb)`,
        [full, JSON.stringify([{ product_id: p1, counted_quantity: bad }])]),
        e => e.code === '22P02', `counted quantity ${bad} must be refused`);
    }
    await assert.rejects(cA.query(`SELECT public.record_inventory_count($1,$2::jsonb)`,
      [full, JSON.stringify([{ product_id: p3, counted_quantity: 1 }])]),
      e => e.code === '22023', 'a product outside the count must be refused');

    // Count p1 = 8 while the system says 10; then a sale of 1 happens.
    const { rows: [{ n }] } = await cA.query(`SELECT public.record_inventory_count($1,$2::jsonb) AS n`,
      [full, JSON.stringify([{ product_id: p1, counted_quantity: '8' }])]);
    assert.equal(n, 1);
    await db.query(`UPDATE public.products SET stock_quantity = stock_quantity - 1 WHERE id=$1`, [p1]);
    assert.equal(await stock(p1), 9);

    const { rows: [{ r: summary }] } = await cA.query(`SELECT public.complete_inventory_count($1,'keep') AS r`, [full]);
    assert.equal(await stock(p1), 7, 'counted 8 - expected 10 applied to current 9 keeps the later sale');
    assert.equal(await stock(p2), 5, 'uncounted line kept as is');
    assert.deepEqual([summary.adjusted_lines, summary.variance_quantity, Number(summary.variance_value)], [1, -2, -2000]);
    assert.deepEqual(await movements(full), [{ product_id: p1, quantity: -2, previous_quantity: 9, new_quantity: 7 }]);

    await assert.rejects(cA.query(`SELECT public.complete_inventory_count($1,'keep')`, [full]),
      e => e.code === '22023', 'completing twice must be refused');
    assert.deepEqual([await stock(p1), (await movements(full)).length], [7, 1], 'second completion moves nothing');

    // Partial count with explicit zeroing of uncounted lines.
    const { rows: [{ id: partial }] } = await cA.query(
      `SELECT public.start_inventory_count($1,'partial',$2::uuid[]) AS id`, [store, [p1, p2]]);
    await cA.query(`SELECT public.record_inventory_count($1,$2::jsonb)`,
      [partial, JSON.stringify([{ product_id: p1, counted_quantity: 7 }])]);
    await cA.query(`SELECT public.complete_inventory_count($1,'zero')`, [partial]);
    assert.deepEqual([await stock(p1), await stock(p2)], [7, 0], 'zero policy zeroes uncounted lines only');
    assert.deepEqual((await movements(partial)).map(m => [m.product_id, m.quantity]), [[p2, -5]]);

    // A partial count cannot reach another store's product.
    await assert.rejects(cA.query(`SELECT public.start_inventory_count($1,'partial',$2::uuid[])`,
      [store, ['9c000000-0000-4000-8000-000000000001']]), e => e.code === '42501');

    // Cancel moves nothing.
    const { rows: [{ id: cancelled }] } = await cA.query(`SELECT public.start_inventory_count($1,'full') AS id`, [store]);
    await cA.query(`SELECT public.record_inventory_count($1,$2::jsonb)`,
      [cancelled, JSON.stringify([{ product_id: p1, counted_quantity: 100 }])]);
    await cA.query(`SELECT public.cancel_inventory_count($1,'Probe cancel')`, [cancelled]);
    assert.equal(await stock(p1), 7, 'cancel must not move stock');
    assert.equal((await movements(cancelled)).length, 0);
    await assert.rejects(cA.query(`SELECT public.complete_inventory_count($1,'keep')`, [cancelled]), e => e.code === '22023');

    console.log('Inventory runtime: full/partial counts, delta applied to live stock (later sale kept), double completion refused, zero policy scoped, cancel inert, cross-org and vendeur refused');
  } finally {
    await cA.end().catch(() => {});
    await cB.end().catch(() => {});
    await cS.end().catch(() => {});
  }
}
