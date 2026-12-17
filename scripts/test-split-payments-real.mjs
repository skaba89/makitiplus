import assert from 'node:assert/strict';

// R90-06 — runs after the inventory probe, on the same disposable migrated
// database (fixture users a/b are admins of organizations oa/ob). Executes
// migrations 20261219100000 and 20261219100100 for real:
//   (1) catalog: sale_payments is RLS ENABLE + FORCE and read-only for
//       authenticated; the validation helper is internal; the former
//       14-argument create_sale_with_limit is gone (no ambiguous overload);
//   (2) runtime on real authenticated sessions:
//       - a split sale (cash + Orange Money, change given in cash) writes one
//         sale 'mixed', its two payment lines and one stock decrement;
//       - an identical replay returns the same sale and writes nothing more;
//         a replay with a different split is refused (23505), nothing moves;
//       - every business rule violation is refused (22023) before any write:
//         one line, duplicate method, credit, sum != amount paid, change
//         larger than the cash part, 'mixed' without detail, detail without
//         'mixed', reference on cash, sale-level reference, 0 or 3 decimals;
//       - another organization reads no payment line; a client cannot insert
//         one directly;
//       - the cash closing summary spreads the split sale over its methods:
//         cash net of change, so the expected drawer stays exact.
export async function testSplitPaymentsReal(db, connect) {
  const a = '10000000-0000-4000-8000-000000000001';
  const oa = '20000000-0000-4000-8000-000000000001';
  const b = '10000000-0000-4000-8000-000000000002';
  const store = '95000000-0000-4000-8000-000000000061';
  const product = '96000000-0000-4000-8000-000000000061';
  const cashSession = '97000000-0000-4000-8000-000000000061';

  // Phase 1 — catalog facts.
  const { rows: [t] } = await db.query(
    `SELECT c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced,
            has_table_privilege('authenticated', c.oid, 'SELECT') AS sel,
            has_table_privilege('authenticated', c.oid, 'INSERT,UPDATE,DELETE') AS write,
            has_table_privilege('anon', c.oid, 'SELECT') AS anon_sel
       FROM pg_class c WHERE c.oid = 'public.sale_payments'::regclass`);
  assert.deepEqual([t.enabled, t.forced, t.sel, t.write, t.anon_sel], [true, true, true, false, false],
    'sale_payments: RLS ENABLE + FORCE, read-only for authenticated, nothing for anon');
  const { rows: [fn] } = await db.query(
    `SELECT has_function_privilege('authenticated', to_regprocedure('public.normalize_split_payments(jsonb,numeric,numeric,numeric)'), 'EXECUTE') AS helper,
            to_regprocedure('public.create_sale_with_limit(text,numeric,numeric,jsonb,numeric,text,numeric,numeric,text,text,text,numeric,uuid,text)') IS NULL AS old_gone,
            has_function_privilege('authenticated', to_regprocedure('public.create_sale_with_limit(text,numeric,numeric,jsonb,numeric,text,numeric,numeric,text,text,text,numeric,uuid,text,jsonb)'), 'EXECUTE') AS rpc,
            has_function_privilege('anon', to_regprocedure('public.create_sale_with_limit(text,numeric,numeric,jsonb,numeric,text,numeric,numeric,text,text,text,numeric,uuid,text,jsonb)'), 'EXECUTE') AS anon_rpc`);
  assert.deepEqual(fn, { helper: false, old_gone: true, rpc: true, anon_rpc: false });
  console.log('Split payment facts: sale_payments ENABLE + FORCE, read-only; helper internal; single RPC signature');

  // Fixtures (owner): a dedicated store of org A, one product, an open cash
  // session on that store so the closing summary only sees this probe's sales.
  await db.query(
    `INSERT INTO public.stores (id, organization_id, name, slug) VALUES ($1,$2,'Split Probe Store','split-probe-store')
     ON CONFLICT DO NOTHING`, [store, oa]);
  await db.query(
    `INSERT INTO public.products (id, user_id, organization_id, store_id, name, price, cost_price, stock_quantity, is_active)
     VALUES ($1,$2,$3,$4,'Split Probe Savon',1500,900,20,true) ON CONFLICT DO NOTHING`, [product, a, oa, store]);
  await db.query(
    `INSERT INTO public.cash_register_sessions (id, organization_id, store_id, opened_by, opened_at, opening_cash, status)
     VALUES ($1,$2,$3,$4, now() - interval '1 minute', 1000, 'open')`, [cashSession, oa, store, a]);

  async function session(user) {
    const c = await connect();
    await c.query('SET ROLE authenticated');
    await c.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user]);
    await c.query("SET statement_timeout = '30s'");
    return c;
  }
  const stock = async () => (await db.query('SELECT stock_quantity AS q FROM public.products WHERE id=$1', [product])).rows[0].q;
  const saleCount = async number => (await db.query(
    'SELECT count(*)::int AS n FROM public.sales WHERE organization_id=$1 AND sale_number=$2', [oa, number])).rows[0].n;
  const items = qty => JSON.stringify([{ product_id: product, product_name: 'Split Probe Savon', quantity: qty, unit_price: 1500, total_price: 1500 * qty }]);
  const sell = (c, { number, total = 3000, qty = 2, method = 'mixed', paid, change, payments, reference = null }) => c.query(
    `SELECT public.create_sale_with_limit(
        p_sale_number => $1, p_subtotal => $2, p_total_amount => $2, p_items => $3::jsonb,
        p_payment_method => $4, p_amount_paid => $5, p_change_amount => $6,
        p_store_id => $7, p_payment_reference => $8, p_payments => $9::jsonb) AS id`,
    [number, total, items(qty), method, paid, change, store, reference, payments === undefined ? null : JSON.stringify(payments)]);

  const ca = await session(a);
  const cb = await session(b);
  try {
    // A split sale: 3000 due, 2000 cash + 1500 Orange Money, 500 change in cash.
    const split = [{ method: 'cash', amount: 2000 }, { method: 'orange_money', amount: 1500, reference: ' MP123 ' }];
    const { rows: [{ id: saleId }] } = await sell(ca, { number: 'SPLIT-1', paid: 3500, change: 500, payments: split });
    assert.ok(saleId);
    const { rows: [sale] } = await db.query(
      'SELECT payment_method::text AS m, amount_paid::numeric AS paid, change_amount::numeric AS change, payment_reference AS ref FROM public.sales WHERE id=$1', [saleId]);
    assert.deepEqual([sale.m, Number(sale.paid), Number(sale.change), sale.ref], ['mixed', 3500, 500, null]);
    const lines = async () => (await db.query(
      'SELECT position, method::text AS method, amount::numeric AS amount, reference, organization_id, store_id FROM public.sale_payments WHERE sale_id=$1 ORDER BY position', [saleId])).rows
      .map(r => [r.position, r.method, Number(r.amount), r.reference, r.organization_id, r.store_id]);
    assert.deepEqual(await lines(), [[1, 'cash', 2000, null, oa, store], [2, 'orange_money', 1500, 'MP123', oa, store]]);
    assert.equal(await stock(), 18);
    console.log('Split runtime: one mixed sale, two payment lines (reference trimmed), one stock decrement');

    // Identical replay (offline queue, lost response): same id, nothing more.
    const { rows: [{ id: replayId }] } = await sell(ca, { number: 'SPLIT-1', paid: 3500, change: 500, payments: split });
    assert.equal(replayId, saleId);
    assert.equal((await lines()).length, 2);
    assert.equal(await stock(), 18);
    // Same totals, different split: refused, nothing rewritten.
    await assert.rejects(sell(ca, { number: 'SPLIT-1', paid: 3500, change: 500,
      payments: [{ method: 'cash', amount: 2500 }, { method: 'orange_money', amount: 1000, reference: 'MP123' }] }), { code: '23505' });
    assert.deepEqual((await lines()).map(l => l[2]), [2000, 1500]);
    assert.equal(await stock(), 18);
    console.log('Split runtime: identical replay returns the same sale; a different split is refused (23505)');

    // Business rules — each refused with 22023 and no sale written.
    const refused = [
      ['one line', { paid: 3000, change: 0, payments: [{ method: 'cash', amount: 3000 }] }],
      ['duplicate method', { paid: 3000, change: 0, payments: [{ method: 'cash', amount: 1000 }, { method: 'cash', amount: 2000 }] }],
      ['credit line', { paid: 3000, change: 0, payments: [{ method: 'cash', amount: 1000 }, { method: 'credit', amount: 2000 }] }],
      ['sum != paid', { paid: 3000, change: 0, payments: [{ method: 'cash', amount: 1000 }, { method: 'card', amount: 1500 }] }],
      ['change without cash', { paid: 3500, change: 500, payments: [{ method: 'orange_money', amount: 2500 }, { method: 'card', amount: 1000 }] }],
      ['change above cash', { paid: 3500, change: 500, payments: [{ method: 'cash', amount: 300 }, { method: 'card', amount: 3200 }] }],
      ['underpaid', { paid: 2500, change: 0, payments: [{ method: 'cash', amount: 1000 }, { method: 'card', amount: 1500 }] }],
      ['wrong change', { paid: 3500, change: 0, payments: [{ method: 'cash', amount: 2000 }, { method: 'card', amount: 1500 }] }],
      ['mixed without detail', { paid: 3000, change: 0 }],
      ['detail without mixed', { method: 'cash', paid: 3000, change: 0, payments: [{ method: 'cash', amount: 1000 }, { method: 'card', amount: 2000 }] }],
      ['reference on cash', { paid: 3000, change: 0, payments: [{ method: 'cash', amount: 1000, reference: 'X' }, { method: 'card', amount: 2000 }] }],
      ['sale-level reference', { paid: 3000, change: 0, reference: 'MP9', payments: [{ method: 'cash', amount: 1000 }, { method: 'wave', amount: 2000 }] }],
      ['zero amount', { paid: 3000, change: 0, payments: [{ method: 'cash', amount: 0 }, { method: 'card', amount: 3000 }] }],
      ['three decimals', { paid: 3000, change: 0, payments: [{ method: 'cash', amount: 1000.005 }, { method: 'card', amount: 1999.995 }] }],
      ['amount as text', { paid: 3000, change: 0, payments: [{ method: 'cash', amount: '1000' }, { method: 'card', amount: 2000 }] }],
    ];
    let n = 0;
    for (const [label, args] of refused) {
      const number = `SPLIT-BAD-${++n}`;
      await assert.rejects(sell(ca, { number, ...args }), { code: '22023' }, `${label} must be refused`);
      assert.equal(await saleCount(number), 0, `${label}: no sale written`);
    }
    assert.equal(await stock(), 18);
    console.log(`Split runtime: ${refused.length} rule violations refused (22023) before any write`);

    // Tenancy: org B reads nothing; nobody writes payment lines directly.
    assert.equal((await cb.query('SELECT count(*)::int AS n FROM public.sale_payments WHERE sale_id=$1', [saleId])).rows[0].n, 0);
    assert.equal((await ca.query('SELECT count(*)::int AS n FROM public.sale_payments WHERE sale_id=$1', [saleId])).rows[0].n, 2);
    await assert.rejects(ca.query(
      `INSERT INTO public.sale_payments (sale_id, organization_id, position, method, amount) VALUES ($1,$2,3,'card',1)`,
      [saleId, oa]), { code: '42501' });
    console.log('Split runtime: other organization reads no line; direct insert refused (42501)');

    // Cash closing: add a plain cash sale (1500 due, 2000 given, 500 change).
    await ca.query(
      `SELECT public.create_sale_with_limit(p_sale_number => 'SPLIT-PLAIN-1', p_subtotal => 1500, p_total_amount => 1500,
          p_items => $1::jsonb, p_payment_method => 'cash', p_amount_paid => 2000, p_change_amount => 500, p_store_id => $2)`,
      [items(1), store]);
    const { rows: [{ s }] } = await ca.query('SELECT public.get_cash_closing_summary($1) AS s', [cashSession]);
    const pick = k => Number(s[k]);
    // cash: (2000 - 500) from the split + 1500 plain = 3000; drawer = 1000 + 3000.
    assert.deepEqual(
      ['total_sales', 'cash_sales', 'orange_money_sales', 'card_sales', 'credit_sales', 'mixed_sales', 'transaction_count', 'expected_cash'].map(pick),
      [4500, 3000, 1500, 0, 0, 3000, 2, 4000]);
    console.log('Split closing: mixed sale spread over its methods, cash net of change, expected drawer 4000');
  } finally {
    await ca.end();
    await cb.end();
  }
}
