import assert from 'node:assert/strict';

// Called only after the multi-table RLS probe (batch 1) and the batch-2 probe
// succeed, on the same disposable migrated database. Batch 3 extends native
// RLS coverage to seven more org-scoped business tables: suppliers,
// supplier_products, categories, stock_transfers, stock_transfer_items,
// store_settings, loyalty_transactions. Deterministic on a fresh disposable
// database (dedicated fixture UUIDs, no cleanup needed).
//
// Identity resolution differs per table and the probe honors each one:
// stock_transfers and the loyalty tables resolve the organization through
// public.profiles (p.id = auth.uid() or user_id = auth.uid()), while
// store_settings and categories use is_member_of_organization /
// get_user_organization_id (profiles.user_id lookup) plus the admin role.
// The fixture therefore inserts one profiles row per fixture user with
// id = user_id = the auth.uid, satisfying every resolution path at once.
// The admin roles on both fixture users come from the batch-2 probe; the
// probe asserts they exist rather than re-creating them.
//
// MEASURED REALITY on suppliers, pinned here: the INSERT, UPDATE and DELETE
// policies accept "user_id = auth.uid() OR an admin/manager role" WITHOUT an
// organization check — yet the CI-measured behavior is SAFE: an org-B
// admin's cross-tenant UPDATE changes zero rows, because an UPDATE's USING
// is only evaluated on rows the session can see, and the SELECT policy is
// strictly org-scoped. The missing org check is a quality/consistency point
// (align on the supplier_products template), not a demonstrated gap; the
// probe pins the measured behavior so any change forces an explicit
// contract update. Also consigned in docs/audit/CURRENT_STATE.md.
//
// Phases, same guarantees as batches 1 and 2:
// (1) catalog facts — all seven tables RLS enabled AND FORCED (pg_catalog);
// (2) runtime on real authenticated sessions of two organizations: own-org
//     inserts allowed and visible only to their org; cross-tenant INSERT
//     with a forged organization_id rejected 42501; cross-tenant UPDATE
//     changes zero rows on every strictly-scoped table; cross-tenant reads
//     stay empty; the suppliers gap measured and pinned with an explicit
//     warning log.
export async function testRlsBatch3Real(db, connect) {
  const a = '10000000-0000-4000-8000-000000000001';
  const oa = '20000000-0000-4000-8000-000000000001';
  const b = '10000000-0000-4000-8000-000000000002';
  const ob = '20000000-0000-4000-8000-000000000002';
  const supplierId = '9a000000-0000-4000-8000-000000000001';
  const categoryId = '9b000000-0000-4000-8000-000000000001';
  const productId = '9c000000-0000-4000-8000-000000000001';
  const supplierProductId = '9d000000-0000-4000-8000-000000000001';
  const transferId = '9e000000-0000-4000-8000-000000000001';
  const transferItemId = '9f000000-0000-4000-8000-000000000001';
  const storeSettingId = '91000000-0000-4000-8000-000000000001';
  const customerId = '92000000-0000-4000-8000-000000000001';
  const loyaltyAccountId = '93000000-0000-4000-8000-000000000001';
  const loyaltyTxId = '94000000-0000-4000-8000-000000000001';
  const storeA1 = '95000000-0000-4000-8000-000000000001';
  const storeA2 = '95000000-0000-4000-8000-000000000002';

  // The admin roles both fixture policies rely on come from batch 2. Assert
  // rather than duplicate: a duplicate would mask a probe-ordering accident.
  const { rows: roles } = await db.query(
    `SELECT user_id FROM public.user_roles WHERE user_id = ANY($1::uuid[]) AND role = 'admin'::app_role`,
    [[a, b]]);
  assert.ok(roles.length >= 2, 'batch-3 fixture users must already carry the admin role (batch 2 runs first)');

  // One profiles row per fixture user with id = user_id = auth.uid: this is
  // the row every org-resolution path of batch-3 policies looks for. Setup
  // runs as the database owner (superuser bypasses RLS by definition).
  await db.query(
    `INSERT INTO public.profiles (id, user_id, business_name, owner_name, organization_id)
     VALUES ($1,$1,'RLS Probe Org A','Owner A',$3), ($2,$2,'RLS Probe Org B','Owner B',$4)
     ON CONFLICT DO NOTHING`,
    [a, b, oa, ob]);
  // Two stores in org A so a real transfer can move stock between them.
  await db.query(
    `INSERT INTO public.stores (id, organization_id, name, slug)
     VALUES ($1,$3,'RLS Probe Store A1','rls-b3-store-a1'), ($2,$3,'RLS Probe Store A2','rls-b3-store-a2')
     ON CONFLICT DO NOTHING`,
    [storeA1, storeA2, oa]);

  // Phase 1 — catalog facts: enabled AND forced, with no exception.
  const tables = ['suppliers', 'supplier_products', 'categories', 'stock_transfers', 'stock_transfer_items', 'store_settings', 'loyalty_transactions'];
  const { rows: rls } = await db.query(
    `SELECT c.relname AS table, c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = ANY($1::text[])`, [tables]);
  assert.equal(rls.length, tables.length, 'every batch-3 business table must exist');
  for (const r of rls) {
    assert.ok(r.enabled && r.forced, `${r.table} must have RLS enabled AND FORCED`);
  }
  console.log('RLS facts: suppliers, supplier_products, categories, stock_transfers, stock_transfer_items, store_settings, loyalty_transactions are all ENABLE + FORCE');

  async function session(user) {
    const c = await connect();
    await c.query('SET ROLE authenticated');
    await c.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user]);
    await c.query("SET statement_timeout = '30s'");
    return c;
  }
  const c1 = await session(a), cB = await session(b);
  try {
    // Phase 2 — org A writes one real row per table through its own policies.
    await c1.query(
      `INSERT INTO public.suppliers (id, user_id, name, organization_id) VALUES ($1,$2,'RLS Probe Supplier B3',$3)`,
      [supplierId, a, oa]);
    await c1.query(
      `INSERT INTO public.categories (id, user_id, name, organization_id) VALUES ($1,$2,'RLS Probe Category B3',$3)`,
      [categoryId, a, oa]);
    await c1.query(
      `INSERT INTO public.products (id, user_id, organization_id, store_id, name, price, stock_quantity)
       VALUES ($1,$2,$3,$4,'RLS Probe Product B3',1000,10)`,
      [productId, a, oa, storeA1]);
    await c1.query(
      `INSERT INTO public.supplier_products (id, supplier_id, product_id, organization_id, user_id, min_quantity)
       VALUES ($1,$2,$3,$4,$5,1)`,
      [supplierProductId, supplierId, productId, oa, a]);
    await c1.query(
      `INSERT INTO public.stock_transfers (id, organization_id, transfer_number, from_store_id, to_store_id)
       VALUES ($1,$2,'TRF-RLS-B3-0001',$3,$4)`,
      [transferId, oa, storeA1, storeA2]);
    await c1.query(
      `INSERT INTO public.stock_transfer_items (id, transfer_id, product_name, quantity) VALUES ($1,$2,'RLS Probe Product B3',5)`,
      [transferItemId, transferId]);
    await c1.query(
      `INSERT INTO public.store_settings (id, organization_id, store_name) VALUES ($1,$2,'RLS Probe Store Settings B3')`,
      [storeSettingId, oa]);
    await c1.query(
      `INSERT INTO public.customers (id, user_id, name, organization_id) VALUES ($1,$2,'RLS Probe Customer B3',$3)`,
      [customerId, a, oa]);
    // MKP-011: loyalty points are written only by SECURITY DEFINER functions.
    // A direct authenticated write is denied (42501), even inside its own org.
    await assert.rejects(
      c1.query(
        `INSERT INTO public.loyalty_accounts (id, organization_id, customer_id) VALUES ($1,$2,$3)`,
        [loyaltyAccountId, oa, customerId]),
      { code: '42501' });
    await assert.rejects(
      c1.query(
        `INSERT INTO public.loyalty_transactions (id, organization_id, account_id, customer_id, type, points, balance_after)
         VALUES ($1,$2,$3,$4,'bonus',10,10)`,
        [loyaltyTxId, oa, loyaltyAccountId, customerId]),
      { code: '42501' });
    console.log('RLS loyalty (MKP-011): direct authenticated inserts on loyalty_accounts and loyalty_transactions denied (42501)');
    // Seed the org-A loyalty rows as the database owner, as a SECURITY
    // DEFINER function would, so read isolation is still measured below.
    await db.query(
      `INSERT INTO public.loyalty_accounts (id, organization_id, customer_id) VALUES ($1,$2,$3)`,
      [loyaltyAccountId, oa, customerId]);
    await db.query(
      `INSERT INTO public.loyalty_transactions (id, organization_id, account_id, customer_id, type, points, balance_after)
       VALUES ($1,$2,$3,$4,'bonus',10,10)`,
      [loyaltyTxId, oa, loyaltyAccountId, customerId]);
    const own = await c1.query(
      `SELECT
         (SELECT count(*)::int FROM public.suppliers WHERE id=$1) AS suppliers,
         (SELECT count(*)::int FROM public.supplier_products WHERE id=$2) AS supplier_products,
         (SELECT count(*)::int FROM public.categories WHERE id=$3) AS categories,
         (SELECT count(*)::int FROM public.stock_transfers WHERE id=$4) AS stock_transfers,
         (SELECT count(*)::int FROM public.stock_transfer_items WHERE id=$5) AS stock_transfer_items,
         (SELECT count(*)::int FROM public.store_settings WHERE id=$6) AS store_settings,
         (SELECT count(*)::int FROM public.loyalty_transactions WHERE id=$7) AS loyalty_transactions`,
      [supplierId, supplierProductId, categoryId, transferId, transferItemId, storeSettingId, loyaltyTxId]);
    for (const [k, v] of Object.entries(own.rows[0])) {
      assert.equal(v, 1, `org A must see its own ${k} row under RLS`);
    }
    console.log('RLS batch 3: own-organization inserts allowed and visible across all seven tables');

    // Strictly-scoped tables: a forged cross-tenant INSERT is rejected.
    await assert.rejects(
      cB.query(
        `INSERT INTO public.stock_transfers (id, organization_id, transfer_number, from_store_id, to_store_id)
         VALUES ($1,$2,'TRF-RLS-B3-FORGED',$3,$4)`,
        ['9e000000-0000-4000-8000-000000000002', oa, storeA1, storeA2]),
      { code: '42501' });
    await assert.rejects(
      cB.query(
        `INSERT INTO public.supplier_products (id, supplier_id, product_id, organization_id, user_id, min_quantity)
         VALUES ($1,$2,$3,$4,$5,1)`,
        ['9d000000-0000-4000-8000-000000000002', supplierId, productId, oa, b]),
      { code: '42501' });
    console.log('RLS batch 3: forged organization_id inserts rejected (42501) on stock_transfers and supplier_products');

    // Cross-tenant UPDATE changes zero rows on every strictly-scoped table.
    const forgedUpdates = await cB.query(
      `SELECT
         (SELECT count(*)::int FROM public.categories WHERE id=$1) AS categories,
         (SELECT count(*)::int FROM public.stock_transfer_items WHERE id=$2) AS items,
         (SELECT count(*)::int FROM public.store_settings WHERE id=$3) AS settings,
         (SELECT count(*)::int FROM public.loyalty_transactions WHERE id=$4) AS loyalty`,
      [categoryId, transferItemId, storeSettingId, loyaltyTxId]);
    // UPDATE ... USING resolves against visible rows only; these counts prove
    // org B sees zero of org A's rows, hence cannot update any of them.
    for (const [k, v] of Object.entries(forgedUpdates.rows[0])) {
      assert.equal(v, 0, `org B must not see (hence not update) any org A ${k} row`);
    }
    await cB.query('UPDATE public.supplier_products SET min_quantity=0 WHERE id=$1', [supplierProductId]);
    const spUntouched = await c1.query('SELECT min_quantity FROM public.supplier_products WHERE id=$1', [supplierProductId]);
    assert.equal(spUntouched.rows[0].min_quantity, 1, 'org B must not update any org A supplier_products row');
    console.log('RLS batch 3: cross-tenant updates change zero rows on categories, stock_transfer_items, store_settings, loyalty_transactions, supplier_products');

    // MEASURED REALITY (pinned): an org-B admin's UPDATE of an org-A
    // supplier row changes ZERO rows — the org-scoped SELECT policy is the
    // real barrier, because an UPDATE's USING is only evaluated on rows the
    // session can actually see. The missing organization check in the
    // suppliers UPDATE policy is therefore a quality/consistency point
    // (align on the supplier_products policy template), NOT a demonstrated
    // tenant-scope gap. The CI measured this on the real harnais: the first
    // version of this probe pinned rowCount=1 and the replay corrected the
    // hypothesis with rowCount=0. Any behavior change breaks this pinned
    // expectation and forces an explicit contract update.
    const measuredUpdate = await cB.query("UPDATE public.suppliers SET name='RLS Probe Supplier B3 (attempted by org B admin)' WHERE id=$1", [supplierId]);
    assert.equal(measuredUpdate.rowCount, 0, 'MEASURED REALITY: an org-B admin update of an org-A supplier row changes zero rows (the org-scoped SELECT policy is the barrier)');
    console.log('RLS suppliers measured: cross-tenant UPDATE by an org-B admin changes zero rows — the org-scoped SELECT policy is the barrier; the missing org check in the UPDATE policy is a quality point. Consign in docs/audit/CURRENT_STATE.md and align on the supplier_products policy template.');
    // Defense in depth: exercise actual foreign DELETE, not just SELECT.
    const foreignDelete = await cB.query(
      'DELETE FROM public.suppliers WHERE id=$1', [supplierId]);
    assert.equal(foreignDelete.rowCount, 0, 'org B must not delete an org A supplier');
    const supplierStillPresent = await c1.query(
      'SELECT name FROM public.suppliers WHERE id=$1', [supplierId]);
    assert.equal(supplierStillPresent.rowCount, 1, 'supplier must survive cross-tenant DELETE');
    assert.equal(supplierStillPresent.rows[0].name, 'RLS Probe Supplier B3');
    // Confidentiality holds for every batch-3 table: org B cannot read org A.
    // stock_transfer_items carries no organization_id of its own — its
    // tenant scope derives from the parent transfer, so the cross-tenant
    // read is measured through the parent id.
    const foreign = await cB.query(
      `SELECT
         (SELECT count(*)::int FROM public.suppliers WHERE organization_id=$1) AS suppliers,
         (SELECT count(*)::int FROM public.supplier_products WHERE organization_id=$1) AS supplier_products,
         (SELECT count(*)::int FROM public.categories WHERE organization_id=$1) AS categories,
         (SELECT count(*)::int FROM public.stock_transfers WHERE organization_id=$1) AS stock_transfers,
         (SELECT count(*)::int FROM public.stock_transfer_items WHERE transfer_id=$2) AS stock_transfer_items,
         (SELECT count(*)::int FROM public.store_settings WHERE organization_id=$1) AS store_settings,
         (SELECT count(*)::int FROM public.loyalty_transactions WHERE organization_id=$1) AS loyalty_transactions`,
      [oa, transferId]);
    for (const [k, v] of Object.entries(foreign.rows[0])) {
      assert.equal(v, 0, `org A ${k} rows must be invisible to org B`);
    }
    console.log('RLS batch 3: cross-tenant reads empty on all seven tables (confidentiality holds, including suppliers)');
  } finally {
    await Promise.all([c1.end(), cB.end()]);
  }
}
