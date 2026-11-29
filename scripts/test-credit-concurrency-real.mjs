import assert from 'node:assert/strict';

// Called only after the replay and credit transaction suites succeed, on the
// same disposable migrated database. The orchestrated BEGIN/COMMIT test in
// test-postgres-credit.mjs proves the lock dependency; this suite submits real
// unorchestrated races (two authenticated sessions firing at the same time,
// like a double-click on two devices) and asserts the deterministic end state:
// exactly one sale/ledger line/decrement per number, an exact credit balance
// under concurrent appends, and no oversell when the stock reaches zero.
export async function testCreditConcurrencyReal(db, connect) {
  const a = '10000000-0000-4000-8000-000000000001';
  const oa = '20000000-0000-4000-8000-000000000001';
  const pa = '30000000-0000-4000-8000-000000000011';
  const pb = '30000000-0000-4000-8000-000000000012';
  const pc = '30000000-0000-4000-8000-000000000013';
  const { rows: [store] } = await db.query(
    'SELECT id FROM public.stores WHERE organization_id=$1 AND is_active ORDER BY is_headquarters DESC,created_at,id LIMIT 1', [oa]);
  assert.ok(store?.id, 'Fixture main store missing');
  await db.query(
    "INSERT INTO public.products(id,user_id,organization_id,store_id,name,price,stock_quantity) VALUES ($1,$2,$3,$4,'Race A',100,20),($5,$2,$3,$4,'Race B',100,20),($6,$2,$3,$4,'Race C',100,1)",
    [pa, a, oa, store.id, pb, pc]);
  await db.query(
    "INSERT INTO public.customers(user_id,organization_id,name,phone,updated_at) VALUES ($1,$2,'Race Client','RACE-1','2000-01-01')",
    [a, oa]);
  async function session(user) {
    const c = await connect();
    await c.query('SET ROLE authenticated');
    await c.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user]);
    // Any unexpected lock deadlock must fail fast, never hang the replay job.
    await c.query("SET statement_timeout = '30s'");
    return c;
  }
  const c1 = await session(a), c2 = await session(a);
  const sale = (c, number, product) => c.query(
    `SELECT public.create_credit_sale_atomic($1,$2,$2,$3::jsonb,p_customer_name=>$4,p_customer_phone=>$5) AS id`,
    [number, 100, JSON.stringify([{ product_id: product, product_name: 'Fixture', quantity: 1, unit_price: 100, total_price: 100 }]), 'Race Client', 'RACE-1']);
  async function state(product) {
    const { rows: [r] } = await db.query(
      `SELECT (SELECT stock_quantity FROM public.products WHERE id=$1) AS stock,
        (SELECT total_credit::int FROM public.customers WHERE organization_id=$2 AND phone='RACE-1') AS balance`,
      [product, oa]);
    return r;
  }
  const salesCount = async (numbers) => (await db.query(
    'SELECT count(*)::int AS sales FROM public.sales WHERE organization_id=$1 AND sale_number = ANY($2::text[])',
    [oa, numbers])).rows[0].sales;
  try {
    // Race 1 — two simultaneous submissions of the same sale number. The
    // unique constraint serializes the inserts; whatever the interleaving,
    // the end state is one sale, one ledger line, one stock decrement and
    // both callers observe the same id (or the loser is cleanly rejected).
    const race1 = await Promise.allSettled([sale(c1, 'SQL-RACE-1', pa), sale(c2, 'SQL-RACE-1', pa)]);
    const won1 = race1.filter(p => p.status === 'fulfilled');
    const lost1 = race1.filter(p => p.status === 'rejected');
    assert.ok(won1.length >= 1, 'at least one submission must win the race');
    assert.ok(lost1.length <= 1, 'at most one submission may lose the race');
    if (won1.length === 2) {
      assert.equal(won1[0].value.rows[0].id, won1[1].value.rows[0].id,
        'a double submission must resolve to the same sale id, never duplicate');
    } else {
      assert.equal(lost1[0].reason.code, '23505',
        'the losing submission must be rejected as a duplicate, never partially applied');
    }
    assert.deepEqual(await state(pa), { stock: 19, balance: 100 });
    assert.deepEqual((await db.query(
      `SELECT (SELECT count(*)::int AS sales FROM public.sales WHERE organization_id=$1 AND sale_number='SQL-RACE-1') AS sales,
        (SELECT count(*)::int AS credits FROM public.customer_credits WHERE organization_id=$1 AND sale_number='SQL-RACE-1' AND type='credit') AS credits`,
      [oa])).rows[0], { sales: 1, credits: 1 });
    console.log('Race 1: unorchestrated double submission kept one sale, one ledger line, one decrement');
    // Race 2 — two simultaneous distinct credit sales for the same customer
    // and the same product. The customer row lock must keep total_credit at
    // the exact sum (no lost update) and both stock decrements must apply.
    const race2 = await Promise.allSettled([sale(c1, 'SQL-RACE-2', pa), sale(c2, 'SQL-RACE-3', pa)]);
    for (const p of race2) if (p.status === 'rejected') throw p.reason;
    assert.deepEqual(await state(pa), { stock: 18, balance: 300 });
    assert.equal((await db.query(
      "SELECT count(*)::int AS credits FROM public.customer_credits WHERE organization_id=$1 AND sale_number IN ('SQL-RACE-2','SQL-RACE-3') AND type='credit'",
      [oa])).rows[0].credits, 2);
    console.log('Race 2: concurrent credit appends kept the exact balance and both stock decrements');
    // Race 3 — two simultaneous sales racing for the last unit of stock. The
    // conditional UPDATE (stock_quantity >= quantity) must sell exactly once
    // and never let the stock go negative.
    const race3 = await Promise.allSettled([sale(c1, 'SQL-RACE-4', pc), sale(c2, 'SQL-RACE-5', pc)]);
    const won3 = race3.filter(p => p.status === 'fulfilled');
    const lost3 = race3.filter(p => p.status === 'rejected');
    assert.equal(won3.length, 1, 'stock=1 must sell exactly once under a real race');
    assert.equal(lost3.length, 1, 'the other submission must fail');
    assert.match(lost3[0].reason.message, /Stock insuffisant/i);
    assert.deepEqual(await state(pc), { stock: 0, balance: 400 });
    assert.equal(await salesCount(['SQL-RACE-4', 'SQL-RACE-5']), 1);
    console.log('Race 3: stock=1 sold exactly once, no oversell, balance still exact');
  } finally {
    await Promise.all([c1.end(), c2.end()]);
  }
}
