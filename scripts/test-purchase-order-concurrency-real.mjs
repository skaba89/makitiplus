import assert from 'node:assert/strict';

// Called only after the disposable replay and the sale concurrency suites.
// Two authenticated sessions race create_purchase_order_atomic. Amounts are
// integers computed by the function. A failing line must leave no header.
export async function testPurchaseOrderAtomicReal(db, connect) {
  const a = '10000000-0000-4000-8000-000000000001';
  const b = '10000000-0000-4000-8000-000000000002';
  const oa = '20000000-0000-4000-8000-000000000001';
  const ob = '20000000-0000-4000-8000-000000000002';
  const productA = 'b1000000-0000-4000-8000-000000000021';
  const productA2 = 'b1000000-0000-4000-8000-000000000022';
  const productB = 'b1000000-0000-4000-8000-000000000023';
  const supplierA = '40000000-0000-4000-8000-000000000031';
  const supplierA2 = '40000000-0000-4000-8000-000000000032';
  const supplierB = '40000000-0000-4000-8000-000000000033';
  const storeA2 = '50000000-0000-4000-8000-000000000041';
  const storeOff = '50000000-0000-4000-8000-000000000042';

  const { rows: [storeA] } = await db.query(
    'SELECT id FROM public.stores WHERE organization_id=$1 AND is_active ORDER BY is_headquarters DESC, created_at, id LIMIT 1',
    [oa]);
  const { rows: [storeB] } = await db.query(
    'SELECT id FROM public.stores WHERE organization_id=$1 AND is_active ORDER BY is_headquarters DESC, created_at, id LIMIT 1',
    [ob]);
  assert.ok(storeA?.id && storeB?.id, 'Fixture stores missing');
  await db.query(
    "INSERT INTO public.stores(id,organization_id,name,slug,is_active) VALUES ($1,$2,'Annexe G05','g05-annexe',true),($3,$2,'Inactive G05','g05-inactive',false)",
    [storeA2, oa, storeOff]);
  await db.query(
    "INSERT INTO public.products(id,user_id,organization_id,store_id,name,price,stock_quantity) VALUES ($1,$2,$3,$4,'PO Product A',1000,20),($5,$2,$3,$6,'PO Product A2',1000,20),($7,$8,$9,$10,'PO Product B',1000,20)",
    [productA, a, oa, storeA.id, productA2, storeA2, productB, b, ob, storeB.id]);
  await db.query(
    "INSERT INTO public.suppliers(id,organization_id,user_id,name,is_active,store_id) VALUES ($1,$2,$3,'Supplier A',true,NULL),($4,$2,$3,'Supplier A2',true,$5),($6,$7,$8,'Supplier B',true,NULL)",
    [supplierA, oa, a, supplierA2, storeA2, supplierB, ob, b]);

  async function session(user) {
    const c = await connect();
    await c.query('SET ROLE authenticated');
    await c.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user]);
    await c.query("SET statement_timeout = '30s'");
    return c;
  }
  const c1 = await session(a);
  const c2 = await session(a);
  const cB = await session(b);
  const anon = await connect();
  await anon.query('SET ROLE authenticated');
  await anon.query("SELECT set_config('request.jwt.claim.sub','',false)");

  const place = (c, store, supplier, items, key, notes = null, expected = null) => c.query(
    `SELECT public.create_purchase_order_atomic(
       p_store_id=>$1, p_supplier_id=>$2, p_items=>$3::jsonb, p_idempotency_key=>$4,
       p_notes=>$5, p_expected_delivery=>$6) AS id`,
    [store, supplier, JSON.stringify(items), key, notes, expected]);
  const line = (product, quantity = 2, unitCost = 1000, taxRate = 0) => [{
    product_id: product, product_name: 'client name', quantity, unit_cost: unitCost,
    tax_rate: taxRate, line_total: 1,
  }];
  const orderCount = async (org, key) => (await db.query(
    'SELECT count(*)::int AS n FROM public.purchase_orders WHERE organization_id=$1 AND idempotency_key=$2',
    [org, key])).rows[0].n;
  const orderRow = async (id) => (await db.query(
    `SELECT order_number, status, notes, subtotal::bigint AS subtotal, tax_amount::bigint AS tax,
            total_amount::bigint AS total, organization_id, store_id
     FROM public.purchase_orders WHERE id=$1`, [id])).rows[0];

  try {
    const created = await place(c1, storeA.id, supplierA, line(productA, 10, 1000, 18), 'po-happy-1', '  note g05  ', '2026-12-20');
    const happyId = created.rows[0].id;
    const happy = await orderRow(happyId);
    assert.match(happy.order_number, /^CMD-\d{6}$/);
    assert.equal(happy.status, 'draft');
    assert.equal(happy.notes, 'note g05');
    assert.deepEqual(
      { subtotal: Number(happy.subtotal), tax: Number(happy.tax), total: Number(happy.total) },
      { subtotal: 10000, tax: 1800, total: 11800 });
    const savedLine = (await db.query(
      'SELECT product_name, quantity_ordered::int AS qty, unit_cost::bigint AS cost, line_total::bigint AS line FROM public.purchase_order_items WHERE purchase_order_id=$1',
      [happyId])).rows[0];
    assert.equal(savedLine.product_name, 'PO Product A');
    assert.equal(savedLine.qty, 10);
    assert.equal(Number(savedLine.cost), 1000);
    assert.equal(Number(savedLine.line), 10000);

    const replay = await place(c2, storeA.id, supplierA, line(productA, 10, 1000, 18), 'po-happy-1', 'note g05', '2026-12-20');
    assert.equal(replay.rows[0].id, happyId);
    assert.equal(await orderCount(oa, 'po-happy-1'), 1);

    await assert.rejects(
      place(c2, storeA.id, supplierA, line(productA, 10, 2000, 18), 'po-happy-1', 'note g05', '2026-12-20'),
      { code: '23505' });
    assert.equal(Number((await orderRow(happyId)).total), 11800);
    assert.equal(await orderCount(oa, 'po-happy-1'), 1);
    console.log('Purchase order replay kept one order and rejected a changed amount');

    const beforeRollback = await orderCount(oa, 'po-rollback-1');
    await assert.rejects(
      place(c1, storeA.id, supplierA, [
        ...line(productA, 1, 500, 0),
        ...line(productB, 4, 800, 0),
      ], 'po-rollback-1'),
      /Produit hors organisation/);
    assert.equal(beforeRollback, 0);
    assert.equal(await orderCount(oa, 'po-rollback-1'), 0);
    assert.equal(await orderCount(ob, 'po-rollback-1'), 0);
    assert.equal((await db.query(
      `SELECT count(*)::int AS n FROM public.purchase_order_items i
       JOIN public.purchase_orders po ON po.id=i.purchase_order_id
       WHERE po.idempotency_key='po-rollback-1'`)).rows[0].n, 0);
    assert.equal(Number((await orderRow(happyId)).total), 11800);
    assert.equal((await db.query(
      'SELECT count(*)::int AS n FROM public.purchase_order_items WHERE purchase_order_id=$1',
      [happyId])).rows[0].n, 1);
    console.log('Rejected line rolled the purchase order header back');

    await assert.rejects(place(cB, storeA.id, supplierA, line(productA), 'po-xorg-store'), { code: '42501' });
    await assert.rejects(place(c1, storeB.id, supplierA, line(productA), 'po-xorg-store-arg'), { code: '42501' });
    await assert.rejects(place(c1, storeA.id, supplierB, line(productA), 'po-xorg-supplier'), { code: '42501' });
    await assert.rejects(place(c1, storeA.id, supplierA2, line(productA), 'po-other-store-supplier'), { code: '42501' });
    await assert.rejects(place(c1, storeA.id, supplierA, line(productA2), 'po-other-store-product'), /Produit hors organisation/);
    await assert.rejects(place(c1, storeOff, supplierA, line(productA), 'po-inactive-store'), { code: '42501' });
    await assert.rejects(place(anon, storeA.id, supplierA, line(productA), 'po-anon'), { code: '42501' });
    await assert.rejects(place(c1, storeA.id, supplierA, line(productA, 1, 10.5, 0), 'po-fraction'), { code: '22023' });
    for (const [org, key] of [
      [oa, 'po-xorg-store'], [oa, 'po-xorg-store-arg'], [oa, 'po-xorg-supplier'],
      [ob, 'po-xorg-store'], [oa, 'po-other-store-supplier'], [oa, 'po-other-store-product'],
      [oa, 'po-inactive-store'], [oa, 'po-fraction'], [oa, 'po-anon'],
    ]) {
      assert.equal(await orderCount(org, key), 0, key);
    }
    const isolated = await place(cB, storeB.id, supplierB, line(productB, 1, 400, 0), 'po-shared-key');
    const own = await place(c1, storeA.id, supplierA, line(productA, 1, 400, 0), 'po-shared-key');
    assert.notEqual(isolated.rows[0].id, own.rows[0].id);
    assert.equal((await orderRow(isolated.rows[0].id)).organization_id, ob);
    assert.equal((await orderRow(own.rows[0].id)).organization_id, oa);
    console.log('Cross-organization purchase order calls created no foreign rows');

    await assert.rejects(
      c1.query(
        "INSERT INTO public.purchase_orders(organization_id,supplier_id,order_number) VALUES ($1,$2,'DIRECT-G05')",
        [oa, supplierA]),
      { code: '42501' });
    assert.equal((await db.query(
      "SELECT count(*)::int AS n FROM public.purchase_orders WHERE order_number='DIRECT-G05'")).rows[0].n, 0);

    const same = await Promise.allSettled([
      place(c1, storeA.id, supplierA, line(productA, 2, 1000, 0), 'po-race-same'),
      place(c2, storeA.id, supplierA, line(productA, 2, 1000, 0), 'po-race-same'),
    ]);
    assert.equal(same.filter((p) => p.status === 'fulfilled').length, 2, 'identical retries must both observe the order');
    const sameIds = same.map((p) => p.value.rows[0].id);
    assert.equal(sameIds[0], sameIds[1]);
    assert.equal(await orderCount(oa, 'po-race-same'), 1);
    assert.equal(Number((await orderRow(sameIds[0])).total), 2000);
    assert.equal((await db.query(
      'SELECT count(*)::int AS n FROM public.purchase_order_items WHERE purchase_order_id=$1',
      [sameIds[0]])).rows[0].n, 1);
    console.log('Concurrent identical purchase orders kept one order');

    const conflict = await Promise.allSettled([
      place(c1, storeA.id, supplierA, line(productA, 2, 1000, 0), 'po-race-conflict'),
      place(c2, storeA.id, supplierA, line(productA, 9, 1000, 0), 'po-race-conflict'),
    ]);
    const conflictWon = conflict.filter((p) => p.status === 'fulfilled');
    const conflictLost = conflict.filter((p) => p.status === 'rejected');
    assert.equal(conflictWon.length, 1);
    assert.equal(conflictLost.length, 1);
    assert.equal(conflictLost[0].reason.code, '23505');
    const conflictId = conflictWon[0].value.rows[0].id;
    const conflictTotal = Number((await orderRow(conflictId)).total);
    assert.ok(conflictTotal === 2000 || conflictTotal === 9000, 'winner total must be one submission, not a mix');
    assert.equal((await db.query(
      'SELECT count(*)::int AS n FROM public.purchase_order_items WHERE purchase_order_id=$1',
      [conflictId])).rows[0].n, 1);
    assert.equal(await orderCount(oa, 'po-race-conflict'), 1);
    console.log('Concurrent conflicting purchase orders kept the winner only');

    const distinct = await Promise.allSettled([
      place(c1, storeA.id, supplierA, line(productA, 2, 1000, 0), 'po-race-distinct-1'),
      place(c2, storeA.id, supplierA, line(productA, 3, 1000, 0), 'po-race-distinct-2'),
    ]);
    for (const result of distinct) if (result.status === 'rejected') throw result.reason;
    const first = await orderRow(distinct[0].value.rows[0].id);
    const second = await orderRow(distinct[1].value.rows[0].id);
    assert.notEqual(first.order_number, second.order_number);
    assert.match(first.order_number, /^CMD-\d{6}$/);
    assert.match(second.order_number, /^CMD-\d{6}$/);
    assert.equal(Number(first.total), 2000);
    assert.equal(Number(second.total), 3000);
    // LPAD truncates longer strings. Exercise the first seven-digit numbers
    // using only the draft created in this disposable replay.
    const seeded = await db.query(
      "UPDATE public.purchase_orders SET order_number='CMD-999999' WHERE id=$1 AND organization_id=$2",
      [happyId, oa]);
    assert.equal(seeded.rowCount, 1);
    const beyond = await Promise.all([
      place(c1, storeA.id, supplierA, line(productA), 'po-million-1'),
      place(c2, storeA.id, supplierA, line(productA), 'po-million-2'),
    ]);
    const orders = await Promise.all(beyond.map(result => orderRow(result.rows[0].id)));
    assert.deepEqual(orders.map(order => order.order_number).sort(), ['CMD-1000000', 'CMD-1000001']);
    console.log('Concurrent distinct purchase orders received unique numbers and exact totals');
  } finally {
    await Promise.all([c1.end(), c2.end(), cB.end(), anon.end()]);
  }
}
