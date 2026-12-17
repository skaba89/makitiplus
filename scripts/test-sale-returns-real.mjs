import assert from 'node:assert/strict';

// R90-08 — runs after the split payment probe, on the same disposable migrated
// database (fixture users a/b are admins of organizations oa/ob). Executes
// create_sale_return (migration 20261212020000) for real, through the same
// sale RPCs the POS uses:
//   (1) catalog: the return tables are RLS-enabled and read-only for clients;
//       the allocation helper is internal; anon cannot call the RPC;
//   (2) runtime on real authenticated sessions:
//       - a partial return of a discounted cash sale refunds the historical
//         net share (never a client-sent price) and restocks once;
//       - an identical replay returns the same receipt and writes nothing;
//         the same request id with other lines is refused (23505);
//       - two concurrent returns of the last units: exactly one passes, the
//         other is refused (22023), stock moves once;
//       - restock=false leaves stock unchanged; the per-unit rounding of all
//         returns adds up to the exact sale total;
//       - invalid requests are refused (22023) before any write;
//       - a member without sales.return (accountant) is refused (42501); another
//         organization does not find the sale (P0002) and reads no return;
//       - settlement follows the sale: cash returns lower the expected drawer,
//         card returns do not, credit returns lower the customer's debt (the
//         customer is found in the credit ledger, migration 20261220100000);
//       - a split ('mixed') sale is settled as 'tender' and is NOT deducted
//         from the expected drawer: current behaviour, recorded until the
//         owner decides the refund rule for split sales (risk R3).
export async function testSaleReturnsReal(db, connect) {
  const a = '10000000-0000-4000-8000-000000000001';
  const oa = '20000000-0000-4000-8000-000000000001';
  const b = '10000000-0000-4000-8000-000000000002';
  // Existing fixture accountant of org A ('comptable': no sales.return by
  // default). No new auth user is created: the MKP-005 restore drill that
  // follows fails closed unless exactly the four fixture users exist.
  const accountant = '10000000-0000-4000-8000-000000000004';
  const store = '95000000-0000-4000-8000-000000000062';
  const p1 = '96000000-0000-4000-8000-000000000062';
  const p2 = '96000000-0000-4000-8000-000000000063';
  const cashSession = '97000000-0000-4000-8000-000000000062';

  // Phase 1 — catalog facts.
  const { rows: tables } = await db.query(
    `SELECT c.relname AS name, c.relrowsecurity AS rls,
            has_table_privilege('authenticated', c.oid, 'INSERT,UPDATE,DELETE') AS write,
            has_table_privilege('anon', c.oid, 'SELECT') AS anon_sel
       FROM pg_class c
      WHERE c.oid IN ('public.sale_returns'::regclass, 'public.sale_return_lines'::regclass)
      ORDER BY c.relname`);
  assert.deepEqual(tables.map(t => [t.name, t.rls, t.write, t.anon_sel]),
    [['sale_return_lines', true, false, false], ['sale_returns', true, false, false]]);
  const { rows: [fn] } = await db.query(
    `SELECT has_function_privilege('authenticated', 'public.allocate_historical_minor(bigint,bigint,bigint,bigint)', 'EXECUTE') AS helper,
            has_function_privilege('authenticated', 'public.create_sale_return(uuid,uuid,jsonb)', 'EXECUTE') AS rpc,
            has_function_privilege('anon', 'public.create_sale_return(uuid,uuid,jsonb)', 'EXECUTE') AS anon_rpc`);
  assert.deepEqual(fn, { helper: false, rpc: true, anon_rpc: false });
  console.log('Sale return facts: tables RLS-enabled and read-only, helper internal, RPC closed to anon');

  // Fixtures (owner): a dedicated store of org A, two products, an open cash
  // session on that store.
  await db.query(
    `INSERT INTO public.stores (id, organization_id, name, slug) VALUES ($1,$2,'Return Probe Store','return-probe-store')
     ON CONFLICT DO NOTHING`, [store, oa]);
  await db.query(
    `INSERT INTO public.products (id, user_id, organization_id, store_id, name, price, cost_price, stock_quantity, is_active)
     VALUES ($1,$3,$4,$5,'Return Probe Riz',1000,600,10,true), ($2,$3,$4,$5,'Return Probe Huile',2500,1800,5,true)
     ON CONFLICT DO NOTHING`, [p1, p2, a, oa, store]);
  await db.query(
    `INSERT INTO public.cash_register_sessions (id, organization_id, store_id, opened_by, opened_at, opening_cash, status)
     VALUES ($1,$2,$3,$4, now() - interval '1 minute', 1000, 'open')`, [cashSession, oa, store, a]);
  const { rows: [acc] } = await db.query(
    `SELECT p.organization_id AS org, array_agg(r.role::text) AS roles FROM public.profiles p
       JOIN public.user_roles r ON r.user_id = p.user_id WHERE p.user_id=$1 GROUP BY p.organization_id`, [accountant]);
  assert.deepEqual([acc.org, acc.roles], [oa, ['comptable']], 'fixture accountant of org A');

  async function session(user) {
    const c = await connect();
    await c.query('SET ROLE authenticated');
    await c.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user]);
    await c.query("SET statement_timeout = '30s'");
    return c;
  }
  const stock = async id => (await db.query('SELECT stock_quantity AS q FROM public.products WHERE id=$1', [id])).rows[0].q;
  const returnCount = async () => (await db.query(
    'SELECT count(*)::int AS n FROM public.sale_returns r JOIN public.sales s ON s.id = r.sale_id WHERE s.store_id=$1', [store])).rows[0].n;
  const line = (product, name, qty, price) => ({ product_id: product, product_name: name, quantity: qty, unit_price: price, total_price: qty * price });
  const sell = async (c, number, items, { subtotal, total, method = 'cash', paid = total, change = 0, discount = 0, payments } = {}) => {
    const { rows: [{ id }] } = await c.query(
      `SELECT public.create_sale_with_limit(
          p_sale_number => $1, p_subtotal => $2, p_total_amount => $3, p_items => $4::jsonb,
          p_payment_method => $5, p_amount_paid => $6, p_change_amount => $7, p_discount_amount => $8,
          p_store_id => $9, p_payments => $10::jsonb) AS id`,
      [number, subtotal ?? total, total, JSON.stringify(items), method, paid, change, discount, store,
        payments ? JSON.stringify(payments) : null]);
    return id;
  };
  const itemsOf = async saleId => Object.fromEntries((await db.query(
    'SELECT product_id, id FROM public.sale_items WHERE sale_id=$1', [saleId])).rows.map(r => [r.product_id, r.id]));
  const giveBack = (c, saleId, requestId, lines) => c.query(
    'SELECT public.create_sale_return($1,$2,$3::jsonb) AS r', [saleId, requestId, JSON.stringify(lines)]).then(r => r.rows[0].r);
  const rid = n => `98000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

  const ca = await session(a);
  const cm = await session(a); // second till of the same admin
  const cs = await session(accountant);
  const cb = await session(b);
  try {
    // A discounted cash sale: 3 x 1000 + 2 x 2500 = 8000, discount 1000, 7000 due.
    const saleId = await sell(ca, 'RET-CASH-1', [line(p1, 'Return Probe Riz', 3, 1000), line(p2, 'Return Probe Huile', 2, 2500)],
      { subtotal: 8000, total: 7000, discount: 1000 });
    const item = await itemsOf(saleId);
    assert.deepEqual([await stock(p1), await stock(p2)], [7, 3]);

    // Partial return, 1 unit of p1: net share of the line is 7000 * 3000/8000 = 2625,
    // one unit out of three = 875. The client sends no price.
    const r1 = await giveBack(ca, saleId, rid(1), [{ sale_item_id: item[p1], quantity: 1 }]);
    assert.deepEqual([r1.settlement, r1.payment_method, Number(r1.total_minor), r1.lines.length], ['cash', 'cash', 875, 1]);
    assert.equal(await stock(p1), 8);
    const { rows: moves } = await db.query(
      `SELECT type::text AS type, quantity, previous_quantity, new_quantity FROM public.stock_movements
        WHERE product_id=$1 AND reason=$2`, [p1, `sale_return:${r1.return_number}`]);
    assert.deepEqual(moves.map(m => [m.type, m.quantity, m.previous_quantity, m.new_quantity]), [['restock', 1, 7, 8]]);
    console.log('Return runtime: partial return refunds the historical net share (875 of 2625) and restocks once');

    // Identical replay (lost response): same receipt, nothing more.
    const replay = await giveBack(ca, saleId, rid(1), [{ sale_item_id: item[p1], quantity: 1 }]);
    assert.equal(replay.return_id, r1.return_id);
    assert.equal(await returnCount(), 1);
    assert.equal(await stock(p1), 8);
    // Same request id, other content: refused, nothing written.
    await assert.rejects(giveBack(ca, saleId, rid(1), [{ sale_item_id: item[p1], quantity: 2 }]), { code: '23505' });
    assert.equal(await returnCount(), 1);
    // More than what remains (2 left): refused.
    await assert.rejects(giveBack(ca, saleId, rid(2), [{ sale_item_id: item[p1], quantity: 3 }]), { code: '22023' });
    assert.equal(await returnCount(), 1);
    console.log('Return runtime: identical replay returns the same receipt; other content 23505; over-return 22023');

    // Two tills return the last 2 units at the same time (different request ids).
    await ca.query('BEGIN');
    const first = await giveBack(ca, saleId, rid(3), [{ sale_item_id: item[p1], quantity: 2 }]);
    const pid = (await cm.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    const second = giveBack(cm, saleId, rid(4), [{ sale_item_id: item[p1], quantity: 2 }]).then(
      value => ({ value }), error => ({ error }));
    for (let i = 0; ; i++) {
      const { rows: [w] } = await db.query('SELECT wait_event_type AS t FROM pg_stat_activity WHERE pid=$1', [pid]);
      if (w?.t === 'Lock') break;
      assert.ok(i < 200, 'second return never waited on the sale lock');
      await new Promise(r => setTimeout(r, 25));
    }
    await ca.query('COMMIT');
    const outcome = await second;
    assert.equal(Number(first.total_minor), 1750, 'last units take the rounding remainder: 2625 - 875');
    assert.equal(outcome.error?.code, '22023', 'the concurrent return must be refused');
    assert.equal(await stock(p1), 10);
    assert.equal(await returnCount(), 2);
    await assert.rejects(giveBack(ca, saleId, rid(5), [{ sale_item_id: item[p1], quantity: 1 }]), { code: '22023' });
    console.log('Return runtime: concurrent returns of the last units, one passes (1750), the other waits then 22023');

    // p2: net share 4375 for 2 units. One without restock (damaged), one restocked.
    const r6 = await giveBack(cm, saleId, rid(6), [{ sale_item_id: item[p2], quantity: 1, restock: false }]);
    assert.equal(await stock(p2), 3);
    const r7 = await giveBack(cm, saleId, rid(7), [{ sale_item_id: item[p2], quantity: 1 }]);
    assert.equal(await stock(p2), 4);
    assert.deepEqual([Number(r6.total_minor), Number(r7.total_minor)], [2187, 2188]);
    const { rows: [sum] } = await db.query(
      'SELECT sum(total_refund_minor)::bigint AS s FROM public.sale_returns WHERE sale_id=$1', [saleId]);
    assert.equal(Number(sum.s), 7000, 'all returns add up to the exact amount paid');
    console.log('Return runtime: restock=false keeps stock; rounding of all returns sums to exactly 7000');

    // Invalid requests: refused before any write.
    const other = await sell(ca, 'RET-CASH-2', [line(p1, 'Return Probe Riz', 1, 1000)], { total: 1000 });
    const otherItem = (await itemsOf(other))[p1];
    const before = await returnCount();
    const invalid = [
      ['empty', []],
      ['zero quantity', [{ sale_item_id: otherItem, quantity: 0 }]],
      ['fractional quantity', [{ sale_item_id: otherItem, quantity: 0.5 }]],
      ['duplicate line', [{ sale_item_id: otherItem, quantity: 1 }, { sale_item_id: otherItem, quantity: 1 }]],
      ['line of another sale', [{ sale_item_id: item[p2], quantity: 1 }]],
      ['restock as text', [{ sale_item_id: otherItem, quantity: 1, restock: 'yes' }]],
      ['not a uuid', [{ sale_item_id: 'abc', quantity: 1 }]],
    ];
    let n = 10;
    for (const [label, lines] of invalid) {
      await assert.rejects(giveBack(ca, other, rid(++n), lines), { code: '22023' }, `${label} must be refused`);
    }
    assert.equal(await returnCount(), before);
    assert.equal(await stock(p1), 9);
    console.log(`Return runtime: ${invalid.length} invalid requests refused (22023) before any write`);

    // Permissions and tenancy.
    await assert.rejects(giveBack(cs, other, rid(30), [{ sale_item_id: otherItem, quantity: 1 }]), { code: '42501' });
    await assert.rejects(giveBack(cb, other, rid(31), [{ sale_item_id: otherItem, quantity: 1 }]), { code: 'P0002' });
    assert.equal((await cb.query('SELECT count(*)::int AS n FROM public.sale_returns WHERE sale_id=$1', [saleId])).rows[0].n, 0);
    assert.equal((await cb.query('SELECT count(*)::int AS n FROM public.sale_return_lines WHERE sale_id=$1', [saleId])).rows[0].n, 0);
    assert.equal((await ca.query('SELECT count(*)::int AS n FROM public.sale_returns WHERE sale_id=$1', [saleId])).rows[0].n, 4);
    await assert.rejects(ca.query(
      `INSERT INTO public.sale_returns (organization_id, sale_id, return_number, client_request_id, settlement, payment_method,
          total_refund_minor, request_fingerprint, receipt, user_id)
       VALUES ($1,$2,'FORGED',$3,'cash','cash',1,'{}','{}',$4)`, [oa, other, rid(32), a]), { code: '42501' });
    assert.equal(await returnCount(), before);
    console.log('Return runtime: accountant without sales.return 42501; org B gets P0002 and reads nothing; direct insert 42501');

    // Card sale: settled as 'tender', never taken from the drawer.
    const card = await sell(ca, 'RET-CARD-1', [line(p2, 'Return Probe Huile', 1, 2500)], { total: 2500, method: 'card' });
    const rc = await giveBack(ca, card, rid(40), [{ sale_item_id: (await itemsOf(card))[p2], quantity: 1 }]);
    assert.deepEqual([rc.settlement, Number(rc.total_minor)], ['tender', 2500]);

    // Credit sale: the return lowers the customer's debt and writes a 'refund' entry.
    const { rows: [{ id: creditSale }] } = await ca.query(
      `SELECT public.create_credit_sale_atomic(p_sale_number => 'RET-CREDIT-1', p_subtotal => 1000, p_total_amount => 1000,
          p_items => $1::jsonb, p_payment_method => 'credit', p_customer_name => 'Return Probe Client',
          p_customer_phone => '00000777', p_store_id => $2) AS id`,
      [JSON.stringify([line(p1, 'Return Probe Riz', 1, 1000)]), store]);
    // The credit RPC names the customer in the ledger only: sales.customer_id
    // stays NULL. Migration 20261220100000 resolves it from the ledger; before
    // it, this return was refused (22023 'Client requis…').
    const { rows: [link] } = await db.query(
      `SELECT s.customer_id AS on_sale, (SELECT customer_id FROM public.customer_credits
          WHERE sale_id = s.id AND type = 'credit') AS in_ledger FROM public.sales s WHERE s.id=$1`, [creditSale]);
    assert.equal(link.on_sale, null);
    assert.ok(link.in_ledger);
    const debt = async () => Number((await db.query(
      'SELECT total_credit FROM public.customers WHERE id=$1', [link.in_ledger])).rows[0].total_credit);
    const debtBefore = await debt();
    const rcr = await giveBack(ca, creditSale, rid(41), [{ sale_item_id: (await itemsOf(creditSale))[p1], quantity: 1 }]);
    assert.deepEqual([rcr.settlement, Number(rcr.total_minor)], ['customer_credit', 1000]);
    assert.equal(await debt(), debtBefore - 1000);
    const { rows: ledger } = await db.query(
      `SELECT type, amount::numeric AS amount FROM public.customer_credits WHERE sale_id=$1 ORDER BY created_at, type`, [creditSale]);
    assert.ok(ledger.some(l => l.type === 'refund' && Number(l.amount) === 1000), 'credit ledger carries the refund');
    console.log('Return runtime: card return settled as tender; credit return lowers the debt by 1000 with a refund entry');

    // Split sale (R3): settled as 'tender' with method 'mixed'.
    const mixed = await sell(ca, 'RET-MIXED-1', [line(p1, 'Return Probe Riz', 3, 1000)],
      { total: 3000, method: 'mixed', payments: [{ method: 'cash', amount: 2000 }, { method: 'card', amount: 1000 }] });
    const rm = await giveBack(ca, mixed, rid(42), [{ sale_item_id: (await itemsOf(mixed))[p1], quantity: 1 }]);
    assert.deepEqual([rm.settlement, rm.payment_method, Number(rm.total_minor)], ['tender', 'mixed', 1000]);

    // Cash closing: only the cash-sale returns (875 + 1750 + 2187 + 2188 = 7000)
    // come out of the drawer. Sales in cash: 7000 + 1000 + 2000 (cash part of the split).
    const { rows: [{ s }] } = await ca.query('SELECT public.get_cash_closing_summary($1) AS s', [cashSession]);
    assert.deepEqual(['cash_sales', 'cash_refunds', 'expected_cash'].map(k => Number(s[k])), [10000, 7000, 4000]);
    console.log('Return closing: cash refunds 7000 deducted; card, credit and split returns are not (R3 pending), expected 4000');
  } finally {
    await Promise.allSettled([ca, cm, cs, cb].map(c => c.end()));
  }
}
