import assert from 'node:assert/strict';

// R90-09 — runs after the sale return probe, on the same disposable migrated
// database (fixture users a/b are admins of organizations oa/ob, the fixture
// accountant is 'comptable' of oa). No auth user is created: the MKP-005
// restore drill that follows requires exactly the four fixture users.
// Executes the G13 credit schedule triggers (migration 20261212130000) for
// real, through the RPCs the POS and the customer screen call:
//   (1) catalog: the three triggers are enabled; an anonymous call to the
//       payment or due-date RPC is refused by the function body;
//   (2) runtime on real authenticated sessions:
//       - a credit line records its open amount; the customer's term sets the
//         due date (sale date + term), none without a term;
//       - a credit sale that would pass the ceiling is refused (23514) and the
//         whole sale is rolled back: no sale, no stock move, no ledger line;
//       - a payment is allocated earliest due date first, undated lines last;
//       - an overpayment is refused and changes nothing;
//       - two concurrent payments larger than the remaining debt together:
//         one passes, the other waits then is refused;
//       - due dates: admin may set one, the accountant may not (42501),
//         another organization does not find the line;
//       - the open amounts always add up to the customer's balance, including
//         after a credit-sale return: the refund clears the returned sale's
//         own line first (migration 20261220110000).
export async function testCreditSchedulesReal(db, connect) {
  const a = '10000000-0000-4000-8000-000000000001';
  const oa = '20000000-0000-4000-8000-000000000001';
  const b = '10000000-0000-4000-8000-000000000002';
  const accountant = '10000000-0000-4000-8000-000000000004';
  const store = '95000000-0000-4000-8000-000000000064';
  const product = '96000000-0000-4000-8000-000000000064';
  const phone = '00000964';

  // Phase 1 — catalog facts.
  const { rows: triggers } = await db.query(
    `SELECT tgname AS name, tgenabled AS enabled FROM pg_trigger
      WHERE tgname IN ('enforce_customer_credit_ceiling','prepare_credit_schedule_insert','allocate_credit_payment')
        AND NOT tgisinternal ORDER BY tgname`);
  assert.deepEqual(triggers.map(t => [t.name, t.enabled]),
    [['allocate_credit_payment', 'O'], ['enforce_customer_credit_ceiling', 'O'], ['prepare_credit_schedule_insert', 'O']]);
  // anon keeps EXECUTE on these SECURITY DEFINER functions (default
  // privileges; inventory tracked as risk R5): the guard must be the body.
  const anon = await connect();
  try {
    await anon.query('SET ROLE anon');
    await assert.rejects(anon.query(`SELECT public.process_credit_payment('00000000-0000-4000-8000-000000000000', 1)`), /Non authentifié/);
    await assert.rejects(anon.query(`SELECT public.set_credit_due_date('00000000-0000-4000-8000-000000000000', NULL)`), /Non authentifié/);
  } finally {
    await anon.end();
  }
  console.log('Credit schedule facts: ceiling, schedule and allocation triggers enabled; anonymous calls refused by the function body');

  await db.query(
    `INSERT INTO public.stores (id, organization_id, name, slug) VALUES ($1,$2,'Credit Probe Store','credit-probe-store')
     ON CONFLICT DO NOTHING`, [store, oa]);
  await db.query(
    `INSERT INTO public.products (id, user_id, organization_id, store_id, name, price, cost_price, stock_quantity, is_active)
     VALUES ($1,$2,$3,$4,'Credit Probe Sucre',1000,700,50,true) ON CONFLICT DO NOTHING`, [product, a, oa, store]);

  async function session(user) {
    const c = await connect();
    await c.query('SET ROLE authenticated');
    await c.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user]);
    await c.query("SET statement_timeout = '30s'");
    return c;
  }
  const stock = async () => (await db.query('SELECT stock_quantity AS q FROM public.products WHERE id=$1', [product])).rows[0].q;
  const creditSale = (c, number, qty = 1) => c.query(
    `SELECT public.create_credit_sale_atomic(p_sale_number => $1, p_subtotal => $2, p_total_amount => $2,
        p_items => $3::jsonb, p_payment_method => 'credit', p_customer_name => 'Credit Probe Client',
        p_customer_phone => $4, p_store_id => $5) AS id`,
    [number, 1000 * qty, JSON.stringify([{ product_id: product, product_name: 'Credit Probe Sucre', quantity: qty, unit_price: 1000, total_price: 1000 * qty }]), phone, store])
    .then(r => r.rows[0].id);
  const pay = (c, customer, amount) => c.query('SELECT public.process_credit_payment($1,$2)', [customer, amount]);

  const ca = await session(a);
  const ca2 = await session(a); // second till of the same admin
  const cacc = await session(accountant);
  const cb = await session(b);
  try {
    const s1 = await creditSale(ca, 'CRS-1');
    const { rows: [{ customer_id: customer }] } = await db.query(
      `SELECT customer_id FROM public.customer_credits WHERE sale_id=$1 AND type='credit'`, [s1]);
    const balance = async () => Number((await db.query('SELECT total_credit FROM public.customers WHERE id=$1', [customer])).rows[0].total_credit);
    const lines = async () => (await db.query(
      `SELECT s.sale_number AS n, cc.open_amount AS open, cc.due_date::text AS due
         FROM public.customer_credits cc JOIN public.sales s ON s.id = cc.sale_id
        WHERE cc.customer_id=$1 AND cc.type='credit' ORDER BY s.sale_number`, [customer])).rows.map(r => [r.n, r.open, r.due]);
    const openSum = async () => (await lines()).reduce((t, l) => t + l[1], 0);
    assert.deepEqual(await lines(), [['CRS-1', 1000, null]]);
    assert.equal(await balance(), 1000);

    // The owner sets a 30-day term and a 2500 ceiling on the customer.
    await db.query('UPDATE public.customers SET credit_term_days = 30, credit_ceiling = 2500 WHERE id=$1', [customer]);
    const s2 = await creditSale(ca, 'CRS-2');
    const { rows: [{ due }] } = await db.query(
      `SELECT ((created_at AT TIME ZONE 'UTC')::date + 30)::text AS due FROM public.sales WHERE id=$1`, [s2]);
    assert.deepEqual(await lines(), [['CRS-1', 1000, null], ['CRS-2', 1000, due]]);
    assert.equal(await balance(), 2000);
    console.log('Credit runtime: open amount recorded on each line; the 30-day term sets the due date');

    // Ceiling: 2000 + 1000 > 2500. The whole sale is rolled back.
    const before = await stock();
    await assert.rejects(creditSale(ca, 'CRS-3'), { code: '23514' });
    assert.equal((await db.query(`SELECT count(*)::int AS n FROM public.sales WHERE organization_id=$1 AND sale_number='CRS-3'`, [oa])).rows[0].n, 0);
    assert.equal(await stock(), before);
    assert.equal(await balance(), 2000);
    assert.equal((await lines()).length, 2);
    console.log('Credit runtime: sale over the ceiling refused (23514), nothing written, stock unchanged');

    // Payment 1500: CRS-2 (dated) first, then CRS-1 (undated).
    await pay(ca, customer, 1500);
    assert.deepEqual((await lines()).map(l => l[1]), [500, 0]);
    assert.equal(await balance(), 500);
    // Overpayment: refused, nothing changes.
    await assert.rejects(pay(ca, customer, 600), /Crédit insuffisant/);
    assert.equal(await balance(), 500);
    assert.equal(await openSum(), 500);
    console.log('Credit runtime: payment allocated earliest due date first; overpayment refused');

    // Two tills take 400 each at the same time, 500 owed: one passes.
    await ca.query('BEGIN');
    await pay(ca, customer, 400);
    const pid = (await ca2.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    const second = pay(ca2, customer, 400).then(() => ({ ok: true }), error => ({ error }));
    for (let i = 0; ; i++) {
      const { rows: [w] } = await db.query('SELECT wait_event_type AS t FROM pg_stat_activity WHERE pid=$1', [pid]);
      if (w?.t === 'Lock') break;
      assert.ok(i < 200, 'second payment never waited on the customer lock');
      await new Promise(r => setTimeout(r, 25));
    }
    await ca.query('COMMIT');
    const outcome = await second;
    assert.match(String(outcome.error?.message), /Crédit insuffisant/);
    assert.equal(await balance(), 100);
    assert.equal(await openSum(), 100);
    console.log('Credit runtime: concurrent payments, one passes, the other waits then is refused; balance 100');

    // Due dates: admin moves CRS-1 earlier than any other line; the
    // accountant may not (42501); org B finds neither the line nor the customer.
    const { rows: [{ id: line1 }] } = await db.query(`SELECT id FROM public.customer_credits WHERE sale_id=$1 AND type='credit'`, [s1]);
    await ca.query('SELECT public.set_credit_due_date($1, CURRENT_DATE + 1)', [line1]);
    const { rows: [{ d1 }] } = await db.query('SELECT (CURRENT_DATE + 1)::text AS d1');
    assert.equal((await lines())[0][2], d1);
    await assert.rejects(cacc.query('SELECT public.set_credit_due_date($1, NULL)', [line1]), { code: '42501' });
    await assert.rejects(cb.query('SELECT public.set_credit_due_date($1, NULL)', [line1]), /Crédit introuvable/);
    await assert.rejects(pay(cb, customer, 100), /Crédit insuffisant ou client introuvable/);
    assert.equal((await lines())[0][2], d1);
    assert.equal(await balance(), 100);
    console.log('Credit runtime: admin sets a due date; accountant 42501; org B finds neither the line nor the customer');

    // Credit-sale return (R90-08). CRS-1 (100 open) is now due first, so a
    // payment of 1000 would take its 100; the refund of CRS-4 must clear
    // CRS-4's own line instead and leave CRS-1 untouched.
    const s4 = await creditSale(ca, 'CRS-4');
    assert.equal(await balance(), 1100);
    const { rows: [{ item }] } = await db.query('SELECT id AS item FROM public.sale_items WHERE sale_id=$1', [s4]);
    await ca.query(`SELECT public.create_sale_return($1, '99000000-0000-4000-8000-000000000064', $2::jsonb)`,
      [s4, JSON.stringify([{ sale_item_id: item, quantity: 1 }])]);
    assert.equal(await balance(), 100);
    assert.deepEqual((await lines()).map(l => [l[0], l[1]]), [['CRS-1', 100], ['CRS-2', 0], ['CRS-4', 0]],
      'the refund clears the returned sale line (migration 20261220110000)');
    assert.equal(await openSum(), await balance(), 'open amounts add up to the balance');
    console.log('Credit runtime: credit-sale return clears its own line first; open amounts equal the balance (100)');
  } finally {
    await Promise.allSettled([ca, ca2, cacc, cb].map(c => c.end()));
  }
}
