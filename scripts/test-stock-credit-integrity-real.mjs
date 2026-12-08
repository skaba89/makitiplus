import assert from 'node:assert/strict';

// Runs on the disposable migrated database, after the credit fixtures exist.
// Proves that (1) every manual stock adjustment leaves a movement whose
// previous/new/delta are arithmetically exact, and (2) two simultaneous credit
// payments can never both be accepted against the same outstanding balance.
export async function testStockCreditIntegrityReal(db, connect) {
  const a = '10000000-0000-4000-8000-000000000001';
  const oa = '20000000-0000-4000-8000-000000000001';
  const ob = '20000000-0000-4000-8000-000000000002';
  const product = 'a1000000-0000-4000-8000-000000000001';
  const foreignProduct = 'a1000000-0000-4000-8000-000000000002';
  const customer = 'a2000000-0000-4000-8000-000000000001';

  await db.query(
    `INSERT INTO public.products (id, user_id, organization_id, name, price, stock_quantity)
     VALUES ($1,$3,$4,'Integrity Product',1000,10), ($2,$3,$5,'Integrity Foreign Product',1000,10)`,
    [product, foreignProduct, a, oa, ob]);
  await db.query(
    `INSERT INTO public.customers (id, user_id, name, organization_id, total_credit)
     VALUES ($1,$2,'Integrity Customer',$3,100)`, [customer, a, oa]);

  async function session() {
    const c = await connect();
    await c.query('SET ROLE authenticated');
    await c.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [a]);
    await c.query("SET statement_timeout = '30s'");
    return c;
  }
  const adjust = async (c, type, quantity, reason) => {
    const { rows: [r] } = await c.query('SELECT * FROM public.adjust_product_stock($1,$2,$3,$4)', [product, type, quantity, reason]);
    const { rows: [m] } = await db.query(
      'SELECT quantity, previous_quantity, new_quantity FROM public.stock_movements WHERE product_id=$1 AND reason=$2', [product, reason]);
    return { r, m };
  };
  const c1 = await session(), c2 = await session();
  try {
    // [type, quantity, expected previous, expected new]
    for (const [type, qty, previous, next] of [
      ['adjustment', 7, 10, 7], // counted below the theoretical stock
      ['adjustment', 25, 7, 25], // counted above
      ['restock', 5, 25, 30],
      ['loss', 4, 30, 26],
      ['loss', 100, 26, 0], // clamped: the ledger must carry the real 26, not 100
    ]) {
      const { r, m } = await adjust(c1, type, qty, `integrity-${type}-${qty}`);
      assert.deepEqual(
        { previous: r.previous_quantity, next: r.new_quantity }, { previous, next }, `${type} ${qty}: RPC result`);
      assert.deepEqual(
        { previous: m.previous_quantity, next: m.new_quantity, delta: m.quantity },
        { previous, next, delta: next - previous }, `${type} ${qty}: ledger`);
    }
    const { rows: [sum] } = await db.query(
      'SELECT sum(quantity)::int AS delta FROM public.stock_movements WHERE product_id=$1', [product]);
    assert.equal(10 + sum.delta, 0, 'opening stock + sum of movements must equal the stock on hand');
    await assert.rejects(
      c1.query("SELECT * FROM public.adjust_product_stock($1,'loss',1,'x')", [foreignProduct]),
      /hors de votre organisation/);

    // Concurrent stock receipts must serialize and preserve both quantities.
    await Promise.all([
      c1.query("SELECT * FROM public.adjust_product_stock($1,'restock',11,'concurrent-receipt-a')", [product]),
      c2.query("SELECT * FROM public.adjust_product_stock($1,'restock',17,'concurrent-receipt-b')", [product]),
    ]);
    const { rows: [stock] } = await db.query("SELECT stock_quantity FROM public.products WHERE id=$1", [product]);
    assert.equal(stock.stock_quantity, 28);
    const { rows: receipts } = await db.query(
      "SELECT previous_quantity,new_quantity,quantity FROM public.stock_movements WHERE product_id=$1 AND reason IN ('concurrent-receipt-a','concurrent-receipt-b') ORDER BY previous_quantity", [product]);
    assert.equal(receipts.length, 2);
    assert.equal(receipts[0].previous_quantity, 0);
    assert.equal(receipts[0].new_quantity, receipts[1].previous_quantity);
    assert.equal(receipts[1].new_quantity, 28);
    assert.equal(receipts.reduce((total,row)=>total+row.quantity,0),28);
    const zero = await adjust(c1, 'adjustment', 0, 'physical-count-zero');
    assert.deepEqual({previous:zero.m.previous_quantity,next:zero.m.new_quantity,delta:zero.m.quantity},{previous:28,next:0,delta:-28});

    // Two sessions each pay 80 on a 100 balance, with an observed lock wait.
    await c1.query('BEGIN');
    await c1.query("SELECT public.process_credit_payment($1,80,'integrity-1')", [customer]);
    const { rows: [{ pid }] } = await c2.query('SELECT pg_backend_pid() AS pid');
    const second = c2.query("SELECT public.process_credit_payment($1,80,'integrity-2')", [customer])
      .then(() => null, (e) => e);
    for (let i = 0; ; i++) {
      const { rows: [w] } = await db.query('SELECT wait_event_type AS t FROM pg_stat_activity WHERE pid=$1', [pid]);
      if (w?.t === 'Lock') break;
      assert.ok(i < 200, 'the second payment must wait for the first');
      await new Promise((r) => setTimeout(r, 25));
    }
    await c1.query('COMMIT');
    const refused = await second;
    assert.match(String(refused?.message), /Crédit insuffisant/, 'the second payment must be refused, not clamped to zero');
    const { rows: [state] } = await db.query(
      `SELECT total_credit::numeric AS balance,
              (SELECT coalesce(sum(amount),0) FROM public.customer_credits WHERE customer_id=$1 AND type='payment')::numeric AS paid
         FROM public.customers WHERE id=$1`, [customer]);
    assert.deepEqual([Number(state.balance), Number(state.paid)], [20, 80], 'balance and ledger must agree');
    await c2.query("SELECT public.process_credit_payment($1,20,'integrity-3')", [customer]);
    await assert.rejects(c1.query("SELECT public.process_credit_payment($1,1,'x')", [customer]), /Crédit insuffisant/);
    await assert.rejects(c1.query("SELECT public.process_credit_payment($1,0,'x')", [customer]), /supérieur à 0/);
  } finally {
    await Promise.all([c1.end(), c2.end()]);
  }
  console.log('Stock ledger: adjustment/restock/loss previous, new and delta exact (clamped loss included)');
  console.log('Credit payments: concurrent overpayment refused, balance equals ledger');
}
