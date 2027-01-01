import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { Client } from 'pg';
import { createClient } from '@supabase/supabase-js';
import { repairHistoricalMigration } from './postgres-replay-repairs.mjs';

// Execute on the final reconstructed schema, inside the existing outer
// transaction. No service API, grants or committed fixture data are needed.
async function testFinalTransactions(db) {
  const tenants=[];
  for (const suffix of ['a','b']) {
    const user=randomUUID(), org=randomUUID(), product=randomUUID();
    await db.query('INSERT INTO auth.users(id,email) VALUES ($1,$2)',[user,`replay-${suffix}-${user}@example.test`]);
    // Match the existing compatibility fixture onboarding sequence.
    await db.query('ALTER TABLE public.organizations DISABLE TRIGGER trigger_auto_create_store_settings');
    await db.query("INSERT INTO public.organizations(id,name,owner_user_id,subscription_plan) VALUES ($1,'Replay fixture',$2,'enterprise')",[org,user]);
    await db.query('ALTER TABLE public.organizations ENABLE TRIGGER trigger_auto_create_store_settings');
    await db.query("INSERT INTO public.profiles(user_id,organization_id,business_name,owner_name) VALUES ($1,$2,'Replay fixture','Replay fixture')",[user,org]);
    await db.query("INSERT INTO public.user_roles(user_id,role) VALUES ($1,'admin')",[user]);
    const {rows:[mainStore]}=await db.query('SELECT id FROM public.stores WHERE organization_id=$1 AND is_active ORDER BY is_headquarters DESC,created_at,id LIMIT 1',[org]);
    assert.ok(mainStore?.id,'Fixture main store missing');
    await db.query('UPDATE public.profiles SET current_store_id=$1 WHERE user_id=$2',[mainStore.id,user]);
    await db.query("INSERT INTO public.products(id,user_id,organization_id,store_id,name,price,stock_quantity) VALUES ($1,$2,$3,$4,'Replay fixture',100,20)",[product,user,org,mainStore.id]);
    tenants.push({user,org,product});
  }
  // Savepoints allow expected SQL errors without aborting the schema replay.
  async function asTenant(tenant, action, expected) {
    await db.query('SAVEPOINT native_actor');
    try {
      await db.query('SET LOCAL ROLE authenticated');
      await db.query("SELECT set_config('request.jwt.claim.sub',$1,true)",[tenant.user]);
      assert.equal((await db.query('SELECT auth.uid() AS id')).rows[0].id,tenant.user);
      if (expected) {
        await assert.rejects(action(),expected);
        await db.query('ROLLBACK TO SAVEPOINT native_actor');
      } else {
        return await action();
      }
    } catch (error) {
      await db.query('ROLLBACK TO SAVEPOINT native_actor');
      throw error;
    } finally {
      // RESET ROLE is only valid after recovery from a SQL error.
      await db.query('RESET ROLE');
      await db.query("SELECT set_config('request.jwt.claim.sub','',true)");
      await db.query('RELEASE SAVEPOINT native_actor');
    }
  }
  const [a,b]=tenants;
  const sale=(number,product,amount=100,name='Replay customer',phone='00000001')=>async ()=>
    (await db.query('SELECT public.create_credit_sale_atomic($1,$2,$2,$3::jsonb,p_customer_name=>$4,p_customer_phone=>$5) AS id',
      [number,amount,JSON.stringify([{product_id:product,product_name:'Replay fixture',quantity:1,unit_price:amount,total_price:amount}]),name,phone])).rows[0].id;
  async function state(tenant,number) {
    return (await db.query(`SELECT
      (SELECT count(*)::int FROM public.sales WHERE organization_id=$1 AND sale_number=$2) AS sales,
      (SELECT count(*)::int FROM public.sale_items i JOIN public.sales s ON s.id=i.sale_id WHERE s.organization_id=$1 AND s.sale_number=$2) AS items,
      (SELECT count(*)::int FROM public.customer_credits WHERE organization_id=$1 AND sale_number=$2) AS credits,
      (SELECT stock_quantity FROM public.products WHERE id=$3) AS stock`,[tenant.org,number,tenant.product])).rows[0];
  }
  const first=await asTenant(a,sale('NATIVE-CREDIT-1',a.product));
  assert.ok(first);
  assert.equal(await asTenant(a,sale('NATIVE-CREDIT-1',a.product)),first);
  assert.deepEqual(await state(a,'NATIVE-CREDIT-1'),{sales:1,items:1,credits:1,stock:19});
  await asTenant(a,sale('NATIVE-CREDIT-1',a.product,200),{code:'23505'});
  await db.query("INSERT INTO public.customers(user_id,organization_id,name) VALUES ($1,$2,'Ambiguous'),($1,$2,'Ambiguous')",[a.user,a.org]);
  await asTenant(a,sale('NATIVE-ROLLBACK',a.product,100,'Ambiguous',null),/Plusieurs clients/);
  assert.deepEqual(await state(a,'NATIVE-ROLLBACK'),{sales:0,items:0,credits:0,stock:19});
  await asTenant(a,sale('NATIVE-FOREIGN',b.product),{code:'42501'});
  assert.deepEqual(await state(a,'NATIVE-FOREIGN'),{sales:0,items:0,credits:0,stock:19});
  assert.deepEqual(await state(b,'NATIVE-FOREIGN'),{sales:0,items:0,credits:0,stock:20});
  const other=await asTenant(b,sale('NATIVE-CREDIT-1',b.product));
  assert.notEqual(other,first);
  assert.deepEqual(await state(b,'NATIVE-CREDIT-1'),{sales:1,items:1,credits:1,stock:19});
  assert.deepEqual(await state(a,'NATIVE-CREDIT-1'),{sales:1,items:1,credits:1,stock:19});
  for (const tenant of tenants) {
    await asTenant(tenant,async ()=>{
      for (const table of ['sales','customer_credits','products','customers']) {
        assert.deepEqual((await db.query(`SELECT DISTINCT organization_id FROM public.${table}`)).rows,[{organization_id:tenant.org}],`Final RLS: ${table}`);
      }
    });
  }
  console.log('Final native schema credit PASS: replay, changed payload denial, ledger failure rollback, foreign product denial, two-tenant RLS');
  const item=(product_id,quantity=1)=>({product_id,product_name:'Replay fixture',quantity,unit_price:100,total_price:100*quantity});
  const cash=(number,items,amount=100)=>async ()=>
    (await db.query('SELECT public.create_sale_with_limit($1,$2,$2,$3::jsonb) AS id',
      [number,amount,JSON.stringify(items)])).rows[0].id;
  // A mixed basket with a valid first item must not leave a partial sale.
  await asTenant(a,cash('NATIVE-MIXED',[item(a.product),item(b.product)],200),{code:'42501'});
  await asTenant(b,cash('NATIVE-FOREIGN-CASH',[item(a.product)]),{code:'42501'});
  await asTenant(a,cash('NATIVE-NEGATIVE',[item(a.product,-1)]),{code:'22023'});
  for (const number of ['NATIVE-MIXED','NATIVE-NEGATIVE','NATIVE-FOREIGN-CASH']) {
    for (const tenant of tenants) {
      assert.deepEqual(await state(tenant,number),{sales:0,items:0,credits:0,stock:19});
    }
  }
  // The internal sale helper must not be executable by an authenticated client.
  await asTenant(a,()=>db.query('SELECT public.create_full_sale($1,$2,$3,100,100,$4::jsonb)',
    [b.user,b.org,'NATIVE-DIRECT',JSON.stringify([item(b.product)])]),{code:'42501'});
  assert.deepEqual(await state(b,'NATIVE-DIRECT'),{sales:0,items:0,credits:0,stock:19});
  const cashId=await asTenant(a,cash('NATIVE-CASH',[item(a.product)]));
  assert.ok(cashId);
  assert.equal(await asTenant(a,cash('NATIVE-CASH',[item(a.product)])),cashId);
  assert.deepEqual(await state(a,'NATIVE-CASH'),{sales:1,items:1,credits:0,stock:18});
  assert.deepEqual(await state(b,'NATIVE-CASH'),{sales:0,items:0,credits:0,stock:19});
  console.log('Final native schema cash PASS: mixed basket rollback, foreign product and negative quantity denial, private helper denial, repeated cash sale');
  // Permanent P0 regression: same key must never conceal a changed payload.
  await asTenant(a,cash('NATIVE-CASH',[item(a.product,2)],200),{code:'23505'});
  await asTenant(a,cash('NATIVE-CASH',[item(b.product)]),{code:'23505'});
  await asTenant(a,cash('NATIVE-CASH',[item(a.product,2)]),{code:'23505'});
  assert.deepEqual(await state(a,'NATIVE-CASH'),{sales:1,items:1,credits:0,stock:18});
  assert.deepEqual(await state(b,'NATIVE-CASH'),{sales:0,items:0,credits:0,stock:19});
  console.log('Final native cash replay guard PASS: changed amount, basket and foreign product rejected');

  // Permanent regression on the actual forward migration. Roll back only
  // synthetic store mutations, not the migration definition.
  await db.query('SAVEPOINT store_scope_probe');
  try {
    const auditSql=readFileSync(new URL('./admin/audit_product_store_scope.sql.example',import.meta.url),'utf8');
    const audit=async()=>Object.fromEntries((await db.query(auditSql)).rows.map(row=>[row.scope_status,row.product_count]));
    // The organization creation trigger provisions a main store. Explicitly
    // model an organization with no active store, inside this savepoint only.
    await db.query('UPDATE public.products SET store_id=NULL WHERE id IN ($1,$2)',[a.product,b.product]);
    const initial=await audit();
    await db.query('UPDATE public.stores SET is_active=false WHERE organization_id=$1',[b.org]);
    await db.query('UPDATE public.profiles SET current_store_id=NULL WHERE user_id=$1',[b.user]);
    const before=await audit();
    assert.equal(before.unassigned_with_active_store??0,(initial.unassigned_with_active_store??0)-1);
    assert.equal(before.unassigned_without_active_store,(initial.unassigned_without_active_store??0)+1);
    const store1=randomUUID(),store2=randomUUID();
    await db.query("INSERT INTO public.stores(id,organization_id,name,slug) VALUES ($1,$3,'Replay A','replay-a'),($2,$3,'Replay B','replay-b')",[store1,store2,a.org]);
    await db.query('UPDATE public.products SET store_id=$1 WHERE id=$2',[store2,a.product]);
    const legacyProduct=randomUUID();
    await db.query("INSERT INTO public.products(id,user_id,organization_id,name,price,stock_quantity) VALUES ($1,$2,$3,'Legacy unassigned fixture',100,20)",[legacyProduct,a.user,a.org]);
    const after=await audit();
    assert.equal(after.assigned_active_store,(before.assigned_active_store??0)+1);
    assert.equal(after.unassigned_with_active_store??0,before.unassigned_with_active_store??0);
    assert.equal(after.unassigned_without_active_store??0,before.unassigned_without_active_store??0);
    console.log('Store scope preflight PASS: assigned and both legacy unassigned categories distinguished');
    const scopedCash=(number,store)=>()=>db.query('SELECT public.create_sale_with_limit($1,100,100,$2::jsonb,p_store_id=>$3) AS id',
      [number,JSON.stringify([item(a.product)]),store]);
    await asTenant(a,()=>db.query('SELECT public.create_sale_with_limit($1,100,100,$2::jsonb,p_store_id=>$3)',
      ['NATIVE-STORE-LEGACY',JSON.stringify([item(legacyProduct)]),store1]),{code:'42501'});
    assert.equal((await db.query('SELECT stock_quantity FROM public.products WHERE id=$1',[legacyProduct])).rows[0].stock_quantity,20);
    assert.equal((await db.query("SELECT count(*)::int AS count FROM public.sales WHERE organization_id=$1 AND sale_number='NATIVE-STORE-LEGACY'",[a.org])).rows[0].count,0);
    const noStore=await asTenant(b,cash('NATIVE-STORE-NONE',[item(b.product)]));
    assert.ok(noStore);
    assert.equal((await db.query('SELECT store_id FROM public.sales WHERE id=$1',[noStore])).rows[0].store_id,null);
    assert.deepEqual(await state(b,'NATIVE-STORE-NONE'),{sales:1,items:1,credits:0,stock:18});
    await asTenant(a,scopedCash('NATIVE-STORE-PROBE',store1),{code:'42501'});
    await asTenant(a,()=>db.query('SELECT public.create_credit_sale_atomic($1,100,100,$2::jsonb,p_customer_name=>$3,p_customer_phone=>$4,p_store_id=>$5)',
      ['NATIVE-STORE-CREDIT',JSON.stringify([item(a.product)]),'Store credit fixture','00000999',store1]),{code:'42501'});
    assert.deepEqual(await state(a,'NATIVE-STORE-CREDIT'),{sales:0,items:0,credits:0,stock:18});
    assert.deepEqual(await state(a,'NATIVE-STORE-PROBE'),{sales:0,items:0,credits:0,stock:18});
    const legitimate=(await asTenant(a,scopedCash('NATIVE-STORE-OWN',store2))).rows[0].id;
    assert.ok(legitimate);
    assert.deepEqual(await state(a,'NATIVE-STORE-OWN'),{sales:1,items:1,credits:0,stock:17});
    console.log('Final migration store guard PASS: mismatched cash and credit denied, matching store succeeds');
  } finally {
    await db.query('ROLLBACK TO SAVEPOINT store_scope_probe');
    await db.query('RELEASE SAVEPOINT store_scope_probe');
  }
  assert.deepEqual(await state(a,'NATIVE-STORE-PROBE'),{sales:0,items:0,credits:0,stock:18});
  assert.deepEqual(await state(a,'NATIVE-STORE-OWN'),{sales:0,items:0,credits:0,stock:18});
  assert.deepEqual(await state(b,'NATIVE-STORE-NONE'),{sales:0,items:0,credits:0,stock:19});
  // MKP-008: integration of the actual cost-journal writer and UUID wrapper.
  // This entire setup and all synthetic commercial data are rolled back.
  await db.query('SAVEPOINT mkp008_atomic_journal_probe');
  try {
    for (const file of [
      './admin/mkp008_cost_history_schema.sql.example',
      './admin/mkp008_atomic_cost_history_guard.sql.example',
      './admin/mkp008_atomic_cost_history_once.sql.example',
    ]) await db.query(readFileSync(new URL(file,import.meta.url),'utf8'));
    const [actor, foreign]=tenants;
    const storeId=(await db.query(
      'SELECT current_store_id AS id FROM public.profiles WHERE user_id=$1',
      [actor.user],
    )).rows[0].id;
    const supplierId=randomUUID(),orderId=randomUUID(),lineId=randomUUID();
    const receiptId=randomUUID();
    await db.query('UPDATE public.products SET cost_price=100 WHERE id=$1',[actor.product]);
    await db.query(
      "INSERT INTO public.suppliers(id,user_id,organization_id,name) VALUES ($1,$2,$3,'Atomic journal native supplier')",
      [supplierId,actor.user,actor.org],
    );
    await db.query(
      "INSERT INTO public.purchase_orders(id,organization_id,store_id,supplier_id,order_number,status) VALUES ($1,$2,$3,$4,'NATIVE-MKP008-ATOMIC','sent')",
      [orderId,actor.org,storeId,supplierId],
    );
    await db.query(
      "INSERT INTO public.purchase_order_items(id,purchase_order_id,product_id,product_name,quantity_ordered,unit_cost) VALUES ($1,$2,$3,'Atomic journal native product',10,160)",
      [lineId,orderId,actor.product],
    );
    const apply=(id,qty)=>()=>db.query(
      'SELECT public.receive_purchase_order_once($1,$2::jsonb,$3,$4)',
      [orderId,JSON.stringify([{product_id:actor.product,quantity:qty}]),id,null],
    );
    const readStock=async()=>(await db.query(
      'SELECT stock_quantity,cost_price FROM public.products WHERE id=$1',
      [actor.product],
    )).rows[0];
    const initial=await readStock();
    const initialCost=Number(initial.cost_price);
    assert.equal(initialCost,100);
    const initialQty=Number(initial.stock_quantity);
    await asTenant(actor,apply(receiptId,2));
    const afterFirst=await readStock();
    assert.equal(afterFirst.stock_quantity,initialQty+2);
    assert.ok(Math.abs(Number(afterFirst.cost_price)-
      (initialQty*initialCost+2*160)/(initialQty+2))<0.0000001);
    const historySql='SELECT * FROM public.purchase_receipt_cost_history WHERE receipt_id=$1';
    const {rows:[logged]}=await db.query(historySql,[receiptId]);
    assert.equal(logged.organization_id,actor.org);
    assert.equal(logged.product_id,actor.product);
    assert.equal(logged.previous_stock_quantity,initialQty);
    assert.equal(logged.new_stock_quantity,initialQty+2);
    assert.equal(logged.received_quantity,2);
    assert.equal(Number(logged.previous_unit_cost),100);
    assert.equal(Number(logged.received_unit_cost),160);
    assert.equal(Number(logged.new_weighted_unit_cost),Number(afterFirst.cost_price));
    await asTenant(actor,apply(receiptId,2));
    await asTenant(actor,apply(receiptId,3),{code:'23505'});
    assert.deepEqual(await readStock(),afterFirst);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM public.purchase_receipt_cost_history WHERE receipt_id=$1',[receiptId])).rows[0].n,1);
    await asTenant(foreign,apply(randomUUID(),1),{code:'42501'});
    await asTenant(actor,()=>db.query(
      'SELECT public.receive_purchase_order_logged_guarded($1,$2::jsonb,$3,$4)',
      [orderId,JSON.stringify([{product_id:actor.product,quantity:1}]),randomUUID(),null],
    ),{code:'42501'});
    await db.query('UPDATE public.purchase_order_items SET unit_cost=-1 WHERE id=$1',[lineId]);
    const failedId=randomUUID();
    await asTenant(actor,apply(failedId,1),{code:'22023'});
    assert.equal((await db.query('SELECT count(*)::int AS n FROM public.purchase_order_receipt_requests WHERE receipt_id=$1',[failedId])).rows[0].n,0);
    assert.deepEqual(await readStock(),afterFirst);
    await db.query('UPDATE public.purchase_order_items SET unit_cost=160 WHERE id=$1',[lineId]);


    // MKP-008: a valid first PO line followed by a rejected second line
    // must roll back its product update, cost, journal, stock movement,
    // PO receipt counter and UUID request key as one PostgreSQL transaction.
    const multiBaseline=await readStock();
    const multiReceived=(await db.query(
      'SELECT quantity_received FROM public.purchase_order_items WHERE id=$1',[lineId],
    )).rows[0].quantity_received;
    const movementCountBefore=(await db.query(
      'SELECT count(*)::int AS n FROM public.stock_movements WHERE organization_id=$1 AND reason=$2',
      [actor.org,'Réception commande NATIVE-MKP008-ATOMIC'],
    )).rows[0].n;
    const baselineJournal=(await db.query(
      'SELECT count(*)::int AS n FROM public.purchase_receipt_cost_history WHERE purchase_order_id=$1',
      [orderId],
    )).rows[0].n;
    for (const badSecondLine of [
      {product_id:foreign.product,quantity:1},
      {product_id:actor.product,quantity:1},
    ]) {
      const multiId=randomUUID();
      const items=[
        {product_id:actor.product,quantity:1},
        badSecondLine,
      ];
      await asTenant(actor,()=>db.query(
        'SELECT public.receive_purchase_order_once($1,$2::jsonb,$3,$4)',
        [orderId,JSON.stringify(items),multiId,null],
      ),{code:'22023'});
      assert.deepEqual(await readStock(),multiBaseline,
        'Failed multi-line receipt changed stock or weighted cost');
      assert.equal((await db.query(
        'SELECT quantity_received FROM public.purchase_order_items WHERE id=$1',[lineId],
      )).rows[0].quantity_received,multiReceived,
      'Failed multi-line receipt changed order line received quantity');
      assert.equal((await db.query(
        'SELECT count(*)::int AS n FROM public.stock_movements WHERE organization_id=$1 AND reason=$2',
        [actor.org,'Réception commande NATIVE-MKP008-ATOMIC'],
      )).rows[0].n,movementCountBefore,
      'Failed multi-line receipt persisted a movement');
      assert.equal((await db.query(
        'SELECT count(*)::int AS n FROM public.purchase_receipt_cost_history WHERE purchase_order_id=$1',
        [orderId],
      )).rows[0].n,baselineJournal,
      'Failed multi-line receipt persisted financial history');
      assert.equal((await db.query(
        'SELECT count(*)::int AS n FROM public.purchase_order_receipt_requests WHERE receipt_id=$1',
        [multiId],
      )).rows[0].n,0,
      'Failed multi-line receipt reserved a UUID key');
    }
    console.log('MKP-008 native multi-line rollback PASS: no partial stock, cost, journal, movement, PO counter or UUID key');

    // Inject an already occupied financial journal slot. A new UUID wrapper
    // key must also roll back when the cost ledger rejects its insertion.
    const collisionId=randomUUID();
    await db.query(`INSERT INTO public.purchase_receipt_cost_history(
      receipt_id,purchase_order_id,purchase_order_item_id,product_id,
      organization_id,store_id,actor_id,received_quantity,
      previous_stock_quantity,new_stock_quantity,previous_unit_cost,
      received_unit_cost,new_weighted_unit_cost
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,1,$8,$9,$10,160,$11)`,[
      collisionId,orderId,lineId,actor.product,actor.org,storeId,actor.user,
      afterFirst.stock_quantity,afterFirst.stock_quantity+1,
      afterFirst.cost_price,
      (Number(afterFirst.stock_quantity)*Number(afterFirst.cost_price)+160)/
       (Number(afterFirst.stock_quantity)+1),
    ]);
    await asTenant(actor,apply(collisionId,1),{code:'23505'});
    assert.deepEqual(await readStock(),afterFirst);
    assert.equal((await db.query(
      'SELECT count(*)::int AS n FROM public.purchase_order_receipt_requests WHERE receipt_id=$1',
      [collisionId],
    )).rows[0].n,0);
    assert.equal((await db.query(
      'SELECT quantity_received FROM public.purchase_order_items WHERE id=$1',
      [lineId],
    )).rows[0].quantity_received,2);

    // Sequential receipts must use the latest committed valuation, not the
    // original PO cost snapshot or stale first-receipt inventory values.
    await db.query('SAVEPOINT mkp008_sequential_native');
    try {
      await db.query('UPDATE public.purchase_order_items SET unit_cost=200 WHERE id=$1',[lineId]);
      const sequentialId=randomUUID();
      const beforeSequential=await readStock();
      await asTenant(actor,apply(sequentialId,3));
      const afterSequential=await readStock();
      const expected=(Number(beforeSequential.stock_quantity)*Number(beforeSequential.cost_price)+3*200)/
        (Number(beforeSequential.stock_quantity)+3);
      assert.equal(afterSequential.stock_quantity,beforeSequential.stock_quantity+3);
      assert.ok(Math.abs(Number(afterSequential.cost_price)-expected)<0.0000001);
      const sequentialJournal=(await db.query(historySql,[sequentialId])).rows[0];
      assert.equal(sequentialJournal.previous_stock_quantity,beforeSequential.stock_quantity);
      assert.equal(Number(sequentialJournal.previous_unit_cost),Number(beforeSequential.cost_price));
      assert.equal(Number(sequentialJournal.received_unit_cost),200);
      assert.equal(Number(sequentialJournal.new_weighted_unit_cost),Number(afterSequential.cost_price));
      assert.equal((await db.query(
        'SELECT count(*)::int AS n FROM public.purchase_receipt_cost_history WHERE receipt_id IN ($1,$2)',
        [receiptId,sequentialId],
      )).rows[0].n,2);
      await asTenant(actor,apply(sequentialId,3));
      assert.deepEqual(await readStock(),afterSequential,'Repeated sequential receipt changed stock or cost');
      assert.equal((await db.query(
        'SELECT quantity_received FROM public.purchase_order_items WHERE id=$1',[lineId],
      )).rows[0].quantity_received,5);
    } finally {
      await db.query('ROLLBACK TO SAVEPOINT mkp008_sequential_native');
      await db.query('RELEASE SAVEPOINT mkp008_sequential_native');
    }
    assert.deepEqual(await readStock(),afterFirst,
      'Sequential scenario rollback did not restore first valuation');

    // Zero opening inventory: incoming supplier unit cost must become the
    // new valuation even if old cost_price is nonzero.
    await db.query('SAVEPOINT mkp008_zero_stock_native');
    try {
      await db.query('UPDATE public.products SET stock_quantity=0,cost_price=73 WHERE id=$1',
        [actor.product]);
      await db.query('UPDATE public.purchase_order_items SET unit_cost=160 WHERE id=$1',[lineId]);
      const zeroId=randomUUID();
      await asTenant(actor,apply(zeroId,1));
      const zeroResult=await readStock();
      assert.equal(zeroResult.stock_quantity,1);
      assert.equal(Number(zeroResult.cost_price),160);
      const zeroJournal=(await db.query(historySql,[zeroId])).rows[0];
      assert.equal(zeroJournal.previous_stock_quantity,0);
      assert.equal(zeroJournal.new_stock_quantity,1);
      assert.equal(Number(zeroJournal.previous_unit_cost),73);
      assert.equal(Number(zeroJournal.received_unit_cost),160);
      assert.equal(Number(zeroJournal.new_weighted_unit_cost),160);
      await asTenant(actor,apply(zeroId,1));
      assert.deepEqual(await readStock(),zeroResult);
    } finally {
      await db.query('ROLLBACK TO SAVEPOINT mkp008_zero_stock_native');
      await db.query('RELEASE SAVEPOINT mkp008_zero_stock_native');
    }
    assert.deepEqual(await readStock(),afterFirst,
      'Zero-stock test rollback did not restore original valuation');
    assert.equal((await db.query(
      'SELECT count(*)::int AS n FROM public.purchase_receipt_cost_history WHERE receipt_id=$1',
      [receiptId],
    )).rows[0].n,1,'Separate receipt probes contaminated durable ledger fixture');
    console.log('MKP-008 native sequential and zero-stock receipt PASS: WAC, immutable journal and rollback');
    console.log('MKP-008 actual atomic candidate PASS: UUID, weighted cost, journal, tenant isolation, collision and rollback');
  } finally {
    await db.query('ROLLBACK TO SAVEPOINT mkp008_atomic_journal_probe');
    await db.query('RELEASE SAVEPOINT mkp008_atomic_journal_probe');
  }

  // MKP-008: validate the real review-only cost-history DDL on the final
  // disposable Supabase schema. All fixtures and DDL vanish on SAVEPOINT rollback.
  await db.query('SAVEPOINT mkp008_cost_history_probe');
  try {
    await db.query(readFileSync(
      new URL('./admin/mkp008_cost_history_schema.sql.example',import.meta.url),
      'utf8',
    ));
    const [actor] = tenants;
    const storeId=(await db.query(
      'SELECT current_store_id AS id FROM public.profiles WHERE user_id=$1',
      [actor.user],
    )).rows[0].id;
    const supplierId=randomUUID(), orderId=randomUUID(), lineId=randomUUID();
    const receiptId=randomUUID();
    await db.query(
      "INSERT INTO public.suppliers(id,user_id,organization_id,name) VALUES ($1,$2,$3,'Native cost journal supplier')",
      [supplierId,actor.user,actor.org],
    );
    await db.query(
      "INSERT INTO public.purchase_orders(id,organization_id,store_id,supplier_id,order_number,status) VALUES ($1,$2,$3,$4,'NATIVE-MKP008-HISTORY','sent')",
      [orderId,actor.org,storeId,supplierId],
    );
    await db.query(
      "INSERT INTO public.purchase_order_items(id,purchase_order_id,product_id,product_name,quantity_ordered,unit_cost) VALUES ($1,$2,$3,'Native cost journal',5,160)",
      [lineId,orderId,actor.product],
    );
    const journalInsert=`INSERT INTO public.purchase_receipt_cost_history
      (receipt_id,purchase_order_id,purchase_order_item_id,product_id,
       organization_id,store_id,actor_id,received_quantity,
       previous_stock_quantity,new_stock_quantity,previous_unit_cost,
       received_unit_cost,new_weighted_unit_cost)
       VALUES ($1,$2,$3,$4,$5,$6,$7,5,10,15,100,160,120)`;
    const args=[receiptId,orderId,lineId,actor.product,actor.org,storeId,actor.user];
    await db.query(journalInsert,args);
    const {rows:[saved]}=await db.query(
      'SELECT previous_unit_cost,received_unit_cost,new_weighted_unit_cost FROM public.purchase_receipt_cost_history WHERE receipt_id=$1',
      [receiptId],
    );
    assert.equal(Number(saved.previous_unit_cost),100);
    assert.equal(Number(saved.received_unit_cost),160);
    assert.equal(Number(saved.new_weighted_unit_cost),120);

    async function rejectJournalMutation(sql,parameters,code) {
      await db.query('SAVEPOINT mkp008_cost_history_denied');
      try {
        await assert.rejects(db.query(sql,parameters),{code});
      } finally {
        await db.query('ROLLBACK TO SAVEPOINT mkp008_cost_history_denied');
        await db.query('RELEASE SAVEPOINT mkp008_cost_history_denied');
      }
    }
    await rejectJournalMutation(journalInsert,args,'23505');
    await rejectJournalMutation(
      'UPDATE public.purchase_receipt_cost_history SET received_unit_cost=999 WHERE receipt_id=$1',
      [receiptId],'42501',
    );
    await rejectJournalMutation(
      'DELETE FROM public.purchase_receipt_cost_history WHERE receipt_id=$1',
      [receiptId],'42501',
    );
    await rejectJournalMutation(
      `INSERT INTO public.purchase_receipt_cost_history
       (receipt_id,purchase_order_id,purchase_order_item_id,product_id,
        organization_id,store_id,actor_id,received_quantity,
        previous_stock_quantity,new_stock_quantity,previous_unit_cost,
        received_unit_cost,new_weighted_unit_cost)
        VALUES ($1,$2,$3,$4,$5,$6,$7,5,10,99,100,160,120)`,
      [randomUUID(),orderId,lineId,actor.product,actor.org,storeId,actor.user],
      '23514',
    );
    await asTenant(actor,()=>db.query(
      'SELECT * FROM public.purchase_receipt_cost_history WHERE receipt_id=$1',
      [receiptId],
    ),{code:'42501'});
    await asTenant(actor,()=>db.query(journalInsert,[
      randomUUID(),orderId,lineId,actor.product,actor.org,storeId,actor.user,
    ]),{code:'42501'});
    assert.equal((await db.query(
      'SELECT count(*)::int AS n FROM public.purchase_receipt_cost_history',
    )).rows[0].n,1);
    console.log('MKP-008 native journal DDL PASS: insert, UUID unique, stock check, append-only and denied authenticated access');
  } finally {
    await db.query('ROLLBACK TO SAVEPOINT mkp008_cost_history_probe');
    await db.query('RELEASE SAVEPOINT mkp008_cost_history_probe');
  }

  // Test both review-only receipt SQL candidates in a disposable savepoint.
  // This does not install a migration or modify production.
  await db.query('SAVEPOINT purchase_receipt_probe');
  try {
    await db.query(readFileSync(new URL('./admin/receive_purchase_order_guard.sql.example',import.meta.url),'utf8'));
    await db.query(readFileSync(new URL('./admin/receive_purchase_order_once.sql.example',import.meta.url),'utf8'));
    const [actor, foreign]=tenants;
    const mainStore=(await db.query('SELECT current_store_id AS id FROM public.profiles WHERE user_id=$1',[actor.user])).rows[0].id;
    const supplierId=randomUUID(), orderId=randomUUID(), orderLineId=randomUUID(), receiptId=randomUUID();
    await db.query("INSERT INTO public.suppliers(id,user_id,organization_id,name) VALUES ($1,$2,$3,'Native receipt supplier')",
      [supplierId,actor.user,actor.org]);
    await db.query("INSERT INTO public.purchase_orders(id,organization_id,store_id,supplier_id,order_number,status) VALUES ($1,$2,$3,$4,'NATIVE-RECEIPT-001','sent')",
      [orderId,actor.org,mainStore,supplierId]);
    await db.query("INSERT INTO public.purchase_order_items(id,purchase_order_id,product_id,product_name,quantity_ordered,quantity_received) VALUES ($1,$2,$3,'Replay fixture',10,0)",
      [orderLineId,orderId,actor.product]);
    // Historical data audit is strictly read-only; inject an intentionally
    // foreign-tenant product on a synthetic PO line and prove it is detected.
    const auditHistorical=readFileSync(new URL('./admin/audit_purchase_receipt_historical_data.sql.example',import.meta.url),'utf8');
    const baselineAudit=(await db.query(auditHistorical)).rows;
    assert.equal(baselineAudit.length,8,'Missing historical receipt data checks');
    assert.ok(baselineAudit.every(row=>row.passed===(Number(row.affected_rows)===0)));
    const baselineOrg=Number(baselineAudit.find(row=>row.issue_code==='product_organization_mismatch').affected_rows);
    const baselineStore=Number(baselineAudit.find(row=>row.issue_code==='product_store_mismatch').affected_rows);
    await db.query('SAVEPOINT purchase_historical_bad_line');
    try {
      await db.query("INSERT INTO public.purchase_order_items(id,purchase_order_id,product_id,product_name,quantity_ordered,quantity_received) VALUES ($1,$2,$3,'Foreign tenant synthetic',1,0)",
        [randomUUID(),orderId,foreign.product]);
      const unsafe=(await db.query(auditHistorical)).rows;
      assert.equal(Number(unsafe.find(row=>row.issue_code==='product_organization_mismatch').affected_rows),baselineOrg+1);
      assert.equal(Number(unsafe.find(row=>row.issue_code==='product_store_mismatch').affected_rows),baselineStore+1);
    } finally {
      await db.query('ROLLBACK TO SAVEPOINT purchase_historical_bad_line');
      await db.query('RELEASE SAVEPOINT purchase_historical_bad_line');
    }
    assert.deepEqual((await db.query(auditHistorical)).rows,baselineAudit,
      'Read-only historical audit probe did not restore baseline counts');
    console.log('Native receipt historical audit PASS: foreign-tenant/store anomalies detected without persisting data');
    const invoke=(receipt,items,notes=null)=>()=>db.query(
      'SELECT public.receive_purchase_order_once($1,$2::jsonb,$3,$4)',
      [orderId,JSON.stringify(items),receipt,notes]
    );
    const line=(product,quantity)=>[{product_id:product,quantity}];
    const stock=async()=>(await db.query('SELECT stock_quantity FROM public.products WHERE id=$1',[actor.product])).rows[0].stock_quantity;
    const received=async()=>(await db.query('SELECT quantity_received FROM public.purchase_order_items WHERE id=$1',[orderLineId])).rows[0].quantity_received;
    const movementCount=async()=>(await db.query('SELECT count(*)::int AS n FROM public.stock_movements WHERE organization_id=$1 AND reason=$2',
      [actor.org,'Réception commande NATIVE-RECEIPT-001'])).rows[0].n;
    const initialStock=await stock();
    await asTenant(actor,invoke(receiptId,line(actor.product,2)));
    assert.equal(await stock(),initialStock+2);
    assert.equal(await received(),2);
    assert.equal(await movementCount(),1);
    await asTenant(actor,invoke(receiptId,line(actor.product,2)));
    assert.equal(await stock(),initialStock+2);
    assert.equal(await received(),2);
    assert.equal(await movementCount(),1);
    await asTenant(actor,invoke(receiptId,line(actor.product,3)),{code:'23505'});
    await asTenant(actor,invoke(receiptId,line(actor.product,2),'modified'),{code:'23505'});
    assert.equal(await stock(),initialStock+2);
    const rejectedReceipt=randomUUID();
    await asTenant(actor,invoke(rejectedReceipt,line(foreign.product,1)),{code:'22023'});
    assert.equal((await db.query('SELECT count(*)::int AS n FROM public.purchase_order_receipt_requests WHERE receipt_id=$1',[rejectedReceipt])).rows[0].n,0);
    await asTenant(actor,invoke(randomUUID(),line(actor.product,9)),{code:'22023'});
    await asTenant(actor,invoke(randomUUID(),line(actor.product,-1)),{code:'22023'});
    await asTenant(actor,invoke(randomUUID(),[...line(actor.product,1),...line(actor.product,1)]),{code:'22023'});
    assert.equal(await stock(),initialStock+2);
    const secondId=randomUUID();
    await asTenant(actor,invoke(secondId,line(actor.product,3)));
    assert.equal(await stock(),initialStock+5);
    assert.equal(await received(),5);
    assert.equal(await movementCount(),2);
    await asTenant(actor,invoke(secondId,line(actor.product,3)));
    assert.equal(await movementCount(),2);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM public.purchase_order_receipt_requests WHERE purchase_order_id=$1',[orderId])).rows[0].n,2);
    await asTenant(foreign,invoke(receiptId,line(actor.product,2)),{code:'42501'});
    assert.equal(await stock(),initialStock+5);
    console.log('Native receipt candidate PASS: idempotent retry, conflicting UUID, over-receipt, foreign product, rollback and tenant isolation');

    // Mixed-client counterexample: the legacy incremental API has no UUID.
    // A green probe demonstrates a known NO-GO, not safe coexistence.
    await db.query('SAVEPOINT receipt_mixed_client_probe');
    try {
      const beforeStock=await stock();
      const beforeReceived=await received();
      const beforeMoves=await movementCount();
      await asTenant(actor,()=>db.query(
        'SELECT public.receive_purchase_order(p_order_id=>$1::uuid,p_received_items=>$2::jsonb,p_notes=>$3::text)',
        [orderId,JSON.stringify(line(actor.product,2)),null],
      ));
      await asTenant(actor,invoke(receiptId,line(actor.product,2)));
      assert.equal(await stock(),beforeStock+2,'Legacy call bypasses UUID replay protection');
      assert.equal(await received(),beforeReceived+2);
      assert.equal(await movementCount(),beforeMoves+1);
      assert.equal((await db.query('SELECT count(*)::int AS n FROM public.purchase_order_receipt_requests WHERE purchase_order_id=$1',[orderId])).rows[0].n,2);
      console.log('Native mixed-client receipt probe: known NO-GO reproduced; legacy write bypasses UUID ledger');
    } finally {
      await db.query('ROLLBACK TO SAVEPOINT receipt_mixed_client_probe');
      await db.query('RELEASE SAVEPOINT receipt_mixed_client_probe');
    }
    assert.equal(await stock(),initialStock+5);
    assert.equal(await received(),5);
    assert.equal(await movementCount(),2);

    // Use real app_role enum labels and restore the original fixture role and
    // all stock mutations inside a local disposable savepoint.
    await db.query('SAVEPOINT receipt_role_matrix');
    try {
      const roleReceipt=randomUUID();
      const roleLine=line(actor.product,1);
      const baselineStock=await stock();
      const baselineReceived=await received();
      const baselineLedger=(await db.query('SELECT count(*)::int AS n FROM public.purchase_order_receipt_requests WHERE purchase_order_id=$1',[orderId])).rows[0].n;
      for (const forbiddenRole of ['vendeur','comptable','super_admin']) {
        await db.query('UPDATE public.user_roles SET role=$1::public.app_role WHERE user_id=$2',[forbiddenRole,actor.user]);
        await asTenant(actor,invoke(roleReceipt,roleLine),{code:'42501'});
        assert.equal(await stock(),baselineStock,`Denied ${forbiddenRole} changed stock`);
        assert.equal(await received(),baselineReceived,`Denied ${forbiddenRole} changed received quantity`);
        assert.equal((await db.query('SELECT count(*)::int AS n FROM public.purchase_order_receipt_requests WHERE purchase_order_id=$1',[orderId])).rows[0].n,baselineLedger,
          `Denied ${forbiddenRole} created a receipt key`);
      }
      await db.query("UPDATE public.user_roles SET role='manager' WHERE user_id=$1",[actor.user]);
      await asTenant(actor,invoke(roleReceipt,roleLine));
      assert.equal(await stock(),baselineStock+1);
      assert.equal(await received(),baselineReceived+1);
      await asTenant(actor,invoke(roleReceipt,roleLine));
      assert.equal(await stock(),baselineStock+1,'Manager UUID replay duplicated stock');
      assert.equal((await db.query('SELECT count(*)::int AS n FROM public.purchase_order_receipt_requests WHERE purchase_order_id=$1',[orderId])).rows[0].n,baselineLedger+1);
    } finally {
      await db.query('ROLLBACK TO SAVEPOINT receipt_role_matrix');
      await db.query('RELEASE SAVEPOINT receipt_role_matrix');
    }
    assert.equal(await received(),5,'Role matrix did not restore receipt totals');
    console.log('Native receipt role matrix PASS: vendeur/comptable/super_admin denied; manager allowed without duplicate stock');


    // Simulate the final RPC permission cutover inside THIS disposable
    // transaction only. Existing live and review candidate paths are otherwise
    // unchanged, and the outer savepoint restores their original privileges.
    const gateSql=readFileSync(new URL('./admin/audit_purchase_receipt_cutover.sql.example',import.meta.url),'utf8');
    const preflight=(await db.query(gateSql)).rows;
    assert.ok(preflight.some(check=>check.check_id==='legacy_2_authenticated_denied' && check.passed===false),
      'Go/No-Go must detect open legacy two-arg receipt RPC');
    assert.ok(preflight.some(check=>check.check_id==='legacy_3_authenticated_denied' && check.passed===false),
      'Go/No-Go must detect open legacy three-arg receipt RPC');
    for (const signature of [
      'public.receive_purchase_order(uuid,jsonb)',
      'public.receive_purchase_order(uuid,jsonb,text)',
    ]) {
      const reg=(await db.query('SELECT to_regprocedure($1) AS id',[signature])).rows[0].id;
      if (reg) await db.query(`REVOKE EXECUTE ON FUNCTION ${signature} FROM PUBLIC, anon, authenticated`);
    }
    const {rows:gateResults}=await db.query(gateSql);
    assert.ok(gateResults.length>=9,'Cutover checks missing');
    const blocked=gateResults.filter(item=>item.passed!==true);
    assert.deepEqual(blocked,[],`Native receipt RPC cutover failed: ${JSON.stringify(blocked)}`);

    // Deliberately break the gate in a nested savepoint: a client-accessible
    // old RPC or client-readable private ledger must produce a NO-GO.
    await db.query('SAVEPOINT receipt_gate_negative');
    try {
      await db.query('GRANT EXECUTE ON FUNCTION public.receive_purchase_order(uuid,jsonb,text) TO authenticated');
      await db.query('GRANT SELECT ON public.purchase_order_receipt_requests TO authenticated');
      const unsafe=(await db.query(gateSql)).rows;
      assert.ok(unsafe.some(check=>check.check_id==='legacy_3_authenticated_denied' && check.passed===false),
        'Go/No-Go must detect a re-exposed legacy three-arg RPC');
      assert.ok(unsafe.some(check=>check.check_id==='ledger_authenticated_table_access_denied' && check.passed===false),
        'Go/No-Go must detect direct authenticated access to the receipt ledger');
    } finally {
      await db.query('ROLLBACK TO SAVEPOINT receipt_gate_negative');
      await db.query('RELEASE SAVEPOINT receipt_gate_negative');
    }
    const restored=(await db.query(gateSql)).rows;
    assert.deepEqual(restored.filter(check=>check.passed!==true),[],
      'Go/No-Go must recover after unsafe grants are rolled back');
    await asTenant(actor,()=>db.query(
      'SELECT public.receive_purchase_order(p_order_id=>$1::uuid,p_received_items=>$2::jsonb,p_notes=>$3::text)',
      [orderId,JSON.stringify(line(actor.product,1)),null],
    ),{code:'42501'});
    await asTenant(actor,()=>db.query(
      'SELECT public.receive_purchase_order(p_order_id=>$1::uuid,p_items=>$2::jsonb)',
      [orderId,JSON.stringify([{id:orderLineId,quantity_received:1}])],
    ),{code:'42501'});
    // During the controlled maintenance window, stale clients must fail
    // without changing stock, receipt totals, movements or UUID ledger.
    const frozenStock=await stock();
    const frozenReceived=await received();
    const frozenMoves=await movementCount();
    const frozenLedger=(await db.query('SELECT count(*)::int AS n FROM public.purchase_order_receipt_requests WHERE purchase_order_id=$1',[orderId])).rows[0].n;
    for (let attempt=0;attempt<2;attempt++) {
      await asTenant(actor,()=>db.query(
        'SELECT public.receive_purchase_order(p_order_id=>$1::uuid,p_received_items=>$2::jsonb,p_notes=>$3::text)',
        [orderId,JSON.stringify(line(actor.product,1)),null],
      ),{code:'42501'});
      await asTenant(actor,()=>db.query(
        'SELECT public.receive_purchase_order(p_order_id=>$1::uuid,p_items=>$2::jsonb)',
        [orderId,JSON.stringify([{id:orderLineId,quantity_received:1}])],
      ),{code:'42501'});
      assert.equal(await stock(),frozenStock);
      assert.equal(await received(),frozenReceived);
      assert.equal(await movementCount(),frozenMoves);
      assert.equal((await db.query('SELECT count(*)::int AS n FROM public.purchase_order_receipt_requests WHERE purchase_order_id=$1',[orderId])).rows[0].n,frozenLedger);
    }
    const finalId=randomUUID();
    await asTenant(actor,invoke(finalId,line(actor.product,1)));
    assert.equal(await received(),6);
    assert.equal(await stock(),initialStock+6);
    await asTenant(actor,invoke(finalId,line(actor.product,1)));
    assert.equal(await stock(),initialStock+6);
    assert.equal(await received(),6);
    console.log('Native receipt cutover PASS: all Go/No-Go gates true, both legacy overloads denied and new UUID RPC remains idempotent');

    // MKP-008: execute the ACTUAL review-only weighted receipt candidate
    // over final reconstructed Supabase schema, inside a disposable savepoint.
    // No cost-history writing exists yet; the finance release remains NO-GO.
    await db.query('SAVEPOINT weighted_receipt_candidate_probe');
    try {
      await db.query(readFileSync(
        new URL('./admin/receive_purchase_order_weighted_cost_candidate.sql.example',import.meta.url),
        'utf8',
      ));
      await db.query('UPDATE public.products SET cost_price=100 WHERE id=$1',[actor.product]);
      await db.query('UPDATE public.purchase_order_items SET unit_cost=160 WHERE id=$1',[orderLineId]);
      const {rows:[start]}=await db.query(
        'SELECT stock_quantity,cost_price FROM public.products WHERE id=$1',[actor.product],
      );
      assert.equal(Number(start.cost_price),100);
      const firstWeightedId=randomUUID();
      const oldMoves=await movementCount();
      const oldReceived=await received();
      await asTenant(actor,invoke(firstWeightedId,line(actor.product,2)));
      const {rows:[weighted]}=await db.query(
        'SELECT stock_quantity,cost_price FROM public.products WHERE id=$1',[actor.product],
      );
      const reference=(Number(start.stock_quantity)*100+2*160)/(Number(start.stock_quantity)+2);
      assert.equal(weighted.stock_quantity,Number(start.stock_quantity)+2);
      assert.ok(Math.abs(Number(weighted.cost_price)-reference)<0.0000001,
        'Actual guarded receipt did not compute expected weighted average');
      assert.equal(await received(),oldReceived+2);
      assert.equal(await movementCount(),oldMoves+1);
      await asTenant(actor,invoke(firstWeightedId,line(actor.product,2)));
      assert.deepEqual((await db.query(
        'SELECT stock_quantity,cost_price FROM public.products WHERE id=$1',[actor.product],
      )).rows[0],weighted,'Replaying UUID must not recompute weighted cost');
      await asTenant(actor,invoke(firstWeightedId,line(actor.product,1)),{code:'23505'});
      await asTenant(foreign,invoke(randomUUID(),line(actor.product,1)),{code:'42501'});
      assert.deepEqual((await db.query(
        'SELECT stock_quantity,cost_price FROM public.products WHERE id=$1',[actor.product],
      )).rows[0],weighted,'Rejected requests changed guarded weighted cost');
      await db.query('UPDATE public.purchase_order_items SET unit_cost=-1 WHERE id=$1',[orderLineId]);
      const failedId=randomUUID();
      await asTenant(actor,invoke(failedId,line(actor.product,1)),{code:'22023'});
      assert.deepEqual((await db.query(
        'SELECT stock_quantity,cost_price FROM public.products WHERE id=$1',[actor.product],
      )).rows[0],weighted,'Invalid supplier cost changed product valuation');
      assert.equal((await db.query(
        'SELECT count(*)::int AS n FROM public.purchase_order_receipt_requests WHERE receipt_id=$1',
        [failedId],
      )).rows[0].n,0,'Failed receipt must not persist a UUID key');
      assert.equal(await received(),oldReceived+2);
      assert.equal(await movementCount(),oldMoves+1);
      console.log('MKP-008 actual guarded weighted receipt candidate PASS: WAC, UUID idempotence, tenant and invalid-cost rollback');
    } finally {
      await db.query('ROLLBACK TO SAVEPOINT weighted_receipt_candidate_probe');
      await db.query('RELEASE SAVEPOINT weighted_receipt_candidate_probe');
    }


  } finally {
    await db.query('ROLLBACK TO SAVEPOINT purchase_receipt_probe');
    await db.query('RELEASE SAVEPOINT purchase_receipt_probe');
  }

  // Verify the standalone atomic cutover candidate, independently of the
  // incremental candidate tests above. No permission or fixture survives.
  await db.query('SAVEPOINT purchase_receipt_bundle_probe');
  try {
    const bundle=readFileSync(new URL('./admin/receive_purchase_order_atomic_cutover.sql.example',import.meta.url),'utf8');
    const guard=readFileSync(new URL('./admin/receive_purchase_order_guard.sql.example',import.meta.url),'utf8');
    const once=readFileSync(new URL('./admin/receive_purchase_order_once.sql.example',import.meta.url),'utf8');
    assert.ok(bundle.includes(guard) && bundle.includes(once),
      'Atomic receipt cutover bundle drifted from reviewed SQL candidates');
    await db.query(bundle);
    const audit=readFileSync(new URL('./admin/audit_purchase_receipt_cutover.sql.example',import.meta.url),'utf8');
    const checks=(await db.query(audit)).rows;
    assert.ok(checks.length>=9,'Atomic receipt cutover audit is incomplete');
    assert.deepEqual(checks.filter(check=>check.passed!==true),[],
      'Atomic receipt cutover candidate failed Go/No-Go checks');
    console.log('Native atomic receipt cutover bundle PASS: reviewed SQL exact parity and all rights gates true');
  } finally {
    await db.query('ROLLBACK TO SAVEPOINT purchase_receipt_bundle_probe');
    await db.query('RELEASE SAVEPOINT purchase_receipt_bundle_probe');
  }
  return tenants;
}

// Only called in a second disposable native CI stack after the final schema
// and synthetic fixtures are committed. Both actors use authenticated SQL.
async function testNativeConcurrency(db, dbUrl, tenants) {
  // Exercise the installed forward-only SQL migration without test overrides.
  const [a,b]=tenants;
  const c1=new Client({connectionString:dbUrl.href,ssl:false});
  const c2=new Client({connectionString:dbUrl.href,ssl:false});
  let retry;
  try {
    await c1.connect();
    await c2.connect();
    for (const c of [c1,c2]) {
      await c.query('SET ROLE authenticated');
      await c.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[a.user]);
      assert.equal((await c.query('SELECT auth.uid() AS id')).rows[0].id,a.user);
      await c.query("SET statement_timeout = '15s'");
    }
    const pid1=(await c1.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    const pid2=(await c2.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    const sale=async (c,number,amount=100)=>(await c.query(
      "SELECT public.create_credit_sale_atomic($1,$2,$2,$3::jsonb,p_customer_name=>'Replay customer',p_customer_phone=>'00000001') AS id",
      [number,amount,JSON.stringify([{product_id:a.product,product_name:'Replay fixture',quantity:1,unit_price:amount,total_price:amount}])])).rows[0].id;
    const cash=async (c,number,amount=100)=>(await c.query(
      'SELECT public.create_sale_with_limit($1,$2,$2,$3::jsonb) AS id',
      [number,amount,JSON.stringify([{product_id:a.product,product_name:'Replay fixture',quantity:1,unit_price:amount,total_price:amount}])])).rows[0].id;
    async function race(number,amount=100,rollback=false,write=sale) {
      await c1.query('BEGIN');
      const winner=await write(c1,number);
      assert.ok(winner);
      retry=write(c2,number,amount).then(id=>({id}),error=>({error}));
      const deadline=Date.now()+5000;
      let blocked=false;
      while (Date.now()<deadline) {
        const {rows:[lock]}=await db.query('SELECT $1::int = ANY(pg_blocking_pids($2::int)) AS blocked',[pid1,pid2]);
        if (lock.blocked) { blocked=true; break; }
        await new Promise(resolve=>setTimeout(resolve,25));
      }
      assert.equal(blocked,true,`Native retry must wait: ${number}`);
      await c1.query(rollback?'ROLLBACK':'COMMIT');
      const result=await retry;
      retry=undefined;
      return {winner,result};
    }
    async function check(number,id,stock,balance) {
      const {rows:[state]}=await db.query(`SELECT
      (SELECT count(*)::int FROM public.sales WHERE sale_number=$5) AS sales,
      (SELECT count(*)::int FROM public.sale_items i JOIN public.sales s ON s.id=i.sale_id WHERE s.sale_number=$5) AS items,
      (SELECT count(*)::int FROM public.customer_credits WHERE organization_id=$2 AND sale_number=$5) AS credits,
      (SELECT stock_quantity FROM public.products WHERE id=$3) AS stock,
      (SELECT stock_quantity FROM public.products WHERE id=$4) AS foreign_stock,
      (SELECT total_credit::int FROM public.customers WHERE organization_id=$2 AND phone='00000001') AS balance,
      (SELECT total_amount::int FROM public.sales WHERE id=$1 AND organization_id=$2 AND sale_number=$5) AS amount`,
      [id,a.org,a.product,b.product,number]);
      assert.deepEqual(state,{sales:1,items:1,credits:1,stock,foreign_stock:19,balance,amount:100});
    }
    const first=await race('NATIVE-CONCURRENT');
    if (first.result.error) throw first.result.error;
    assert.equal(first.result.id,first.winner);
    await check('NATIVE-CONCURRENT',first.winner,17,200);
    console.log('Final committed native schema concurrency PASS: observed lock, one sale, one ledger entry, one stock decrement, scoped balance');
    // A different amount under the same key must fail after the winner commits.
    const conflict=await race('NATIVE-CONCURRENT-CONFLICT',200);
    assert.equal(conflict.result.error?.code,'23505');
    await check('NATIVE-CONCURRENT-CONFLICT',conflict.winner,16,300);
    // If the initial writer aborts, the blocked retry must create the sale.
    const aborted=await race('NATIVE-CONCURRENT-ABORT',100,true);
    if (aborted.result.error) throw aborted.result.error;
    assert.ok(aborted.result.id);
    assert.notEqual(aborted.result.id,aborted.winner);
    assert.equal((await db.query('SELECT id FROM public.sales WHERE id=$1',[aborted.winner])).rowCount,0);
    await check('NATIVE-CONCURRENT-ABORT',aborted.result.id,15,400);
    console.log('Final native conflict and abort PASS: changed amount denied, blocked retry succeeds after rollback, no duplicate ledger or stock movement');
    async function checkCash(number,id,stock) {
      const {rows:[state]}=await db.query(`SELECT
        (SELECT count(*)::int FROM public.sales WHERE organization_id=$2 AND sale_number=$3) AS sales,
        (SELECT count(*)::int FROM public.sale_items WHERE sale_id=$1) AS items,
        (SELECT count(*)::int FROM public.customer_credits WHERE organization_id=$2 AND sale_number=$3) AS credits,
        (SELECT stock_quantity FROM public.products WHERE id=$4) AS stock,
        (SELECT stock_quantity FROM public.products WHERE id=$5) AS foreign_stock,
        (SELECT total_credit::int FROM public.customers WHERE organization_id=$2 AND phone='00000001') AS balance,
        (SELECT total_amount::int FROM public.sales WHERE id=$1 AND organization_id=$2 AND sale_number=$3) AS amount`,
        [id,a.org,number,a.product,b.product]);
      assert.deepEqual(state,{sales:1,items:1,credits:0,stock,foreign_stock:19,balance:400,amount:100});
    }
    const cashReplay=await race('NATIVE-CASH-CONCURRENT',100,false,cash);
    if (cashReplay.result.error) throw cashReplay.result.error;
    assert.equal(cashReplay.result.id,cashReplay.winner);
    await checkCash('NATIVE-CASH-CONCURRENT',cashReplay.winner,14);
    const cashConflict=await race('NATIVE-CASH-CONFLICT',200,false,cash);
    assert.equal(cashConflict.result.error?.code,'23505', 'Changed amount must fail after the concurrent winner commits');
    await checkCash('NATIVE-CASH-CONFLICT',cashConflict.winner,13);
    console.log('Native permanent cash replay concurrency PASS: changed payload rejected after lock, one sale and one stock decrement');
    const cashAbort=await race('NATIVE-CASH-ABORT',100,true,cash);
    if (cashAbort.result.error) throw cashAbort.result.error;
    assert.ok(cashAbort.result.id);
    assert.notEqual(cashAbort.result.id,cashAbort.winner);
    assert.equal((await db.query('SELECT id FROM public.sales WHERE id=$1',[cashAbort.winner])).rowCount,0);
    await checkCash('NATIVE-CASH-ABORT',cashAbort.result.id,12);
    console.log('Final native cash concurrency PASS: identical replay and rollback, one stock movement each, no credit ledger');

    // Both candidates are installed only in the SECOND, disposable CI stack.
    // A real pair of authenticated connections tests the parent order lock.
    await db.query(readFileSync(new URL('./admin/receive_purchase_order_guard.sql.example',import.meta.url),'utf8'));
    await db.query(readFileSync(new URL('./admin/receive_purchase_order_once.sql.example',import.meta.url),'utf8'));
    const supplierId=randomUUID();
    await db.query("INSERT INTO public.suppliers(id,user_id,organization_id,name) VALUES ($1,$2,$3,'Concurrent receipt supplier')",
      [supplierId,a.user,a.org]);
    const mainStore=(await db.query('SELECT current_store_id FROM public.profiles WHERE user_id=$1',[a.user])).rows[0].current_store_id;
    const receiptCall=async(c,orderId,receiptId,qty)=>c.query(
      'SELECT public.receive_purchase_order_once($1,$2::jsonb,$3)',
      [orderId,JSON.stringify([{product_id:a.product,quantity:qty}]),receiptId]);
    async function receiptRace(kind,loserQty,rollback=false,differentReceiptId=false) {
      const orderId=randomUUID(),lineId=randomUUID(),receiptId=randomUUID();
      await db.query("INSERT INTO public.purchase_orders(id,organization_id,store_id,supplier_id,order_number,status) VALUES ($1,$2,$3,$4,$5,'sent')",
        [orderId,a.org,mainStore,supplierId,'NATIVE-RACE-'+kind]);
      await db.query("INSERT INTO public.purchase_order_items(id,purchase_order_id,product_id,product_name,quantity_ordered,quantity_received) VALUES ($1,$2,$3,'Replay fixture',10,0)",
        [lineId,orderId,a.product]);
      const before=(await db.query('SELECT stock_quantity FROM public.products WHERE id=$1',[a.product])).rows[0].stock_quantity;
      await c1.query('BEGIN');
      await receiptCall(c1,orderId,receiptId,2);
      retry=receiptCall(c2,orderId,differentReceiptId?randomUUID():receiptId,loserQty).then(()=>({ok:true}),error=>({error}));
      const deadline=Date.now()+5000;
      let blocked=false;
      while(Date.now()<deadline) {
        const row=(await db.query('SELECT $1::int = ANY(pg_blocking_pids($2::int)) AS blocked',[pid1,pid2])).rows[0];
        if(row.blocked) { blocked=true; break; }
        await new Promise(resolve=>setTimeout(resolve,25));
      }
      assert.equal(blocked,true,'Receipt replay must block on parent order: '+kind);
      await c1.query(rollback?'ROLLBACK':'COMMIT');
      const result=await retry;
      retry=undefined;
      const observed=(await db.query(`SELECT
        (SELECT stock_quantity FROM public.products WHERE id=$1) AS stock,
        (SELECT quantity_received FROM public.purchase_order_items WHERE id=$2) AS received,
        (SELECT count(*)::int FROM public.purchase_order_receipt_requests WHERE purchase_order_id=$3) AS ledger,
        (SELECT count(*)::int FROM public.stock_movements WHERE organization_id=$4 AND reason=$5) AS movements`,
        [a.product,lineId,orderId,a.org,'Réception commande NATIVE-RACE-'+kind])).rows[0];
      const additional=differentReceiptId && !rollback && loserQty<=8;
      assert.deepEqual(observed,{
        stock:before+(additional?2+loserQty:2),
        received:additional?2+loserQty:2,
        ledger:additional?2:1,
        movements:additional?2:1,
      });
      return result;
    }
    const identicalReceipt=await receiptRace('IDENTICAL',2);
    assert.equal(identicalReceipt.ok,true,'Identical concurrent replay should be a no-op');
    const changedReceipt=await receiptRace('CONFLICT',3);
    assert.equal(changedReceipt.error?.code,'23505','Changed concurrent receipt must be rejected');
    const abortedReceipt=await receiptRace('ABORT',2,true);
    assert.equal(abortedReceipt.ok,true,'Second actor should process after first rolls back');
    const distinctReceipt=await receiptRace('DIFFERENT-UUID',3,false,true);
    assert.equal(distinctReceipt.ok,true,'Two distinct receipt UUIDs should each add only their own quantity');
    const overReceipt=await receiptRace('OVERRECEIPT',9,false,true);
    assert.equal(overReceipt.error?.code,'22023','Concurrent distinct UUID must not overreceive after first receipt commits');
    assert.equal((await db.query('SELECT stock_quantity FROM public.products WHERE id=$1',[b.product])).rows[0].stock_quantity,19);
    console.log('Native receipt concurrency candidate PASS: observed lock, identical replay, changed payload conflict, winner rollback, two distinct UUID receipts and over-receipt rejection');

  } finally {
    // End the winner first, releasing its locks before draining the retry.
    await c1.end();
    if (retry) await retry;
    await c2.end();
  }
}

// Only a freshly initialized, unlinked local CLI stack is supported.
const status = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const api = new URL(status.API_URL);
const dbUrl = new URL(status.DB_URL);
const local = url => ['127.0.0.1','localhost'].includes(url.hostname);
const committedReplay=process.argv[3]==='--ci-committed-replay';
assert.ok(!process.argv[3] || committedReplay,'Unknown native replay mode');
assert.ok(!committedReplay || process.env.GITHUB_ACTIONS==='true','Committed replay requires disposable GitHub CI');
assert.ok(local(api) && api.protocol==='http:' && api.port==='54321');
assert.ok(local(dbUrl) && dbUrl.protocol==='postgresql:' && dbUrl.port==='54322' && dbUrl.pathname==='/postgres');
const publicKey = status.ANON_KEY ?? status.PUBLISHABLE_KEY;
const serverKey = status.SERVICE_ROLE_KEY ?? status.SECRET_KEY;
assert.ok(publicKey && serverKey, 'Local CLI keys missing');
const options = { auth: { persistSession:false, autoRefreshToken:false, detectSessionInUrl:false } };
const server = createClient(api.origin,serverKey,options);
const anonymous = createClient(api.origin,publicKey,options);
// Use only the validated local URL; never read production env credentials.
const db = new Client({connectionString:dbUrl.href,ssl:false});
await db.connect();
try {
  const {rows:[state]} = await db.query(`SELECT
    to_regclass('auth.users') IS NOT NULL AS auth_table,
    to_regclass('storage.objects') IS NOT NULL AS storage_table,
    to_regprocedure('auth.uid()') IS NOT NULL AS auth_uid,
    (SELECT count(*)=0 FROM auth.users) AS empty,
    (SELECT relrowsecurity FROM pg_class WHERE oid='public.products'::regclass) AS product_rls`);
  assert.ok(Object.values(state).every(Boolean),'Unexpected native snapshot');
  // Reconcile precisely the first two numbered migrations on real Supabase,
  // using the already-reviewed compatibility repairs. No historical source
  // edits, migration ledger entries, scheduler or later migration execution.
  const prefix=[
    '20260202072852_917790af-3d14-44e9-bcdd-d88776ced82b.sql',
    '20260207065000_da463d93-5048-43ec-bb39-482bb0ea3ab9.sql',
  ];
  const directory=new URL('../supabase/migrations/',import.meta.url);
  const numbered=readdirSync(directory).filter(n=>/^\d{14}_.+\.sql$/.test(n)).sort();
  assert.deepEqual(numbered.slice(0,prefix.length),prefix,'Historical prefix changed');
  const baseline=JSON.parse(readFileSync(new URL('./postgres-replay-known-failures.json',import.meta.url),'utf8'));
  for (const name of prefix) {
    const historical=readFileSync(new URL(name,directory),'utf8');
    const [code,hash]=baseline[name];
    assert.equal(createHash('sha256').update(historical).digest('hex'),hash);
    await db.query('BEGIN');
    try {
      await db.query('SAVEPOINT original');
      await assert.rejects(db.query(historical),{code});
      await db.query('ROLLBACK TO SAVEPOINT original');
      await repairHistoricalMigration(db,name,historical);
      await db.query('COMMIT');
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    }
  }
  const {rows:[reconciled]}=await db.query(`SELECT NOT EXISTS (SELECT 1 FROM pg_policy
    WHERE polrelid='public.user_roles'::regclass AND polcmd IN ('a','*')) AS no_role_insert,
    (SELECT relrowsecurity FROM pg_class WHERE oid='public.customers'::regclass) AS customer_rls,
    (SELECT relrowsecurity FROM pg_class WHERE oid='public.customer_credits'::regclass) AS credit_rls`);
  assert.ok(Object.values(reconciled).every(Boolean),'First native repairs did not preserve expected security');
  // The next historical prefix temporarily introduces global admin policies
  // and a single-admin constraint. Keep ALL changes uncommitted and roll them
  // back before creating any Auth identities or sending any Data API requests.
  // Each independently reviewed migration has its own pin. Never derive
  // expected checksums from the migrations being verified.
  const pinDirectory = new URL('./reviewed-migrations/', import.meta.url);
  const reviewed = readdirSync(pinDirectory).sort().map(file => {
    assert.match(file, /^\d{14}_[a-zA-Z0-9_]+\.sql\.sha256$/);
    const digest = readFileSync(new URL(file, pinDirectory), 'utf8').trim();
    assert.match(digest, /^[0-9a-f]{64}$/);
    return [file.slice(0, -'.sha256'.length), digest];
  });
  const next=[
    ['20260423040958_42cc2233-086f-4864-a7d3-64cb40a81ed5.sql','e592a50fc8d540aeb2e777c8382202efd4d09a5c143799c4433f582aeb441cea'],
    ['20260423042235_125de771-f1c8-4b67-90db-2b6d811096ca.sql','e347b905bb0996416ac1affd81c3e070419042b670d2318a317e98deaf723623'],
    ['20260424042936_db7e40cf-c001-4513-9126-a0596e12f542.sql','9dedd4c7befd8eb1f1c4b13f026daba928ad7b611ee48671dc74cb46680c3149','42P07'],
    ['20260424042947_b1941d89-89c0-4cb2-bdbc-6aaebc400cbb.sql','68891e26833fab4f1a79edf157eb39e4df6d8b99c777800fea32b01b2332153b'],
    ['20260424045251_3195f18f-7faa-4f1f-9d47-323cb8b7fac7.sql','3fb671516569685a263f7237bfbdfea768baa3a8e5aac512c6598dde69ed6499','42710'],
    ['20260425041530_c56455ad-2249-438f-b9a2-15f7f64df5e5.sql','afb2237998ef0c18f553bdabdb574cbeb0c0a59a92ab050e18f4688901be6226'],
    ['20260426042420_f2188ae3-aeea-4b23-9b02-04b4b9938345.sql','566a1a762a949822a2d8d1c32bed738ce81adff7fadcebfbaf19804017cbd15f','42710'],
    ['20260426042625_fac2f592-7105-47f9-b6d5-63e8c4135346.sql','1a843e3558ae11b55529f2d44c3a57d66432f20d127f7ba95227955104d4ddbc','skip-cron'],
    ['20260427045819_7d242cc0-26f4-4887-a0d5-d687cb78cdba.sql','e964e8e1384bed9b590930780d48d471288f54d24dc54000d6c8a96c001eb5a0'],
    ['20260612031944_ff09240b-7ecb-49e5-b88b-e9800618663b.sql','833cf9e382d1c3e26e8b7290cfc22fb2541da1ebceca7b4261004956d314b63e'],
    ['20260612031957_f26f99b1-d459-4100-876b-f11b8ebf4985.sql','49b2c232b6a48bb8d27bc4479b4a589d01db74a1af7781b0ef2fa9778c356c69'],
    ['20260612032011_a2f1b765-7ea2-46da-be0c-40a9e3e7f831.sql','85b80fee6d2d97e2bfada276097abd769e522681dfd47a3c6935fc98e42d46a9'],
    ['20260614010000_batch_update_stock_rpc.sql','d46f34ebd4cac1480d1eaf436726a4af19dcab357f093b65c644a918f7466bee'],
    ['20260614020000_add_missing_foreign_keys.sql','5def3711cd78411e400d12c9f4f21f9fdf10e4a5788d8c6af98e3066841e3433','42710'],
    ['20260614030000_tighten_rls_policies.sql','4054f1b5d9d04090ef110c28deb6f49e884245cc56e01506780470233347656f','42710'],
    ['20260614040000_grant_admin_exists_to_anon.sql','56c1f0234ce7129842a1a21b5d32c3937342abd778ec71461611196e60e8039f'],
    ['20260629010000_add_super_admin_role.sql','63240141e721f21844434de4334d26cda0a5baa26c644d58512ebb09279e5cc3'],
    ['20260629010001_store_settings_and_default_categories.sql','85b07eddff49d2297a12cde6fe80a1a61f76b2dbfd07a2801220703c0431258b'],
    ['20260629020000_add_store_category.sql','aa27c63b1248f17b77ae6cda5d82ab62243ccff7e22af7ec45ffa436eb0f640d'],
    ['20260701010000_fix_rls_self_escalation_and_super_admin.sql','352d1193ed743f0bd2923cb6223ad518ce8e61be70bc6761bd7af71ad3acf1b2'],
    ['20260701010001_phase1_security_and_rpc.sql','b9a47a91250ff04145cde8ad22e0841c58abf7fccd63131ce1e086f059173624'],
    ['20260701020000_critical_audit_fixes.sql','414d2fc4601c222a64c33c293b6b792ae93d7cd1d59e848bbd00362478517aa2'],
    ['20260701030000_high_audit_fixes.sql','afca86a04084fc1b2ce2b280e92de2065068d4af1dec97eb6973b6a16b3c80f9'],
    ['20260701040000_add_nfc_enabled_to_profiles.sql','64b237f6685239b6a3d6bd189c060427d0f2cecb3f931e2935e9e57b0f866492'],
    ['20260701050000_fix_create_full_sale_race_condition.sql','aa7347a09cc881b6b488427752fde51db829838c9582756511279fc7e536bd2c'],
    ['20260702010000_add_missing_indexes.sql','6753dfcaf0f97e9b14586919e6c55a36cc84067fd5a7cb8eb7e2294d4e5a82e0'],
    ['20260702010001_add_suppliers_table.sql','7cdf1d5723b3e33cb105df93fd66bb6b0e260cda3465412de00a94bec32ed3b9'],
    ['20260702020000_race_condition_fixes.sql','02b55a5afed0e16e34dfd93d7148550a85d5b3a064af8dcff0924819ebab128e'],
    ['20260702030000_dashboard_rpc_aggregation.sql','de0096caf6115b127f37d27afafdb4739606cc0a5b5a3a930f2a2121646c51b5'],
    ['20260702040000_data_correctness_and_performance.sql','fb31ad93c4022ee3f6ab68e969d58102ef0dbb40f96a730cb2f9394d93d5d40a'],
    ['20260702050000_org_scoping_and_shared_hooks.sql','c3e772d694939dc980d083bebb6e90e3d708750b9830c6b4fd55726d6a6f2d73'],
    ['20260702060000_add_suppliers_and_supplier_products.sql','9fc6f09a1076f19c21c3dd8f92e3d1c47b7ff5a59f7b717117b5ceea0def3702'],
    ['20260702070000_admin_multi_store_analytics.sql','135901a4190738f054740212f57a897f08f3776b76d9165224f36a3fdd9e02ed'],
    ['20260702080000_security_hardening_rpc.sql','00785fd8351a1871dff0aaf58bbb1da7d051971cc597ff4ef84b1b7ce32d97e1'],
    ['20260702090000_p0_security_remove_client_identity_params.sql','d0cd23a9aa393908e68f5b98d41a5bb1801c8a8e29e807f4e457b79cbed8b9e7'],
    ['20260702100000_fix_register_user_first_admin.sql','c5e56300a0c2e0b9228208b947a55b2748cce6a583188674e6fd5622e0b85aa7'],
    ['20260702110000_saas_foundation_plans_subscriptions.sql','efc9d2e48cf980f2b2bed35e954272a66c82b56220ceceef7b96459ca01cb43b'],
    ['20260702120000_multi_store_support.sql','b297862fd6fb072685a4ab15d9a0be78694dafe444982830fb2b4b4a7a660ec2'],
    ['20260702130000_fix_subscription_events_and_lifecycle.sql','4823d6b73e82c821bc0db886491f4afee6dba961f213696f32b723a299ca8448'],
    ['20260702130001_purchase_orders.sql','a89db37c0cbc96bdbe319678b909d745b3abcfe11938f3bf05c8d03a8685b787'],
    ['20260702140000_saas_metrics_rpcs.sql','92d93a7791bf3bf78c5a9f65a014103d44c9fce1fb75cafe4f10c85c701e3f2c'],
    ['20260702150000_onboarding_premium.sql','beba0b94a141173dab78891102c7535b0e7f871f6e58c20d1884774256e4fd4c'],
    ['20260702160000_stock_transfers.sql','5cad38a80b1625f33614a287d1258304ee9bbf869c680e815643853a3b5b0689'],
    ['20260702170000_smart_restock_suggestions.sql','fa720ff96323ef3c970b4178a3fa4a47b1a6e124b64fb254ad6be6fd59e63973'],
    ['20260702180000_loyalty_program.sql','e9d600919cd856a128042a10c3ba2714e6746ecbc64a97a8311a67361cafce16'],
    ['20260702190000_backup_restore.sql','03144e8c751ff8054075fa31a66b9f8660f6b897b5ebc27a15ae9ab45b33493a','42883'],
    ['20260702200000_support_tickets.sql','de63a4a495c900e19c17eb13df0420126d33f9a0a76d7e34be9a29ea01d8af85'],
    ['20260703010000_p0_hotfix_migrations.sql','b1acc46d4fc82a24d1b94fd750e482e8ba12aeb0d69ad5342586e02c99816c97'],
    ['20260703020000_p1_server_side_plan_enforcement.sql','f8f3762393f8aaf4a1d5bba06f9447a2a528318076b5573983194472211af097'],
    ['20260703030000_p1_grant_execute_fixes.sql','4fc88792977094d27b30f94b76ec50c6f473e64be13a55067bafc2fd6f8e5635','42883'],
    ['20260703040000_p1_sale_limit_grant_stripe_idempotency.sql','fd0db4607b04025b1749dfc3ed2008e527175fb6c379de0f4d1f0b6bbefceddb'],
    ['20260703050000_stripe_integration.sql','bd75c860e61b7666539fc1de1e3b95366a6c2d3d73f67b53d9d4dec5bebb87bd'],
    ['20260704010000_fix_missing_rpcs_v5.sql','e200be26de0abcf1a39dd6447f3ff7832bf494da3d1743651a8045e5dc845288'],
    ['20260704020000_add_stripe_customer_id_to_subscription_rpc.sql','e4908fd3ecfc287f6747784c59f1b27401fefb1976edf63ec6d7bc54acef735e'],
    ['20260704030000_add_missing_grant_execute.sql','9b0b7cae54ef112c86eee8a6aa5e73f71519352c1bfa93679b02eda8d2b986b1'],
    ['20260704040000_fix_cron_secret_and_schedules.sql','5c6a492c486460348e6652cb62f119670abe43795067be302760c8bdc783f881'],
    ['20260705010000_update_pricing_and_starter_trial.sql','b86dc12998b8d51b54b9b009acd551ef55ce2f15408da1f1bb87b139e74499ce'],
    ['20260705020000_fix_feature_access_and_trialing.sql','5e4571492a9a25198f87efb9815356d0708e86fa8a06166ee7241ad7cd2f47ff'],
    ['20260705030000_fix_super_admin_rls_and_has_role.sql','6ca5ed6c7d49ac4ba811acfa4cacabdd4ae025ad69ed9466d5c6b020c5df2431'],
    ['20260705040000_admin_subscription_management.sql','865dd755a3b23412d11fb9c58e7f9ad6258aafd331f35c6df57cee99ad0cc25d'],
    ['20260705050000_secure_manual_subscription_management.sql','754476ed61135198e704068e205f11cca9876974e9442531e0a542e68bb95e72'],
    ['20260705060000_force_row_level_security.sql','6eac6972e73efecdddcf8aadb4c4d2447f1c4309d14f80ef7a00ed95036b8f00'],
    ['20260706010000_fix_store_deletion.sql','c29648bd0cf1f4ee7a3ab95866212fad77dce24d47323212dcb3a3918db456e8'],
    ['20260706020000_increase_product_limits.sql','3c2733a98c44ed31c322ba93d4bc2d26447ae4a6e452c52b33edd71ff1b1c9c7'],
    ['20260706030000_fix_delete_organization_no_stores.sql','5f4d642f6627767173c35b2bfbdf1c585bb8e092532b0304cdb42aee8fc40df4'],
    ['20260706040000_fix_delete_organization_check_constraint.sql','127c14fc40aba428d998f0c9f5dd43c93d1d6d1761c0f0d574767851cafd8634'],
    ['20260706050000_comprehensive_audit_fix.sql','ea5b6d400a3d88b85d4026ca803f58c4c6cdbd5855f866dc49d4ec1bce20808e'],
    ['20260706060000_user_activity_tracking.sql','7b9d38795420d73c3e918a459031fb258c6a744d44a213a87947be620dfd5b00'],
    ['20260706100000_create_first_organization_rpc.sql','6518267107dfb5bf7fbe758c454b5fa795dba09afad5ebb4a0058856acdeebc1'],
    ['20260706180000_remove_unsafe_update_organization_subscription.sql','3977aa039c83ed33af269df8a464446929bcb2ccab2f10e4b29bc3bab1397521','42883'],
    ['20260706190000_enforce_store_limit_in_first_org_rpc.sql','951cb04a17c1979f0ffd9012f5baaca4d9f3eee21ae0b00b79549b444c319052'],
    ['20260706200000_fix_auth_profile_role_rls.sql','d6a3b3bf06db9a9f1a0794485850d605d6b1141acd3b5d4be1c4aaf1f38c5330'],
    ['20260707070000_auth_role_profile_bootstrap_safety.sql','b033577d77f47b8c4bea1e211f52e01d6f198157c2e36b0925b4ed7eebff933a'],
    ['20260708000000_p1_security_fixes.sql','84e8445294088612cf7b4f9b282fdce8c086be4db719aacd9add18c3a4412f4d'],
    ['20260708010000_p2_security_fixes.sql','344904a26c4675a2ec5dbd1ec702ee177d3206ffb7b65effaaa40958797685db'],
    ['20260708020000_p3_security_fixes.sql','a973fc203333fd0c9034cf91c2910ccd94eb4ee553177163bccd258b7baa58e3'],
    ['20260708030000_p3_1_create_update_updated_at_column.sql','33d10cd83ef1c1de9461266ba599035cf5a6e4f3f1a0c04c4cd740704fdbefd5'],
    ['20260708040000_tenant_isolation_user_roles_profiles.sql','076ea9b899258b0aeb2b8aca5a51ad890efb1331ab65bb90d5898d19c556e3fc'],
    ['20260708050000_fix_delete_organization_cascade.sql','b18170f83a9a696659e77d206bc640a62dbea9b5c4081b8051a18fd347391fc2'],
    ['20260708060000_fix_admin_get_all_subscriptions_type_cast.sql','fb220ab52b50294e4c1c6a224c013c46f2cc117d68101fbdee5c6734ce18200c'],
    ['20260708070000_fix_get_seller_performance_fields.sql','944c7e39e578888df45ee2a4be4d7146a417710f9783429be05a539c3529cc4f'],
    ['20260708080000_fix_rpc_returns_jsonb_global.sql','68d771fbed0ffc0761bb00bc8841b93ce3470f412bc3e03a8794750fe541f3a5'],
    ['20260708090000_fix_all_returns_table_rpcs.sql','2b5ef58d70c870086e9f26ce33f007eab2f182d906003b60225683a0146a2bbd'],
    ['20260709010000_fix_seller_activity_production.sql','788d85abe0131dad42616c97d9d53b23771442ada150e193d48349543b9a31c9','42P13'],
    ['20260711060000_fix_seller_performance_exclude_super_admin.sql','ab90baadcef0fb263724c5fc3b961baf500885c0fdf6fc2c39797f71f67875c5'],
    ['20260712120000_add_discount_amount_to_sale_rpc.sql','191f55394cac2c77e583bfe20163a667ed13cae6b19b477395cef639e43495a3'],
    ['20260712130000_enrich_reports_stats_with_margin.sql','89d0d1411770541f3eaee542af6557d70d32b39b1010292bb75c2fe2bdd98bab'],
    ['20260712140000_consolidate_create_product.sql','0a31a1f77a5f756bf43da2cfe9accb22920fe71b1b53f937b683cd40fca233d0'],
    ['20260712150000_add_missing_rpc_stubs.sql','9d049357b95734481390861d215e13db9b7081305523b5be98c5fc5bf810088c'],
    ['20260712160000_fix_check_plan_limit_jsonb_pattern.sql','53cf7a996296a737314d8503e62806e6d9c665ba2d61a6b7df356bb0ea63df0c'],
    ['20260712170000_add_description_expiry_isactive_to_products.sql','c59fc589a6de95e8962b9ea3271360aadd3bc09c20c1452e60fc81a075b1ff00'],
    ['20260712180000_CONSOLIDATED_all_critical_fixes.sql','5db1c7d526bc237c8ba571d4b49d3c84b6b285739cce79869250fe8abe0ae566','outer-transaction'],
    ['20260712190000_fix_payment_method_enum_cast.sql','b27bc1a1cc34bec554982e6ee8c83475d59fc261f3275ab304367d7a69721c81','outer-transaction'],
    ['20260712195000_harden_sales_store_scope.sql','1ed8fbc0ff0ab540b70dcfdce1308d1540d57d592638002ab673a5901b21237f','outer-transaction'],
    ['20260713100000_CLEANUP_RESET_PROJECT.sql','8c1dd99015ce1316853e5600e4ba970c12b1601285a2ef2ad7661017105f25ae','neutralized'],
    ['20260713110000_RECOVERY_CREATE_ORG.sql','f0c7a4652aa53d4992b47db93d0e080dddd211cbc864b9857f4974434b57a976','neutralized'],
    ['20260713120000_fix_create_first_organization_conflict.sql','54dc0ea277913743f1a487b0f5fbd7e0f65d05518c8a92cb300b7b5363dc4a3f'],
    ['20260713200000_FINAL_CONSOLIDATED_ALL_FIXES.sql','0e430141cff5435fb6f927a5ede2349ac1b37d2fdc047a635b2fc6af0ff997c0','outer-transaction'],
    ['20260713210000_fix_rls_policies_suppliers_expenses_customers.sql','f08735ada21c2dad0134fd89b3384ebf33af98e0349dd7b49fde423ed864e06d'],
    ['20260713220000_enable_all_features_starter.sql','781db53d40ff41257bc74230ed4528fc3ef2333655466f395a40593af13c3751'],
    ['20260713230000_add_missing_suppliers_columns.sql','25510a1cf69e5cc1f72a3651a4f2e61060065460a1ca9b5ea6346fb342471efe'],
    ['20260713240000_create_test_users.sql','2ebca1a1f10e3ba088381bb9abe4a865e440c58e5f1c6577f09b444d078490e8','neutralized'],
    ['20260713260000_clean_transactional_data.sql','21e4c03745755f0ad941cb8dfe4f4e6a56f905fea19cb7570d63b5a12f45fa58','neutralized'],
    ['20260714010000_create_pilot_plan_restore_starter.sql','149ada95d98193bcc1bdba573e66b1cd2bc9a9264e66ed0d7ec11cd8ee826d4b'],
    ['20260714020000_store_management_enhanced.sql','e0dcd7303d3006d9589e2c12083feedd602b82b072aa38b6b1c2b8aa7752b61f'],
    ['20260715040000_super_admin_create_organization.sql','cce2ea31edb1b4a26c6cdd034c74b4a8a028efffec0e6b653bef4fda1ba5cb46'],
    ['20260715050000_fix_super_admin_visibility.sql','62d8b4256a858a48c2fa473a25c81e27176f582d20a9364578acb0246177b794','42804'],
    ['20260715060000_fix_super_admin_create_organization_rpc.sql','dc61ddbf819a9cd2df88a7107def8f053e97acf0df9d743155a16eef817117f6'],
    ['20260715070000_fix_super_admin_create_organization_owner.sql','4eb04637d8afb0c29dcb00fba238026f1f32a546ec1118494f8ff9920de4d32b'],
    ['20260715080000_fix_super_admin_can_read_all_stores.sql','4151ca32d90a9d34547d4bdf59c684c9106cb6b1729f696c1eac6a984592432c'],
    ['20260715090000_fix_duplicate_store_on_org_creation.sql','100fbfd043db31a858914eb63266c852a4af73ddfc9d44dd70cf21196a43e896'],
    ['20260715100000_hide_super_admin_from_org_admins.sql','af7b6639e177250bd5fabb429014ede0767932e13e26a7e95cb48243e19155f0'],
    ['20260715110000_fix_login_broken_by_rls.sql','2dcb1829d16f2f13ee20f3fc8ffb48ba4c6f6a288e785a1886fcb4c7dcf2222e'],
    ['20260715120000_emergency_login_fix.sql','b6eec7a71d79cad7948a23625cd0a7ae4d1e5dcd201674d034a9c218b360923f','42804'],
    ['20260715200000_CONSOLIDATED_ALL_FIXES.sql','c86784f3e2c4614333b40cfafd7a9349855cdc2548301d4a8c0c9db9cce8c8e9','outer-transaction'],
    ['20260716100000_admin_analytics_advanced_rpcs.sql','e9b40e5b1387c59166ffcd5bab0deed49b8a518edc4689866cfa1be615cf8eec'],
    ['20260716120000_super_admin_rls_all_tables.sql','6adfed9213d197f4d176fe15bd4711820fa4416f67f72e65c2b69c001f7d1ebb'],
    ['20260719100000_security_fixes_audit.sql','9c2d340376285854fd7260481bd98264b0d7eac66b153172a2a57c26fe3f193c'],
    ['20260719120000_product_kpis_rpc_fixed.sql','b7e5309ac77b9eafe8aebadc6736db7842d31ce4f1cb1069c4189487dd3c481f'],
    ['20260719130000_add_sale_items_cost_price_snapshot.sql','9831e0018cc175a9c49e9c422be3e141df0ad780dd3a77e81307f95f61e5aed9'],
    ['20260719130000_product_kpis_fix_rownumber.sql','8afeb4be4b8bfd0d3639b0cb7d52733b2d07eb779e59b470ded446c166f05cfe'],
    ['20260719140000_update_create_full_sale_cost_price.sql','aaf288848c3e33a7595ef5e70f84dc5a127f30bba41cb3b8efc76ff2984cf7de'],
    ['20260719150000_enhanced_dashboard_stats_rpc.sql','a2c6002b557ac474dd936f06ca23fc81154043d70b0dd77a8feeaebbbffb55f6'],
    ['20260719160000_seller_kpis_detailed_rpc.sql','22b7a6487885bf44204280a3961e17d3af27dfa65b93b3429f54a6b37ac9370e'],
    ['20260719170000_category_kpis_rpc.sql','9586acbdee60b5472cb35fa68c5af56dec1bb1107aa82cdf8c4dd3373c5d7c9f'],
    ['20260720120000_p0_security_fix_kpi_rpcs_org_scoping.sql','7210579ebab8962f342e9c65bfeb7d32fe7446e7dda33ee3d62361421c11960d'],
    ['20260720130000_fix_kpi_rpcs_sale_items_fanout.sql','5f59d5ce16d149c05175f251967605f712b3304b6b7ab793e01d4735b564b29a'],
    ['20260720140000_fix_admin_kpis_fanout_and_bad_column.sql','ebe19e089a7961f6107decb0ccd3ff3e4ad27830be34d564f30248946c6a129e'],
    ['20260720150000_fix_create_full_sale_orphaned_overload.sql','03ac4e627e04918967b3fc01b5d13fa1375de9d78670623f8d161a4f970d9b2c'],
    ['20260720151000_OPTIONAL_backfill_sale_items_cost_price.sql','6d9313da69ecc9ac7d12760f15dc6919bf145a4080972b63cc92c7ecc336f24e'],
    ['20260720160000_reassert_hide_super_admin_from_audit_log.sql','5c69d689b97b552c8ff57be97be97d9035f71c4b0660fb2c0733433a42c841fd'],
    ['20260720170000_document_live_receive_purchase_order.sql','8eb1ede146fdb4370c2f6b3cd59d51c6b0f34449f50a65eef28d626c53823b4a'],
    ['20260720180000_document_live_generate_order_number.sql','638c621cc0bf7c88dd81424354d8cc195791ad35efc01794d524ae4bda3d2a18'],
    ['20260722100000_document_live_p1_2_drift_functions.sql','e4c97c2d0a997fb565ed399202f59ffeec1d2c7795952b31711c6dbd060ffb60'],
    ['20260722110000_fix_admin_product_ranking_rownumber.sql','7a30ef8355b911c7baa64c3037505324c58731fdd86511ef839b744e6fb5cd9f'],
    ['20260723120000_fix_customer_credit_upsert_by_phone.sql','122c35726ae044d6ee5dfc720b9973f277901be38c5bcb5fe0e8f67790c52539'],
    ['20260723130000_fix_sale_idempotency.sql','5f08f679b4a9760e4a457893eeba9d4464912f0b32a0c0a80907dba15ec5cd61'],
    ['20260723140000_fix_receive_purchase_order_partial.sql','6cca457ab54623f10b0a1457f931687e556b549d315281b189f040b9a821e645'],
    ['20260724090000_fix_seller_performance_role_cast.sql','2ed49925ca117cb0b5de3286f228da3e12b207b7396f2e7060bf39d544827118'],
    ['20260724091000_fix_org_kpis_ambiguous_column.sql','1ad2346d6992a8557a7bfa8f8d301b552110eed1c635a9fc14381e7fb8b3154b'],
    ['20260724100000_fix_organizations_update_cross_tenant.sql','13a828dc7046f258562920763fc552f95e4423ea523982fba683f7961e774e32'],
    ['20260724110000_fix_password_reset_tokens_org_scope.sql','be1916f75dac92fb0e584b2cc4eea76929c54ef44656f4fa4dc30169e9ca26a8'],
    ['20260724120000_fix_user_roles_select_org_scope.sql','deef1b76bae09502d34179b825383846ab74bbf34f95bef1917ebd1e20382e57'],
    ['20260724130000_fix_user_audit_log_insert_forgery.sql','ded60ef338ffe16015e045178623c46ca98755bfcc0ae8acbc6f07637dc1705c'],
    ['20260724140000_fix_stripe_events_rls_disabled.sql','1df8a9454f6ab34df877a713a931f8090daaf8dcd7acf89a02fa5ad844918541'],
    ['20260727150000_create_cash_register_sessions.sql','c173168e558cfd7df69c0453ee09dfd5a4051c8f992c5d94078ee1f38900a72c'],
    ['20260728190000_fix_cash_closing_expense_store_scope.sql','998475c0c5c1805800a3126d712ea6b848becf99a1a3cc8261e3a5f36331028b'],
    ['20260728193000_add_reject_cash_register_session.sql','89dfd0b462496b6dce9a05fe4d7e21bee2df7c35ecb0c5c031775ffefed49cf4'],
    ['20260731010000_add_pilot_national_to_feature_flags.sql','7bea9ec2329c3932a0dedb324819bd15a253d280b12aa8bce6f7ffa1d8700625'],
    ['20260731020000_add_mobile_money_payment_reference.sql','3101e34390feb6ba886755f5c5af8f321dc0780331245ee81a027b51b8020ca3'],
    ['20260731030000_seller_lists_exclude_non_selling_roles.sql','6109a76c6fc2825cc3ca5e9444ecf9d1455ccd849a31e92000a9bbff9ce3ced2'],
    ['20260801010000_fix_rls_super_admin_hiding_self_defeating_subquery.sql','2a8f304dc99db2c2a5f184ff677c5797220040966fb8ca45564773003fb24265'],
    ['20260801020000_fix_get_categories_missing_icon_color.sql','54bb47af45b0b4868c2e6d39e7345c54f6d71de7c7a8bef2b3afb9d4186819b8'],
    ['20260807010000_add_get_cash_closing_operators_rpc.sql','a6873ec357a271a2309de5a01c600f04d4238ddaa63e9266e93e8cab44ab67be'],
    ['20260814010000_add_financial_nonneg_constraints.sql','95a16d30760a033c528feca8a741b6ce0ce79d72791993d3d848e8477a3e78ca'],
    ['20260912000000_drop_redundant_profiles_select_simple.sql','9d4a941966c654a258a1f25ecfdf38007b98ceed7b78762d82c5d24fe881322f'],
    ['20261102100000_credit_by_phone_idempotent.sql','c0a6ff76595107fd41d8818be79d5c055845cbc6183cbdbf84a1758432d459cf','outer-transaction'],
    ['20261103160000_atomic_credit_sale.sql','ee6e24802886ca0001cefd578296afca204a14dd9639edf8a6d0e8988cc12267','outer-transaction'],
    ['20261121200439_restrict_super_admin_to_explicit_role.sql','111959f0f1fec8e687f59169fee725d3a5625096b0f5808e46f1a684f473281b'],
    ['20261121201546_harden_sale_write_tenant_scope.sql','c0302fada5808c72865a3aa88222f0df9593528f29206313c4df60861490ddc0'],
    ['20261121203512_retire_unsafe_subscription_rpcs.sql','abe79a66cd074b0ce790de4ce1e4b78c2256377cbd865b3c27d2fb4a8eb699e9'],
    ['20261121211158_harden_seller_reporting.sql','d2e5257c8e24cb059d8635065aaa62bc7ec31105dc73b59853e67ddfc7115f29'],
    ['20261121212415_restore_support_schema_and_acl.sql','969f66a8b04268a61042190aebeed953742f70f3b833df872d0818ff583fa8f3'],
    ['20261121214326_retire_unsafe_backup_rpc.sql','b3013c42bbb6cf21a73195d381ddd8258ab6405e211c9853601df027943f4f6f'],
    ['20261121222237_restrict_password_reset_token_access.sql','d34c81c0bb95fa8d72e7920a5c89ea726bd8df29982f604378c568932535620f'],
    ['20261122220633_harden_sale_product_store_scope.sql','1b80cc7284c7ad570ea861a95fcdd5b83cf69b69794218ca4337d0c477089edb'],
    ['20261122231130_harden_cash_sale_replay.sql','a0ea8b181f57a33d075bfbf498d1a3d7edf9490724ba74a930d649a71d70ac4e'],
    // MKP-004 lot T (#223): new table + consolidated view, no definer-rights,
    // org default filled server-side; exercised and rolled back like the rest.
    ['20261129210000_offline_queue_snapshots_supervision.sql','eb3c7ad73bb558dcbda92ccc2cb817f3f028e00066406c7013de0913c2e217a5'],
    // MKP-P0-006 (#261): two CREATE OR REPLACE bodies, same signatures and grants.
    ['20261130210000_stock_ledger_and_credit_payment_integrity.sql','87d1ba39a0816e19f000c853e266c79c5fb35aca5178dddb18f0f51149e85268'],
    ...reviewed,
    // G07: read-only operating-statement sums. No tax rule and no net-profit column.
    ['20261212140000_dashboard_operating_inputs.sql','c8489fe76097499ed386b7779ccb4825d2f22d37b7cb6ca0b41b461f74966ca4'],
  ];
  // G13 (#364): credit ceiling, due date, and partial-payment allocation. No transaction wrapper.
  next.push(['20261212130000_g13_credit_schedules.sql','00908f55184174cc26f62ecdc713e42721c25fd46485d791b14650bf72751665']);
  // R90-18 (#404): REVOKE on three legacy RPCs, search_path pinned on SECURITY DEFINER
  // functions owned by the migration role (extensions excluded), user_activity_logs INSERT
  // scoped to the caller's organization. No data change; idempotent.
  next.push(['20261217100000_r90_security_hardening.sql','07fd88dd2a6de7dcfaa7fe523fb98738f6a3d3538174dddae3f6816ad04367af']);
  next.push(['20261218100000_r90_inventory_counts.sql','2960d2aa18f423029d24087021e3b1f323cfc9f246f0398fadf42fe422c2ba64']);
  next.push(['20261219100000_r90_split_payment_method.sql','b1a4d1e3a230b3399b130b706b9dd396a3ef3af1d52cf4702b2a9d07ab1fee0a']);
  next.push(['20261219100100_r90_split_payments.sql','c120614928c4fa7700a2de3dcfbdaf6597986d7952c7aa95e1b379e4f74529c7']);
  next.push(['20261220100000_r90_credit_sale_return_customer.sql','447acb88b3dc4804fd9f2a255f94f166c1dbdd1b4f448a61b38240fc3e3d5ac4']);
  next.push(['20261220110000_r90_credit_refund_allocation.sql','4a0e15d36b78eea2c707c43ba2f093e50ec32bf3e8fbbd611c8d105c1fbb618c']);
  next.push(['20261221100000_r90_store_delete_or_archive.sql','9058a0a90f3e910bdc7c3c6a06bb29194a4f5c32c152fbe737bbe63e55a43e47']);
  next.push(['20261221200000_mkp018_public_whatsapp_catalog.sql','73116b5b17c55e53879a6f23157cd9f76b724db0c8151879c46bd220ab5b1dde']);
  next.push(['20261222090000_mkp011_loyalty_write_lockdown.sql','f02a3113f8c3302ba45abb638702ac95d37b76300e78a77b72a0869fb76da7b3']);
  next.push(['20261222120000_mkp011_loyalty_redeem_at_pos.sql','208f33c60bffed27c15b5e70b9177bb7cda688e5be7d9c6c6db4a231abff2419']);
  next.push(['20261222150000_mkp013_register_seller_switch.sql','81521f46be0155bb13fe26ed01f29891a13d547b1c0c8d97b6aab2d5d6289646']);
  // MKP-017 (#97): GNF price grid, public offer flag, enum-safe manual activation.
  next.push(['20261227100000_mkp017_essentiel_enum.sql','d825e0565dfa3319092ad70b356d9389d223927ea46364bbd0e37841853a0c17']);
  next.push(['20261227100100_mkp017_grille_gnf.sql','754621ce49187eca28b225e4b9a03c0b4a570a53b1c2ff53105596f38bb61f49']);
  // Monthly SaaS billing: accounts, invoices, entries. Enrolls nobody, schedules nothing.
  next.push(['20270101060000_saas_billing_invoices.sql','b654e39ceb671fdfa68daebe53c820340d1beab2866986b6194048450d81bee6']);
  // Suspended billing customers: read-only guard on every business table.
  next.push(['20270101070000_saas_billing_suspension.sql','ab9c3b45f802c839bfc5480ab1bf6de808b93a97c06aeafdaad940cd47454ae8']);
  // Billing run log and a manual scheduling function; registers no cron job itself.
  next.push(['20270101080000_saas_billing_daily_run.sql','51207d1eeb63885e659dde236973b786086a93c0cf9529e8ee88e045ef08bb39']);
  // Match SQL filename order while retaining every reviewed SHA-256 pin.
  next.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  assert.deepEqual(numbered.slice(prefix.length),next.map(([name])=>name),'New migration requires explicit native replay review');
  const policyState=async()=> (await db.query(`SELECT p.polname, c.relname, p.polcmd, p.polroles,
    pg_get_expr(p.polqual,p.polrelid) AS predicate, pg_get_expr(p.polwithcheck,p.polrelid) AS check_expr
    FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname IN ('public','storage') ORDER BY n.nspname,c.relname,p.polname`)).rows;
  const before=await policyState();
  let finalTenants;
  let committed=false;
  await db.query('BEGIN');
  try {
    for (const [name,hash,code] of next) {
      const historical=readFileSync(new URL(name,directory),'utf8');
      assert.equal(createHash('sha256').update(historical).digest('hex'),hash);
      if (name==='20260720151000_OPTIONAL_backfill_sale_items_cost_price.sql') {
        const executable=historical.replace(/^\s*--[^\n]*$/gm,'').trim();
        assert.match(executable,/^SELECT\b/i);
        assert.equal(executable.split(';').filter(s=>s.trim()).length,1);
        assert.doesNotMatch(executable,/\b(UPDATE|INSERT|DELETE|TRUNCATE)\b/i);
      }
      if (name==='20260715200000_CONSOLIDATED_ALL_FIXES.sql') {
        const {rows:[state]}=await db.query(`SELECT NOT EXISTS (SELECT 1 FROM public.stores) AS stores_empty,
          NOT EXISTS (SELECT 1 FROM public.organizations) AS organizations_empty,
          NOT EXISTS (SELECT 1 FROM public.profiles) AS profiles_empty,
          NOT EXISTS (SELECT 1 FROM public.user_roles) AS roles_empty,
          NOT EXISTS (SELECT 1 FROM auth.users) AS users_empty`);
        assert.ok(Object.values(state).every(Boolean),'Historical consolidated identity/cleanup requires empty fixture data');
      }
      if (name==='20260715090000_fix_duplicate_store_on_org_creation.sql') {
        const {rows:[state]}=await db.query(`SELECT NOT EXISTS (SELECT 1 FROM public.stores) AS stores_empty,
          NOT EXISTS (SELECT 1 FROM public.organizations) AS organizations_empty`);
        assert.ok(Object.values(state).every(Boolean),'Historical store cleanup requires empty fixture data');
      }
      if (code==='outer-transaction') {
        // Exact, digest-pinned wrappers only: preserve all SQL between them,
        // while the existing outer transaction provides atomic execution.
        const boundaries={
          '20260712180000_CONSOLIDATED_all_critical_fixes.sql':[21,593],
          '20260712190000_fix_payment_method_enum_cast.sql':[17,176],
          '20260712195000_harden_sales_store_scope.sql':[32,269],
          '20260713200000_FINAL_CONSOLIDATED_ALL_FIXES.sql':[19,371],
          '20260715200000_CONSOLIDATED_ALL_FIXES.sql':[20,323],
          '20261102100000_credit_by_phone_idempotent.sql':[35,123],
          '20261103160000_atomic_credit_sale.sql':[7,173],
        }[name];
        assert.ok(boundaries,`Unreviewed transaction wrapper: ${name}`);
        const lines=historical.split('\n');
        const [start,end]=boundaries.map(n=>n-1);
        assert.match(lines[start],/^BEGIN;\s*(?:--.*)?$/);
        assert.equal(lines[end].trim(),'COMMIT;');
        lines[start]=''; lines[end]='';
        const body=lines.join('\n');
        assert.doesNotMatch(body,/^[\t ]*(?:BEGIN|COMMIT|ROLLBACK)\s*;/im);
        await db.query('SAVEPOINT historical_wrapper');
        await db.query(body);
        await db.query('RELEASE SAVEPOINT historical_wrapper');
        if (name==='20260715200000_CONSOLIDATED_ALL_FIXES.sql') {
          const {rows:[state]}=await db.query(`SELECT prosrc FROM pg_proc WHERE oid='public.is_super_admin()'::regprocedure`);
          assert.match(state.prosrc,/owner_user_id/,'Historical owner fallback changed; reassess finding');
          console.log('Historical consolidated helper reintroduces owner privilege fallback (P0); restoring explicit role in rollback probe');
          await db.query(readFileSync(new URL('20261121200439_restrict_super_admin_to_explicit_role.sql',directory),'utf8'));
        }
        continue;
      }
      // Do not admit historical files that could close the enclosing rollback.
      assert.doesNotMatch(historical,/^[\t ]*(?:COMMIT|ROLLBACK)\s*;/im,`Explicit transaction boundary in ${name}`);
      if (code==='neutralized') {
        assert.equal(historical.replace(/^\s*--[^\n]*$/gm,'').trim(),'SELECT 1;',`Neutralized migration changed: ${name}`);
        await db.query(historical);
        continue;
      }
      if (code==='skip-cron') {
        // The exact registration has a real external HTTP target. Never run
        // it on the native stack, even in a rolled-back transaction.
        assert.equal(name,'20260426042625_fac2f592-7105-47f9-b6d5-63e8c4135346.sql');
        continue;
      }
      if (code) {
        assert.deepEqual(baseline[name].slice(0,2),[code,hash]);
        if (['20260715050000_fix_super_admin_visibility.sql','20260715120000_emergency_login_fix.sql'].includes(name)) {
          const {rows:[identity]}=await db.query(`SELECT
            NOT EXISTS (SELECT 1 FROM public.profiles) AS profiles_empty,
            NOT EXISTS (SELECT 1 FROM public.user_roles) AS roles_empty,
            NOT EXISTS (SELECT 1 FROM public.organizations) AS organizations_empty,
            NOT EXISTS (SELECT 1 FROM auth.users) AS users_empty`);
          assert.ok(Object.values(identity).every(Boolean),'Unsafe identity migration requires empty fixture data');
        }
        await db.query('SAVEPOINT original');
        await assert.rejects(db.query(historical),{code});
        await db.query('ROLLBACK TO SAVEPOINT original');
        await repairHistoricalMigration(db,name,historical);
        await db.query('RELEASE SAVEPOINT original');
      } else await db.query(historical);
    }
    // Native Supabase may grant EXECUTE directly to anon via default ACLs.
    // The historical REVOKE FROM PUBLIC does not remove that direct grant.
    const {rows:[bootstrap]}=await db.query(`SELECT
      has_function_privilege('anon','public.auth_bootstrap_status()','EXECUTE') AS anon_execute,
      NOT EXISTS (SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
        WHERE p.oid='public.auth_bootstrap_status()'::regprocedure AND a.grantee=0 AND a.privilege_type='EXECUTE') AS public_revoked`);
    assert.ok(bootstrap.public_revoked,'Historical bootstrap PUBLIC grant was not revoked');
    await db.query('SAVEPOINT bootstrap_anon');
    await db.query('SET LOCAL ROLE anon');
    await assert.rejects(db.query('SELECT * FROM public.auth_bootstrap_status()'),{code:bootstrap.anon_execute?'P0001':'42501'});
    await db.query('ROLLBACK TO SAVEPOINT bootstrap_anon');
    await db.query('RELEASE SAVEPOINT bootstrap_anon');
    // Prove the explicit remediation in the disposable transaction only.
    console.log(`Historical bootstrap direct anon EXECUTE: ${bootstrap.anon_execute}`);
    await db.query('REVOKE EXECUTE ON FUNCTION public.auth_bootstrap_status() FROM anon');
    const {rows:[contracts]}=await db.query(`SELECT
      to_regclass('public.idx_single_admin') IS NULL AS legacy_index_removed,
      public.resolve_stock_conflict(10,7,8)=5 AND public.resolve_stock_conflict(10,0,2)=0 AS stock_delta,
      EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.organizations'::regclass AND attname='default_tax_rate' AND NOT attisdropped) AS tax,
      NOT has_function_privilege('anon','public.is_user_active(uuid)','EXECUTE') AS private_status,
      has_function_privilege('service_role','public.is_user_active(uuid)','EXECUTE') AS service_status,
      has_function_privilege('anon','public.admin_exists()','EXECUTE') AS signup,
      EXISTS (SELECT 1 FROM pg_policy WHERE polrelid='public.password_reset_tokens'::regclass AND polname='admins_view_reset_tokens_org') AS token_scope,
      EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.stock_movements'::regclass AND contype='f' AND confrelid='public.sales'::regclass AND convalidated) AS sale_fk,
      (SELECT relrowsecurity FROM pg_class WHERE oid='public.suppliers'::regclass) AS supplier_rls,
      EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='suppliers') AS supplier_realtime,
      EXISTS (SELECT 1 FROM pg_policy WHERE polrelid='storage.objects'::regclass AND polname='org_admins_upload_logos') AS logo_policy,
      to_regprocedure('public.adjust_product_stock(uuid,text,integer,text)') IS NOT NULL AND
        to_regprocedure('public.adjust_product_stock(uuid,text,integer,text,uuid,uuid)') IS NULL AS adjust_stock,
      to_regprocedure('public.get_dashboard_stats(timestamptz,timestamptz,timestamptz,timestamptz)') IS NOT NULL AND
        to_regprocedure('public.get_dashboard_stats(uuid,timestamptz,timestamptz,timestamptz,timestamptz)') IS NULL AS dashboard,
      (SELECT count(*)=6 AND bool_and(relrowsecurity) FROM pg_class WHERE oid IN
        ('public.stores'::regclass,'public.subscriptions'::regclass,'public.purchase_orders'::regclass,
         'public.stock_transfers'::regclass,'public.loyalty_accounts'::regclass,'public.loyalty_transactions'::regclass)) AS business_rls,
      (SELECT count(*)=4 AND bool_and(relrowsecurity) FROM pg_class WHERE oid IN
        ('public.backups'::regclass,'public.support_tickets'::regclass,'public.support_ticket_messages'::regclass,'public.stripe_events'::regclass)) AS operational_rls,
      NOT has_table_privilege('authenticated','public.backups','SELECT') AND NOT has_table_privilege('anon','public.backups','SELECT') AS private_backups,
      NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('create_backup','restore_backup')) AS legacy_backup_absent,
      (SELECT count(*)=2 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename IN ('support_tickets','support_ticket_messages')) AS support_realtime,
      (SELECT count(*)=6 AND bool_and(relrowsecurity AND relforcerowsecurity) FROM pg_class WHERE oid IN
        ('public.organizations'::regclass,'public.products'::regclass,'public.sales'::regclass,
         'public.customer_credits'::regclass,'public.subscriptions'::regclass,'public.backups'::regclass)) AS forced_rls,
      to_regprocedure('public.admin_update_organization_subscription(uuid,text,text,text,text)') IS NOT NULL AS manual_subscription_rpc,
      to_regprocedure('public.check_feature_access(text)') IS NOT NULL AND to_regprocedure('public.check_plan_limit(text)') IS NOT NULL AS plan_checks,
      to_regprocedure('public.update_organization_subscription(text,text,text)') IS NULL AND
        to_regprocedure('public.select_plan(text)') IS NULL AND
        pg_get_function_result('public.ensure_user_has_organization(text)'::regprocedure)='uuid' AS subscription_rpc_retirement,
      pg_get_function_result('public.receive_purchase_order(uuid,jsonb,text)'::regprocedure)='void' AND
        pg_get_function_result('public.generate_order_number(text)'::regprocedure)='text' AS purchase_order_drift,
      EXISTS (SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.customers_org_phone_unique') AND indrelid='public.customers'::regclass AND indisunique AND indisvalid AND indpred IS NOT NULL AND pg_get_indexdef(indexrelid) LIKE '%(organization_id, phone)%') AS phone_unique,
      EXISTS (SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.sales_org_sale_number_unique') AND indrelid='public.sales'::regclass AND indisunique AND indisvalid AND indpred IS NULL AND pg_get_indexdef(indexrelid) LIKE '%(organization_id, sale_number)%') AS sale_unique,
      pg_get_function_result('public.increment_customer_credit_by_phone(text,text,numeric,uuid,text)'::regprocedure)='uuid' AS phone_credit_contract,
      to_regprocedure('public.create_first_organization(text,text,text,public.store_category,text,text)') IS NULL AS obsolete_onboarding_rpc_absent,
      (SELECT relrowsecurity FROM pg_class WHERE oid='public.user_activity_logs'::regclass) AS activity_rls,
      (SELECT count(*)=2 AND bool_and(confdeltype='n' AND convalidated) FROM pg_constraint
        WHERE conrelid='public.stock_transfers'::regclass AND conname IN ('stock_transfers_from_store_id_fkey','stock_transfers_to_store_id_fkey')) AS transfer_fk,
      NOT has_function_privilege('anon','public.auth_bootstrap_status()','EXECUTE') AND
        has_function_privilege('authenticated','public.auth_bootstrap_status()','EXECUTE') AS bootstrap_acl,
      EXISTS (SELECT 1 FROM pg_policy WHERE polrelid='public.stripe_events'::regclass AND polname='stripe_events_service_role'
        AND polroles=ARRAY['service_role'::regrole::oid]) AS stripe_service_policy,
      (SELECT count(*)=2 AND bool_and(relrowsecurity AND relforcerowsecurity) FROM pg_class WHERE oid IN
        ('public.whatsapp_config'::regclass,'public.whatsapp_message_logs'::regclass)) AS whatsapp_rls,
      EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.user_activity_logs'::regclass AND attname='action' AND atttypid='public.app_activity_action'::regtype AND NOT attisdropped)
        AND to_regprocedure('public.log_user_activity(text,text,jsonb)') IS NULL AS activity_enum,
      EXISTS (SELECT 1 FROM pg_policy WHERE polrelid='public.profiles'::regclass AND polname='profiles_select_scoped') AND
        EXISTS (SELECT 1 FROM pg_policy WHERE polrelid='public.user_roles'::regclass AND polname='user_roles_select_scoped') AS scoped_policies,
      pg_get_function_result('public.get_seller_performance(timestamptz,timestamptz)'::regprocedure) LIKE 'TABLE(%' AND
        pg_get_function_result('public.get_seller_activities(uuid,integer)'::regprocedure) LIKE 'TABLE(%' AS seller_table_contract,
      pg_get_function_result('public.get_organization_subscription()'::regprocedure)='jsonb' AND
        pg_get_function_result('public.check_feature_access(text)'::regprocedure)='jsonb' AND
        pg_get_function_result('public.check_plan_limit(text)'::regprocedure)='jsonb' AS subscription_json_contract,
      pg_get_function_result('public.create_sale_with_limit(text,numeric,numeric,jsonb,numeric,text,numeric,numeric,text,text,text,numeric,uuid,text,jsonb)'::regprocedure)='uuid' AND
        to_regprocedure('public.create_sale_with_limit(text,numeric,numeric,jsonb,numeric,text,numeric,numeric,text,text,text,numeric,uuid,text)') IS NULL AND
        to_regprocedure('public.create_sale_with_limit(text,numeric,numeric,jsonb,numeric,text,numeric,numeric,text,text,text,numeric,uuid)') IS NULL AND
        to_regprocedure('public.create_sale_with_limit(text,numeric,numeric,jsonb,numeric,text,numeric,numeric,text,text,text,numeric)') IS NULL AND
        to_regprocedure('public.create_sale_with_limit(text,numeric,numeric,jsonb,numeric,text,numeric,numeric,text,text,text)') IS NULL AS store_sale_contract,
      pg_get_function_result('public.create_full_sale(uuid,uuid,text,numeric,numeric,jsonb,numeric,text,numeric,numeric,text,text,text,numeric,uuid,text)'::regprocedure)='uuid' AND
        to_regprocedure('public.create_full_sale(uuid,uuid,text,numeric,numeric,jsonb,numeric,text,numeric,numeric,text,text,text,numeric,uuid)') IS NULL AS full_store_sale_contract,
      EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.sales'::regclass AND attname='payment_reference' AND atttypid='text'::regtype AND NOT attnotnull AND NOT attisdropped) AS payment_reference,
      (SELECT count(*)>0 AND bool_and(coalesce('pilot_national'=ANY(allowed_plans),false)) FROM public.feature_flags) AS pilot_flag_access,
      pg_get_function_result('public.get_categories()'::regprocedure) LIKE '%icon text, color text,%is_default boolean%' AS categories_metadata,
      pg_get_function_result('public.get_reports_stats(uuid,timestamptz,timestamptz)'::regprocedure)='jsonb' AS reports_contract,
      pg_get_function_result('public.create_product(text,numeric,uuid,text,text,integer,integer,numeric,uuid,uuid,text,text,boolean)'::regprocedure)='uuid' AS product_contract,
      pg_get_function_result('public.create_first_organization(text,text,text,text,text,text)'::regprocedure)='uuid' AND
        (SELECT count(*)=1 FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='create_first_organization') AND
        has_function_privilege('authenticated','public.create_first_organization(text,text,text,text,text,text)','EXECUTE') AS onboarding_text_contract,
      (SELECT count(*)=12 AND bool_and(polroles=ARRAY['authenticated'::regrole::oid] AND
        CASE WHEN polcmd='a' THEN polwithcheck IS NOT NULL ELSE polqual IS NOT NULL END)
        FROM pg_policy WHERE polrelid IN ('public.suppliers'::regclass,'public.expenses'::regclass,'public.customers'::regclass)
        AND polname IN ('suppliers_select_own_org','suppliers_insert_scoped','suppliers_update_scoped','suppliers_delete_scoped',
          'expenses_select_own_org','expenses_insert_scoped','expenses_update_scoped','expenses_delete_scoped',
          'customers_select_own_org','customers_insert_scoped','customers_update_scoped','customers_delete_scoped')) AS business_policy_catalog,
      EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.products'::regclass AND conname='products_stock_quantity_nonneg' AND convalidated) AS stock_nonnegative,
      to_regprocedure('public.has_role(uuid,text)') IS NOT NULL AS text_role_helper,
      (SELECT count(*)=5 AND bool_and(proretset) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN
        ('get_admin_users_per_org','get_admin_seller_performance','get_admin_org_kpis','get_admin_global_kpis','get_admin_product_ranking_detailed')) AS admin_analytics_contract,
      EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.sale_items'::regclass AND attname='cost_price' AND atttypid='numeric'::regtype AND NOT attisdropped) AND
        EXISTS (SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.idx_sale_items_cost_price') AND indisvalid AND indrelid='public.sale_items'::regclass) AS historical_cost_storage,
      pg_get_function_result('public.get_product_kpis_by_period(text,uuid)'::regprocedure) LIKE 'TABLE(%' AND
        pg_get_function_result('public.get_enhanced_dashboard_stats(text,uuid)'::regprocedure) LIKE 'TABLE(%' AS product_dashboard_contract,
      to_regprocedure('public.create_full_sale(text,numeric,numeric,jsonb,numeric,text,numeric,numeric,text,text,text)') IS NULL AS orphan_cost_sale_overload_removed,
      (SELECT count(*)=8 FROM pg_attribute WHERE attrelid='public.suppliers'::regclass AND NOT attisdropped AND
        attname IN ('city','country','notes','email','address','phone','is_active','store_id')) AS supplier_columns,
      EXISTS (SELECT 1 FROM public.plans WHERE id='pilot_national' AND has_supplier_management AND has_offline_advanced AND has_loyalty_program) AS pilot_features,
      EXISTS (SELECT 1 FROM public.plans WHERE id='starter' AND NOT has_supplier_management AND NOT has_offline_advanced AND NOT has_loyalty_program AND max_stores=1 AND max_users=2 AND max_products=2000 AND max_sales_per_month=500) AS starter_commercial_limits,
      pg_get_function_result('public.delete_store(uuid)'::regprocedure)='jsonb' AND
        pg_get_function_result('public.create_store(uuid,text,text,public.store_category,text,text,text)'::regprocedure)='uuid' AS store_management_contract,
      (SELECT count(*)=2 FROM pg_attribute WHERE attrelid='public.stores'::regclass AND NOT attisdropped AND attname IN ('city','address') AND atttypid='text'::regtype) AS store_address_columns,
      pg_get_function_result('public.super_admin_create_organization(text,text,text,text,text,text,text,text)'::regprocedure)='TABLE(org_id uuid, store_id uuid, success boolean, error text)' AS admin_org_contract,
      EXISTS (SELECT 1 FROM pg_proc WHERE oid='public.is_super_admin()'::regprocedure AND prosrc LIKE '%user_roles%' AND prosrc NOT LIKE '%owner_user_id%') AS explicit_admin_role,
      EXISTS (SELECT 1 FROM pg_policy WHERE polrelid='public.stores'::regclass AND polname='stores_select_org_member' AND polroles=ARRAY['authenticated'::regrole::oid] AND pg_get_expr(polqual,polrelid) LIKE '%is_super_admin()%') AS store_visibility_policy,
      (SELECT count(*)=2 AND bool_and(polroles=ARRAY['authenticated'::regrole::oid] AND polcmd='r' AND
        pg_get_expr(polqual,polrelid) LIKE '%auth.uid()%' AND pg_get_expr(polqual,polrelid) LIKE '%is_super_admin()%') FROM pg_policy
        WHERE (polrelid='public.profiles'::regclass AND polname='profiles_select_scoped') OR
        (polrelid='public.user_roles'::regclass AND polname='user_roles_select_scoped')) AS repaired_login_policies,
      EXISTS (SELECT 1 FROM pg_policy WHERE polrelid='public.user_audit_log'::regclass AND polname='admins_view_audit_log') AS audit_scope_policy,
      (SELECT count(*)=3 FROM pg_attribute WHERE attrelid='public.products'::regclass AND NOT attisdropped AND
        ((attname='description' AND atttypid='text'::regtype) OR (attname='expiry_date' AND atttypid='date'::regtype) OR
         (attname='is_active' AND atttypid='boolean'::regtype))) AS product_columns`);
    for (const [name,passed] of Object.entries(contracts)) assert.equal(passed,true,`Historical prefix contract mismatch: ${name}`);
    // The forward-only sale repair supersedes the historical unscoped predicate.
    const {rows:[historicalSale]}=await db.query(`SELECT prosecdef, prosrc FROM pg_proc
      WHERE oid='public.create_full_sale(uuid,uuid,text,numeric,numeric,jsonb,numeric,text,numeric,numeric,text,text,text,numeric,uuid,text)'::regprocedure`);
    assert.ok(historicalSale.prosecdef);
    const stockUpdate=historicalSale.prosrc.match(/UPDATE public\.products\s+SET[\s\S]*?;/i)?.[0];
    assert.ok(stockUpdate,'Historical sale stock update not found');
    assert.match(stockUpdate,/organization_id = p_organization_id/i);
    assert.match(historicalSale.prosrc,/p_user_id IS DISTINCT FROM auth.uid\(\)/i);
    assert.match(historicalSale.prosrc,/p_organization_id IS DISTINCT FROM public\.get_user_organization_id\(\)/i);
    assert.ok(historicalSale.prosrc.indexOf('IF auth.uid() IS NULL') < historicalSale.prosrc.indexOf('SELECT * INTO v_existing_sale'));
    const {rows:[saleAcl]}=await db.query(`SELECT NOT has_function_privilege('anon',oid,'EXECUTE') AND NOT has_function_privilege('authenticated',oid,'EXECUTE') AS private FROM pg_proc WHERE oid='public.create_full_sale(uuid,uuid,text,numeric,numeric,jsonb,numeric,text,numeric,numeric,text,text,text,numeric,uuid,text)'::regprocedure`);
    assert.ok(saleAcl.private);
    assert.match(stockUpdate,/store_id IS NOT DISTINCT FROM v_resolved_store_id/i);
    assert.match(historicalSale.prosrc,/FROM public\.products\s+WHERE id = [\s\S]*?AND organization_id = p_organization_id AND store_id IS NOT DISTINCT FROM v_resolved_store_id;/i);
    console.log('Forward sale repair scopes stock to tenant and store and denies direct browser execution.');
    assert.match(historicalSale.prosrc,/cost_price/);
    assert.match(historicalSale.prosrc,/NULLIF\(TRIM\(p_payment_reference\), ''\)/i);
    const {rows:[paymentWrapper]}=await db.query(`SELECT prosrc,pronargdefaults FROM pg_proc WHERE oid='public.create_sale_with_limit(text,numeric,numeric,jsonb,numeric,text,numeric,numeric,text,text,text,numeric,uuid,text,jsonb)'::regprocedure`);
    // R90-06: p_payments (split tenders) is the 11th defaulted argument.
    assert.equal(paymentWrapper.pronargdefaults,11);
    assert.match(paymentWrapper.prosrc,/normalize_split_payments\(p_payments/i);
    assert.match(paymentWrapper.prosrc,/p_payment_reference\s*\n\s*\);/i);
    assert.match(historicalSale.prosrc,/RETURN v_existing_sale\.id;/i);
    assert.match(historicalSale.prosrc,/jsonb_agg\(line ORDER BY line\)/i);
    assert.match(historicalSale.prosrc,/Conflit de rejeu de vente/i);
    assert.match(historicalSale.prosrc,/EXCEPTION WHEN unique_violation THEN/i);
    const {rows:[phoneCredit]}=await db.query(`SELECT prosecdef,prosrc FROM pg_proc WHERE oid='public.increment_customer_credit_by_phone(text,text,numeric,uuid,text)'::regprocedure`);
    assert.ok(phoneCredit.prosecdef);
    assert.match(phoneCredit.prosrc,/ON CONFLICT \(organization_id, phone\)/i);
    assert.match(phoneCredit.prosrc,/is_member_of_organization\(p_organization_id\)/i);
    assert.match(phoneCredit.prosrc,/RETURN v_existing_customer_id;/i);
    assert.match(phoneCredit.prosrc,/EXCEPTION WHEN unique_violation THEN/i);
    assert.ok(phoneCredit.prosrc.indexOf('INSERT INTO public.customer_credits') < phoneCredit.prosrc.indexOf('UPDATE public.customers'));
    const {rows:[creditContracts]}=await db.query(`SELECT
      EXISTS (SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.customer_credits_org_sale_number_credit_unique') AND indisunique AND indisvalid AND indpred IS NOT NULL AND indrelid='public.customer_credits'::regclass) AS ledger_unique,
      NOT has_function_privilege('anon','public.create_credit_sale_atomic(text,numeric,numeric,jsonb,numeric,text,numeric,numeric,text,text,text,numeric,uuid,text)','EXECUTE') AND has_function_privilege('authenticated','public.create_credit_sale_atomic(text,numeric,numeric,jsonb,numeric,text,numeric,numeric,text,text,text,numeric,uuid,text)','EXECUTE') AS atomic_acl,
      NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid='public.profiles'::regclass AND polname='profiles_select_simple') AS redundant_policy_removed`);
    for (const [name,passed] of Object.entries(creditContracts)) assert.equal(passed,true,`Credit/security contract: ${name}`);
    const {rows:[atomicCredit]}=await db.query(`SELECT prosrc,pg_get_function_result(oid) AS result FROM pg_proc WHERE oid='public.create_credit_sale_atomic(text,numeric,numeric,jsonb,numeric,text,numeric,numeric,text,text,text,numeric,uuid,text)'::regprocedure`);
    assert.equal(atomicCredit.result,'uuid');
    assert.match(atomicCredit.prosrc,/v_user_id IS NULL OR v_org_id IS NULL/i);
    assert.match(atomicCredit.prosrc,/FOR UPDATE/i);
    assert.match(atomicCredit.prosrc,/p_payment_method IS DISTINCT FROM 'credit'/i);
    assert.match(atomicCredit.prosrc,/public\.create_sale_with_limit\(/i);
    assert.match(atomicCredit.prosrc,/INSERT INTO public\.customer_credits/i);
    assert.match(atomicCredit.prosrc,/UPDATE public\.customers/i);
    const {rows:[financial]}=await db.query(`SELECT count(*)::int AS count FROM pg_constraint WHERE contype='c' AND convalidated AND ((conrelid='public.sales'::regclass AND conname IN ('sales_total_amount_nonneg','sales_subtotal_nonneg','sales_amount_paid_nonneg','sales_discount_amount_nonneg','sales_change_amount_nonneg','sales_tax_amount_nonneg')) OR (conrelid='public.sale_items'::regclass AND conname IN ('sale_items_quantity_positive','sale_items_unit_price_nonneg','sale_items_total_price_nonneg','sale_items_cost_price_nonneg')) OR (conrelid='public.expenses'::regclass AND conname='expenses_amount_positive') OR (conrelid='public.products'::regclass AND conname IN ('products_price_nonneg','products_cost_price_nonneg')))`);
    assert.equal(financial.count,13);
    const {rows:[operators]}=await db.query(`SELECT prosrc,pg_get_function_result(oid) AS result FROM pg_proc WHERE oid='public.get_cash_closing_operators(uuid)'::regprocedure`);
    assert.equal(operators.result,'TABLE(user_id uuid, owner_name text)');
    assert.match(operators.prosrc,/ur\.role IN \('admin', 'manager', 'vendeur'\)/i);
    assert.match(operators.prosrc,/public\.get_user_organization_id\(\) = p_organization_id/i);
    console.log('Atomic credit and phone-ledger replay guards present; cash operator NULL membership and legacy replay payload mismatch remain open findings.');
    const {rows:costFunctions}=await db.query(`SELECT proname, prosecdef, prosrc FROM pg_proc WHERE oid IN (
      'public.get_product_kpis_by_period(text,uuid)'::regprocedure,
      'public.get_seller_kpis_detailed(text,uuid)'::regprocedure,
      'public.get_category_kpis(text,uuid)'::regprocedure,
      'public.get_enhanced_dashboard_stats(text,uuid)'::regprocedure)`);
    assert.equal(costFunctions.length,4);
    for (const f of costFunctions) {
      assert.ok(f.prosecdef);
      assert.match(f.prosrc,/IF public\.is_super_admin\(\) THEN\s*v_org_id := p_organization_id;\s*ELSE\s*v_org_id := public\.get_user_organization_id\(\);/i);
      assert.match(f.prosrc,/v_org_id IS NULL OR/i);
      if (f.proname==='get_seller_kpis_detailed') assert.match(f.prosrc,/IF v_org_id IS NULL OR NOT public\.is_member_of_organization\(v_org_id\)/i);
      if (['get_seller_kpis_detailed','get_enhanced_dashboard_stats'].includes(f.proname)) assert.match(f.prosrc,/sale_items_agg AS/i);
    }
    console.log('Seller KPI now rejects missing tenant; other three KPI routines retain nullable tenant risk.');
    const {rows:[ranking]}=await db.query(`SELECT prosrc FROM pg_proc WHERE oid='public.get_admin_product_ranking_detailed(text,uuid,integer)'::regprocedure`);
    assert.match(ranking.prosrc,/ranked AS \(/i);
    assert.match(ranking.prosrc,/WHERE r\.rank_top <= p_limit/i);
    assert.match(ranking.prosrc,/WHERE s2\.created_at >= v_start_date/i);
    assert.match(ranking.prosrc,/pr\.stock_quantity::NUMERIC/i);
    const {rows:[audit]}=await db.query(`SELECT pg_get_expr(polqual,polrelid) AS predicate FROM pg_policy WHERE polrelid='public.user_audit_log'::regclass AND polname='admins_view_audit_log'`);
    assert.match(audit.predicate,/get_user_organization_id/);
    assert.match(audit.predicate,/super_admin/);
    assert.match(audit.predicate,/NOT is_user_super_admin\(actor_id\)/i);
    const {rows:[profilesScope]}=await db.query(`SELECT pg_get_expr(polqual,polrelid) AS predicate FROM pg_policy WHERE polrelid='public.profiles'::regclass AND polname='profiles_select_scoped'`);
    assert.match(profilesScope.predicate,/NOT is_user_super_admin\(user_id\)/i);
    const {rows:sellerLists}=await db.query(`SELECT prosrc FROM pg_proc WHERE oid IN ('public.get_seller_performance(timestamptz,timestamptz)'::regprocedure,'public.get_seller_kpis_detailed(text,uuid)'::regprocedure)`);
    assert.equal(sellerLists.length,2);
    for (const f of sellerLists) assert.match(f.prosrc,/IN \('admin', 'manager', 'vendeur'\)/i);
    const {rows:[receipt]}=await db.query(`SELECT prosrc FROM pg_proc WHERE oid='public.receive_purchase_order(uuid,jsonb,text)'::regprocedure`);
    assert.match(receipt.prosrc,/organization_id = v_org_id/);
    assert.match(receipt.prosrc,/SET quantity_received = LEAST\(/i);
    assert.match(receipt.prosrc,/CASE WHEN v_all_received THEN 'received' ELSE 'partial' END/i);
    assert.match(receipt.prosrc,/stock_quantity = stock_quantity \+ \(v_item->>'quantity'\)::INTEGER/i);
    const {rows:[orgPolicy]}=await db.query(`SELECT pg_get_expr(polqual,polrelid) AS predicate,pg_get_expr(polwithcheck,polrelid) AS check_expr FROM pg_policy WHERE polrelid='public.organizations'::regclass AND polname='admin_can_update_org' AND polcmd='w' AND polroles=ARRAY['authenticated'::regrole::oid]`);
    for (const predicate of [orgPolicy.predicate,orgPolicy.check_expr]) assert.match(predicate,/id = get_user_organization_id\(\)/i);
    const {rows:securityPolicies}=await db.query(`SELECT polname,polcmd,pg_get_expr(polqual,polrelid) AS predicate,pg_get_expr(polwithcheck,polrelid) AS check_expr FROM pg_policy WHERE polroles=ARRAY['authenticated'::regrole::oid] AND ((polrelid='public.password_reset_tokens'::regclass AND polname IN ('admins_insert_reset_tokens','admins_update_reset_tokens')) OR (polrelid='public.user_roles'::regclass AND polname='user_roles_select_scoped') OR (polrelid='public.user_audit_log'::regclass AND polname='admins_insert_audit_log') OR (polrelid='public.stripe_events'::regclass AND polname='stripe_events_select_authenticated'))`);
    assert.equal(securityPolicies.length,5);
    for (const policy of securityPolicies) {
      const predicate=policy.polcmd==='a'?policy.check_expr:policy.predicate;
      if (policy.polname==='admins_insert_audit_log') assert.match(predicate,/actor_id = auth.uid\(\)/i);
      else if (policy.polname==='user_roles_select_scoped') assert.match(predicate,/get_organization_id_of_user\(user_id\) = get_user_organization_id\(\)/i);
      else assert.match(predicate,/organization_id = get_user_organization_id\(\)/i);
    }
    const {rows:[cashSecurity]}=await db.query(`SELECT
      (SELECT bool_and(relrowsecurity AND relforcerowsecurity) FROM pg_class WHERE oid IN ('public.stripe_events'::regclass,'public.cash_register_sessions'::regclass)) AS forced_rls,
      NOT has_table_privilege('authenticated','public.stripe_events','INSERT,UPDATE,DELETE') AND NOT has_table_privilege('authenticated','public.cash_register_sessions','INSERT,UPDATE,DELETE') AS no_direct_write,
      EXISTS (SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.uniq_open_cash_session_per_user_store') AND indisunique AND indisvalid AND indpred IS NOT NULL AND indrelid='public.cash_register_sessions'::regclass) AS unique_session,
      pg_get_function_result('public.open_cash_register_session(uuid,numeric,text)'::regprocedure)='uuid' AND pg_get_function_result('public.close_cash_register_session(uuid,numeric,text)'::regprocedure)='jsonb' AND pg_get_function_result('public.approve_cash_register_session(uuid,text)'::regprocedure)='void' AND pg_get_function_result('public.get_cash_closing_summary(uuid)'::regprocedure)='jsonb' AS cash_rpc`);
    for (const [name,passed] of Object.entries(cashSecurity)) assert.equal(passed,true,`Cash/security contract: ${name}`);
    const {rows:[cashSummary]}=await db.query(`SELECT prosrc FROM pg_proc WHERE oid='public.get_cash_closing_summary(uuid)'::regprocedure`);
    assert.match(cashSummary.prosrc,/FROM public\.expenses\s+WHERE organization_id = v_session\.organization_id\s+AND \(v_session\.store_id IS NULL OR store_id = v_session\.store_id\)/i);
    assert.match(cashSummary.prosrc,/v_session\.organization_id <> v_org_id/i);
    const {rows:[rejectCash]}=await db.query(`SELECT prosrc,pg_get_function_result(oid) AS result FROM pg_proc WHERE oid='public.reject_cash_register_session(uuid,text)'::regprocedure`);
    assert.equal(rejectCash.result,'void');
    assert.match(rejectCash.prosrc,/FOR UPDATE/i);
    assert.match(rejectCash.prosrc,/p_rejection_reason IS NULL OR btrim\(p_rejection_reason\) = ''/i);
    assert.match(rejectCash.prosrc,/v_session\.organization_id <> public\.get_user_organization_id\(\)/i);
    console.log('Historical cash summary uses nullable tenant inequality; no-organization access and caller-dependent totals require runtime review. Role lookup helper exposes arbitrary user tenant unless ACL restricted.');
    const {rows:[seller]}=await db.query(`SELECT prosrc FROM pg_proc WHERE oid='public.get_admin_seller_performance(text,uuid)'::regprocedure`);
    assert.match(seller.prosrc,/ur\.role = ANY \(ARRAY\[/i);
    const {rows:[orgKpis]}=await db.query(`SELECT prosrc FROM pg_proc WHERE oid='public.get_admin_org_kpis(text)'::regprocedure`);
    for (const alias of ['st','s','e','c','pr']) assert.ok(orgKpis.prosrc.includes(`GROUP BY ${alias}.organization_id`));
    const {rows:[finalAcl]}=await db.query(`SELECT
      (SELECT count(*)=3 AND bool_and(NOT has_function_privilege('anon',oid,'EXECUTE') AND has_function_privilege('authenticated',oid,'EXECUTE')) FROM pg_proc WHERE oid IN ('public.get_seller_performance(timestamptz,timestamptz)'::regprocedure,'public.get_seller_activities(uuid,integer)'::regprocedure,'public.get_seller_kpis_detailed(text,uuid)'::regprocedure)) AS seller_acl,
      NOT has_table_privilege('authenticated','public.support_tickets','INSERT,UPDATE,DELETE') AND NOT has_table_privilege('authenticated','public.support_ticket_messages','INSERT,UPDATE,DELETE') AND has_table_privilege('authenticated','public.support_tickets','SELECT') AS support_acl,
      NOT has_function_privilege('authenticated','public.generate_ticket_number()','EXECUTE') AND NOT has_function_privilege('anon','public.get_support_stats()','EXECUTE') AND has_function_privilege('authenticated','public.get_support_stats()','EXECUTE') AS support_rpc_acl,
      NOT has_table_privilege('authenticated','public.password_reset_tokens','SELECT,INSERT,UPDATE,DELETE') AND NOT has_column_privilege('authenticated','public.password_reset_tokens','token_hash','SELECT') AND has_column_privilege('authenticated','public.password_reset_tokens','id','SELECT') AND NOT has_any_column_privilege('anon','public.password_reset_tokens','SELECT') AND has_table_privilege('service_role','public.password_reset_tokens','SELECT') AS reset_acl,
      (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='public.password_reset_tokens'::regclass) AS reset_rls`);
    for (const [name,passed] of Object.entries(finalAcl)) assert.equal(passed,true,`Final ACL contract: ${name}`);
    console.log('Unsafe subscription and backup RPCs retired; receipt replay and numbering concurrency remain open P0 findings.');
    finalTenants=await testFinalTransactions(db);
    if (committedReplay) {
      // No real job registration is allowed in the second local stack.
      if ((await db.query("SELECT to_regclass('cron.job') AS jobs")).rows[0].jobs) {
        assert.equal((await db.query('SELECT count(*)::int AS count FROM cron.job')).rows[0].count,0);
      }
      await db.query('COMMIT');
      committed=true;
    }
  } finally { if (!committed) await db.query('ROLLBACK'); }
  if (committedReplay) {
    await testNativeConcurrency(db,dbUrl,finalTenants);
  } else {
  assert.deepEqual(await policyState(),before,'Historical prefix leaked policy changes');
  const {rows:[rolledBack]}=await db.query("SELECT to_regclass('public.idx_single_admin') IS NULL AS clean");
  assert.ok(rolledBack.clean,'Historical constraint escaped transaction');
  assert.equal((await db.query('SELECT count(*)::int AS count FROM auth.users')).rows[0].count,0,'Final transaction fixtures escaped rollback');
  console.log(`Native historical coverage PASS: ${numbered.length} migrations accounted for, ${prefix.length} reconciled persistently in local snapshot, ${next.length - 1} exercised and rolled back, 1 cron registration not executed`);

  const fixtures=[];
  for (const suffix of ['a','b']) {
    const email=`native-${suffix}-${randomUUID()}@example.test`;
    const password=randomBytes(24).toString('hex');
    const created=await server.auth.admin.createUser({email,password,email_confirm:true});
    assert.ok(!created.error && created.data.user?.id,'Native Auth user creation failed');
    const user=created.data.user.id, org=randomUUID(), product=randomUUID();
    await db.query("INSERT INTO public.organizations(id,name,owner_user_id) VALUES ($1,'Native fixture',$2)",[org,user]);
    await db.query("INSERT INTO public.profiles(user_id,organization_id,business_name,owner_name) VALUES ($1,$2,'Native fixture','Native fixture')",[user,org]);
    await db.query("INSERT INTO public.user_roles(user_id,role) VALUES ($1,'admin')",[user]);
    await db.query("INSERT INTO public.products(id,user_id,organization_id,name,price,stock_quantity) VALUES ($1,$2,$3,'Native fixture',100,2)",[product,user,org]);
    const client=createClient(api.origin,publicKey,options);
    const login=await client.auth.signInWithPassword({email,password});
    assert.ok(!login.error && login.data.user?.id===user,'Native Auth login failed');
    fixtures.push({client,org,product,user});
  }
  for (const fixture of fixtures) {
    const result=await fixture.client.from('products').select('id,organization_id');
    assert.ok(!result.error,'Native authenticated Data API query failed');
    assert.deepEqual(result.data,[{id:fixture.product,organization_id:fixture.org}]);
    const escalate=await fixture.client.from('user_roles').insert({user_id:fixture.user,role:'super_admin'});
    assert.equal(escalate.error?.code,'42501','Self-role escalation must be denied after reconciliation');
  }
  const {rows:[roles]}=await db.query("SELECT count(*)::int AS count FROM public.user_roles WHERE role='super_admin'");
  assert.equal(roles.count,0);
  const denied=await anonymous.from('products').select('id');
  assert.ok((!denied.error && denied.data.length===0) || [401,403].includes(denied.status),'Anonymous product access was not denied');
  // Positive controls plus direct cross-tenant attacks over the real Data API.
  // Empty successful responses are an expected RLS denial for UPDATE/DELETE;
  // independently verify the protected rows through the local SQL connection.
  for (const [i, fixture] of fixtures.entries()) {
    const other=fixtures[1-i];
    const id=randomUUID();
    const own=await fixture.client.from('products').insert({id,user_id:fixture.user,organization_id:fixture.org,name:'Native write fixture',price:100}).select('id');
    assert.ok(!own.error,'Own-tenant insert failed');
    assert.deepEqual(own.data,[{id}]);
    const changed=await fixture.client.from('products').update({price:125}).eq('id',id).select('id,price');
    assert.ok(!changed.error,'Own-tenant update failed');
    assert.deepEqual(changed.data,[{id,price:125}]);
    const forgedId=randomUUID();
    const forged=await fixture.client.from('products').insert({id:forgedId,user_id:fixture.user,organization_id:other.org,name:'Forbidden',price:1});
    assert.equal(forged.error?.code,'42501','Cross-tenant insert must fail with RLS denial');
    const move=await fixture.client.from('products').update({organization_id:other.org}).eq('id',id);
    assert.equal(move.error?.code,'42501','Tenant reassignment must fail with RLS denial');
    const attackUpdate=await fixture.client.from('products').update({price:1}).eq('id',other.product).select('id');
    const attackDelete=await fixture.client.from('products').delete().eq('id',other.product).select('id');
    for (const attack of [attackUpdate,attackDelete]) {
      assert.ok(attack.error?.code==='42501' || (!attack.error && attack.data.length===0),'Cross-tenant mutation was not denied');
    }
    const {rows}=await db.query('SELECT id,organization_id,price::int FROM public.products WHERE id=ANY($1::uuid[]) ORDER BY id',[[id,other.product,forgedId]]);
    assert.deepEqual(rows.sort((a,b)=>a.price-b.price),[{id:other.product,organization_id:other.org,price:100},{id,organization_id:fixture.org,price:125}]);
    const removed=await fixture.client.from('products').delete().eq('id',id).select('id');
    assert.ok(!removed.error,'Own-tenant delete failed');
    assert.deepEqual(removed.data,[{id}]);
    const remaining=await db.query('SELECT id FROM public.products WHERE id=$1',[id]);
    assert.equal(remaining.rowCount,0);
  }
  const anonymousWrite=await anonymous.from('products').insert({id:randomUUID(),user_id:fixtures[0].user,organization_id:fixtures[0].org,name:'Forbidden anonymous',price:1});
  assert.ok([401,403].includes(anonymousWrite.status),'Anonymous product write was not denied');
  const {rows:finalRows}=await db.query('SELECT id FROM public.products ORDER BY id');
  assert.deepEqual(finalRows.map(row=>row.id),fixtures.map(f=>f.product).sort());
  console.log('Native Supabase write isolation PASS: positive CRUD, cross-tenant insert/update/delete and reassignment denial, anonymous write denial, SQL state verified');
  console.log('Native Supabase snapshot PASS: real Auth, PostgREST, two-tenant RLS, anonymous denial; first two historical collisions reconciled, self-role escalation denied');
  }
} finally { await db.end(); }
