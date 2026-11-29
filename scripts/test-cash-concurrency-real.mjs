import assert from 'node:assert/strict';

// Called only after the credit concurrency suite succeeds, on the same
// disposable migrated database. The credit probe exercises create_sale_with_limit
// indirectly (create_credit_sale_atomic delegates the writes to it); this suite
// exercises the RPC directly, the way the POS does for cash/card/mobile sales:
// real unorchestrated races between two authenticated sessions. Deterministic
// end state per scenario: one sale per number, exact stock decrements, no
// oversell on the last unit. Stock arithmetic is stated per race:
// 20 -1 (race 1) -2 (race 2) = 17; dedicated fixture 1 -1 (race 3) = 0.
export async function testCashConcurrencyReal(db, connect) {
  const a = '10000000-0000-4000-8000-000000000001';
  const oa = '20000000-0000-4000-8000-000000000001';
  const pa = '30000000-0000-4000-8000-000000000014';
  const pb = '30000000-0000-4000-8000-000000000015';
  const pc = '30000000-0000-4000-8000-000000000016';
  const { rows: [store] } = await db.query(
    'SELECT id FROM public.stores WHERE organization_id=$1 AND is_active ORDER BY is_headquarters DESC,created_at,id LIMIT 1', [oa]);
  assert.ok(store?.id, 'Fixture main store missing');
  await db.query(
    "INSERT INTO public.products(id,user_id,organization_id,store_id,name,price,stock_quantity) VALUES ($1,$2,$3,$4,'Cash Race A',100,20),($5,$2,$3,$4,'Cash Race B',100,20),($6,$2,$3,$4,'Cash Race C',100,1)",
    [pa, a, oa, store.id, pb, pc]);
  async function session(user) {
    const c = await connect();
    await c.query('SET ROLE authenticated');
    await c.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user]);
    // Any unexpected lock deadlock must fail fast, never hang the replay job.
    await c.query("SET statement_timeout = '30s'");
    return c;
  }
  const c1 = await session(a), c2 = await session(a);
  // Same positional call the existing credit suite uses for cash sales.
  const cashSale = (c, number, product) => c.query(
    `SELECT public.create_sale_with_limit($1,100,100,$2::jsonb) AS id`,
    [number, JSON.stringify([{ product_id: product, product_name: 'Fixture', quantity: 1, unit_price: 100, total_price: 100 }])]);
  async function stockOf(product) {
    const { rows: [r] } = await db.query(
      'SELECT stock_quantity AS stock FROM public.products WHERE id=$1', [product]);
    return r;
  }
  const salesState = async (numbers) => (await db.query(
    `SELECT (SELECT count(*)::int FROM public.sales WHERE organization_id=$1 AND sale_number = ANY($2::text[])) AS sales,
       (SELECT count(*)::int FROM public.sale_items i JOIN public.sales s ON s.id=i.sale_id WHERE s.organization_id=$1 AND s.sale_number = ANY($2::text[])) AS items`,
    [oa, numbers])).rows[0];
  try {
    // Race 1 — two simultaneous cash submissions of the same sale number.
    // The unique constraint serializes the inserts: one sale, one ledger
    // line, one decrement, whoever the interleaving.
    const race1 = await Promise.allSettled([cashSale(c1, 'SQL-RACE-CASH-1', pa), cashSale(c2, 'SQL-RACE-CASH-1', pa)]);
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
    assert.deepEqual(await stockOf(pa), { stock: 19 });
    assert.deepEqual(await salesState(['SQL-RACE-CASH-1']), { sales: 1, items: 1 });
    console.log('Cash race 1: unorchestrated double submission kept one sale and one decrement');
    // Race 2 — two simultaneous distinct cash sales for the same product.
    // Both stock decrements must apply (row lock on the product): 20 -1 -2 = 17.
    const race2 = await Promise.allSettled([cashSale(c1, 'SQL-RACE-CASH-2', pa), cashSale(c2, 'SQL-RACE-CASH-3', pa)]);
    for (const p of race2) if (p.status === 'rejected') throw p.reason;
    assert.deepEqual(await stockOf(pa), { stock: 17 });
    assert.deepEqual(await salesState(['SQL-RACE-CASH-2', 'SQL-RACE-CASH-3']), { sales: 2, items: 2 });
    console.log('Cash race 2: concurrent distinct sales kept both exact stock decrements');
    // Race 3 — two simultaneous sales racing for the last unit of stock.
    // The conditional UPDATE must sell exactly once and never go negative.
    const race3 = await Promise.allSettled([cashSale(c1, 'SQL-RACE-CASH-4', pc), cashSale(c2, 'SQL-RACE-CASH-5', pc)]);
    const won3 = race3.filter(p => p.status === 'fulfilled');
    const lost3 = race3.filter(p => p.status === 'rejected');
    assert.equal(won3.length, 1, 'stock=1 must sell exactly once under a real race');
    assert.equal(lost3.length, 1, 'the other submission must fail');
    assert.match(lost3[0].reason.message, /Stock insuffisant/i);
    assert.deepEqual(await stockOf(pc), { stock: 0 });
    assert.equal(await salesState(['SQL-RACE-CASH-4', 'SQL-RACE-CASH-5']).then(r => r.sales), 1);
    console.log('Cash race 3: stock=1 sold exactly once, no oversell');
  } finally {
    await Promise.all([c1.end(), c2.end()]);
  }
}
