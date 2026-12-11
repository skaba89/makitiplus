import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import pg from 'pg';

// G10: double receipt of the same cumulative quantity, and a store that
// belongs to another organization. Runs on a fully migrated database, or on
// the standalone fixture below. Never accepts a remote connection string.
export async function testStockTransferGate(db, connect) {
  const admin = 'a1000000-0000-4000-8000-0000000000a1';
  const manager = 'a1000000-0000-4000-8000-0000000000a2';
  const seller = 'a1000000-0000-4000-8000-0000000000a3';
  const other = 'a1000000-0000-4000-8000-0000000000b1';
  const org = 'a2000000-0000-4000-8000-0000000000a1';
  const orgB = 'a2000000-0000-4000-8000-0000000000b1';
  const profile = 'a1100000-0000-4000-8000-0000000000a1';
  const profileManager = 'a1100000-0000-4000-8000-0000000000a2';
  const profileSeller = 'a1100000-0000-4000-8000-0000000000a3';
  const profileOther = 'a1100000-0000-4000-8000-0000000000b1';
  const storeA1 = 'a2100000-0000-4000-8000-0000000000a1';
  const storeA2 = 'a2100000-0000-4000-8000-0000000000a2';
  const storeB = 'a2100000-0000-4000-8000-0000000000b1';
  const productA = 'a3000000-0000-4000-8000-0000000000b2';
  const productB = 'a3000000-0000-4000-8000-0000000000a1';
  const productC = 'a3000000-0000-4000-8000-0000000000c3';

  const { rows: [trigger] } = await db.query(`SELECT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname = 'trigger_auto_create_store_settings' AND NOT tgisinternal
  ) AS present`);
  await db.query('BEGIN');
  try {
    if (trigger.present) {
      await db.query('ALTER TABLE public.organizations DISABLE TRIGGER trigger_auto_create_store_settings');
    }
    await db.query(
      `INSERT INTO public.organizations (id, name, owner_user_id, subscription_plan)
       VALUES ($1, 'G10 Org A', $2, 'enterprise'), ($3, 'G10 Org B', $4, 'enterprise')`,
      [org, admin, orgB, other]);
    if (trigger.present) {
      await db.query('ALTER TABLE public.organizations ENABLE TRIGGER trigger_auto_create_store_settings');
    }
    await db.query('COMMIT');
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }

  await db.query(
    `INSERT INTO auth.users (id) VALUES ($1), ($2), ($3), ($4)`,
    [admin, manager, seller, other]);
  await db.query(
    `INSERT INTO public.profiles (id, user_id, organization_id, business_name, owner_name)
     VALUES ($1,$2,$3,'G10 A','Admin A'), ($4,$5,$3,'G10 A','Manager A'),
            ($6,$7,$3,'G10 A','Seller A'), ($8,$9,$10,'G10 B','Admin B')`,
    [profile, admin, org, profileManager, manager, profileSeller, seller, profileOther, other, orgB]);
  await db.query(
    `INSERT INTO public.user_roles (user_id, role) VALUES
       ($1, 'admin'), ($2, 'manager'), ($3, 'vendeur'), ($4, 'admin')`,
    [admin, manager, seller, other]);
  await db.query(
    `INSERT INTO public.stores (id, organization_id, name, slug) VALUES
       ($1,$4,'G10 Source','g10-source'), ($2,$4,'G10 Destination','g10-destination'),
       ($3,$5,'G10 Other','g10-other')`,
    [storeA1, storeA2, storeB, org, orgB]);
  await db.query(
    `INSERT INTO public.products (id, user_id, organization_id, store_id, name, price, stock_quantity) VALUES
       ($1,$4,$5,$6,'G10 Alpha',1000,30),
       ($2,$4,$5,$6,'G10 Beta',1000,30),
       ($3,$4,$5,$6,'G10 Gamma',1000,5)`,
    [productA, productB, productC, admin, org, storeA1]);

  async function session(user) {
    const client = await connect();
    await client.query('SET ROLE authenticated');
    await client.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [user]);
    return client;
  }
  const asAdmin = await session(admin);
  const asManager = await session(manager);
  const asSeller = await session(seller);
  const asOther = await session(other);

  async function rejects(promise, code, pattern) {
    await assert.rejects(promise, (error) => {
      assert.equal(error.code, code, error.message);
      if (pattern) assert.match(error.message, pattern);
      return true;
    });
  }
  const items = (lines) => JSON.stringify(lines);

  try {
    await rejects(
      asAdmin.query(
        `SELECT public.create_stock_transfer($1, $2, $3::jsonb)`,
        [storeA1, storeB, items([{ product_id: productA, quantity: 1 }])]),
      '42501',
      /Boutique hors organisation/);
    await rejects(
      asSeller.query(
        `SELECT public.create_stock_transfer($1, $2, $3::jsonb)`,
        [storeA1, storeA2, items([{ product_id: productA, quantity: 1 }])]),
      '42501',
      /Transfert non autorisé/);
    await rejects(
      asAdmin.query(
        `SELECT public.create_stock_transfer($1, $2, $3::jsonb)`,
        [storeA1, storeA2, items([{ product_id: productA, quantity: 2.5 }])]),
      '22P02',
      /entier positif/);
    const { rows: [untouched] } = await db.query(
      `SELECT count(*)::int AS transfers FROM public.stock_transfers WHERE organization_id = $1`,
      [org]);
    assert.equal(untouched.transfers, 0, 'rejected transfers must not leave a row');
    assert.equal((await db.query('SELECT stock_quantity FROM public.products WHERE id = $1', [productA])).rows[0].stock_quantity, 30);

    const created = await asAdmin.query(
      `SELECT public.create_stock_transfer($1, $2, $3::jsonb, 'g10') AS id`,
      [storeA1, storeA2, items([
        { product_id: productA, quantity: 10 },
        { product_id: productB, quantity: 4 },
      ])]);
    const transferId = created.rows[0].id;
    const { rows: [draft] } = await db.query(
      `SELECT status, created_by FROM public.stock_transfers WHERE id = $1`, [transferId]);
    assert.equal(draft.status, 'draft');
    assert.equal(draft.created_by, profile);

    await asAdmin.query('SELECT public.send_stock_transfer($1)', [transferId]);
    assert.equal((await db.query('SELECT status FROM public.stock_transfers WHERE id = $1', [transferId])).rows[0].status, 'shipped');
    assert.equal((await db.query('SELECT stock_quantity FROM public.products WHERE id = $1', [productA])).rows[0].stock_quantity, 20);
    assert.equal((await db.query('SELECT stock_quantity FROM public.products WHERE id = $1', [productB])).rows[0].stock_quantity, 26);
    const pending = await asAdmin.query('SELECT * FROM public.get_pending_transfers_count($1)', [storeA2]);
    assert.equal(Number(pending.rows[0].pending_count), 1);
    assert.equal(Number(pending.rows[0].in_transit_count), 0);

    await asAdmin.query('SELECT public.mark_stock_transfer_in_transit($1)', [transferId]);
    assert.equal((await db.query('SELECT status FROM public.stock_transfers WHERE id = $1', [transferId])).rows[0].status, 'in_transit');

    await asAdmin.query(
      `SELECT public.receive_stock_transfer($1, $2::jsonb)`,
      [transferId, items([{ product_id: productA, quantity_received: 4 }])]);
    assert.equal((await db.query('SELECT status FROM public.stock_transfers WHERE id = $1', [transferId])).rows[0].status, 'partial_receipt');
    const destAfterPartial = await db.query(
      `SELECT stock_quantity FROM public.products
        WHERE organization_id = $1 AND store_id = $2 AND name = 'G10 Alpha'`,
      [org, storeA2]);
    assert.equal(destAfterPartial.rows.length, 1);
    assert.equal(destAfterPartial.rows[0].stock_quantity, 4);

    await rejects(
      asAdmin.query(
        `SELECT public.receive_stock_transfer($1, $2::jsonb)`,
        [transferId, items([
          { product_id: productB, quantity_received: 4 },
          { product_id: productA, quantity_received: 4 },
        ])]),
      '23505',
      /Seconde réception de la même quantité refusée/);
    assert.equal((await db.query(
      `SELECT stock_quantity FROM public.products WHERE organization_id = $1 AND store_id = $2 AND name = 'G10 Alpha'`,
      [org, storeA2])).rows[0].stock_quantity, 4);
    assert.equal((await db.query(
      `SELECT count(*)::int AS n FROM public.products WHERE organization_id = $1 AND store_id = $2 AND name = 'G10 Beta'`,
      [org, storeA2])).rows[0].n, 0, 'a rejected line must not receive stock for the other line');
    assert.equal((await db.query('SELECT stock_quantity FROM public.products WHERE id = $1', [productA])).rows[0].stock_quantity, 20);
    assert.equal((await db.query('SELECT stock_quantity FROM public.products WHERE id = $1', [productB])).rows[0].stock_quantity, 26);

    await asAdmin.query(
      `SELECT public.receive_stock_transfer($1, $2::jsonb)`,
      [transferId, items([{ product_id: productA, quantity_received: 10 }])]);
    assert.equal((await db.query(
      `SELECT stock_quantity FROM public.products WHERE organization_id = $1 AND store_id = $2 AND name = 'G10 Alpha'`,
      [org, storeA2])).rows[0].stock_quantity, 10, 'only the unpaid remainder is added');
    await rejects(
      asAdmin.query(
        `SELECT public.receive_stock_transfer($1, $2::jsonb)`,
        [transferId, items([{ product_id: productA, quantity_received: 10 }])]),
      '23505',
      /Seconde réception de la même quantité refusée/);
    assert.equal((await db.query(
      `SELECT stock_quantity FROM public.products WHERE organization_id = $1 AND store_id = $2 AND name = 'G10 Alpha'`,
      [org, storeA2])).rows[0].stock_quantity, 10);

    await asOther.query('SELECT 1');
    await rejects(
      asOther.query('SELECT public.receive_stock_transfer($1, $2::jsonb)', [
        transferId, items([{ product_id: productB, quantity_received: 4 }])]),
      '42501',
      /Transfert non autorisé/);

    await asAdmin.query(
      `SELECT public.receive_stock_transfer($1, $2::jsonb)`,
      [transferId, items([{ product_id: productB, quantity_received: 4 }])]);
    assert.equal((await db.query('SELECT status FROM public.stock_transfers WHERE id = $1', [transferId])).rows[0].status, 'complete_receipt');
    assert.equal((await db.query(
      `SELECT stock_quantity FROM public.products WHERE organization_id = $1 AND store_id = $2 AND name = 'G10 Beta'`,
      [org, storeA2])).rows[0].stock_quantity, 4);
    await rejects(
      asAdmin.query('SELECT public.receive_stock_transfer($1, NULL)', [transferId]),
      '23505',
      /Seconde réception de la même quantité refusée/);

    const ledger = await db.query(
      `SELECT type, quantity, previous_quantity, new_quantity
         FROM public.stock_movements
        WHERE organization_id = $1 AND reason LIKE 'Transfert TRF-%'
        ORDER BY created_at, type`,
      [org]);
    assert.ok(ledger.rows.length >= 3);
    for (const row of ledger.rows) {
      assert.equal(Number.isInteger(row.quantity), true);
      assert.equal(row.previous_quantity + row.quantity, row.new_quantity);
    }

    const audit = await db.query(
      `SELECT action, quantity FROM public.stock_transfer_audit WHERE transfer_id = $1 ORDER BY created_at, action`,
      [transferId]);
    const actions = audit.rows.map((row) => row.action);
    for (const action of ['created', 'shipped', 'in_transit', 'receipt']) {
      assert.ok(actions.includes(action), `missing audit action ${action}`);
    }
    const receiptQtys = audit.rows.filter((row) => row.action === 'receipt').map((row) => row.quantity).sort((a, b) => a - b);
    assert.deepEqual(receiptQtys, [4, 4, 10]);

    const visible = await asAdmin.query(
      'SELECT count(*)::int AS n FROM public.stock_transfer_audit WHERE transfer_id = $1',
      [transferId]);
    assert.equal(visible.rows[0].n, audit.rows.length);
    const hidden = await asOther.query(
      'SELECT count(*)::int AS n FROM public.stock_transfer_audit WHERE transfer_id = $1',
      [transferId]);
    assert.equal(hidden.rows[0].n, 0);

    const draftCancel = await asManager.query(
      `SELECT public.create_stock_transfer($1, $2, $3::jsonb) AS id`,
      [storeA1, storeA2, items([{ product_id: productC, quantity: 1 }])]);
    await asManager.query('SELECT public.cancel_stock_transfer($1, $2)', [draftCancel.rows[0].id, 'draft']);
    assert.equal((await db.query('SELECT status FROM public.stock_transfers WHERE id = $1', [draftCancel.rows[0].id])).rows[0].status, 'cancelled');
    assert.equal((await db.query('SELECT stock_quantity FROM public.products WHERE id = $1', [productC])).rows[0].stock_quantity, 5);

    const shippedCancel = await asAdmin.query(
      `SELECT public.create_stock_transfer($1, $2, $3::jsonb) AS id`,
      [storeA1, storeA2, items([{ product_id: productC, quantity: 2 }])]);
    await asAdmin.query('SELECT public.send_stock_transfer($1)', [shippedCancel.rows[0].id]);
    assert.equal((await db.query('SELECT stock_quantity FROM public.products WHERE id = $1', [productC])).rows[0].stock_quantity, 3);
    await asAdmin.query('SELECT public.cancel_stock_transfer($1, $2)', [shippedCancel.rows[0].id, 'retour']);
    assert.equal((await db.query('SELECT status FROM public.stock_transfers WHERE id = $1', [shippedCancel.rows[0].id])).rows[0].status, 'cancelled');
    assert.equal((await db.query('SELECT stock_quantity FROM public.products WHERE id = $1', [productC])).rows[0].stock_quantity, 5);
    const cancelAudit = await db.query(
      `SELECT action, to_status::text AS to_status FROM public.stock_transfer_audit
        WHERE transfer_id = $1 AND action = 'cancelled'`,
      [shippedCancel.rows[0].id]);
    assert.equal(cancelAudit.rows.length, 1);
    assert.equal(cancelAudit.rows[0].to_status, 'cancelled');

    console.log('G10 stock transfers: double receipt rejected, foreign store rejected, states draft/shipped/in_transit/partial_receipt/complete_receipt/cancelled');
  } finally {
    await Promise.all([asAdmin.end(), asManager.end(), asSeller.end(), asOther.end()]);
  }
}

async function standalone() {
  const port = Number(process.env.MKP_TEST_PG_PORT || 5432);
  const root = new pg.Client({
    host: '127.0.0.1', port, user: 'postgres', password: process.env.MKP_TEST_PG_PASSWORD || 'postgres',
    database: 'postgres', ssl: false,
  });
  await root.connect();
  const name = 'makiti_g10';
  await root.query(`DROP DATABASE IF EXISTS ${name}`);
  await root.query(`CREATE DATABASE ${name}`);
  await root.end();

  const db = new pg.Client({
    host: '127.0.0.1', port, user: 'postgres', password: process.env.MKP_TEST_PG_PASSWORD || 'postgres',
    database: name, ssl: false,
  });
  await db.connect();
  try {
    await db.query(readFileSync(new URL('./stock-transfer-gate-fixture.sql', import.meta.url), 'utf8'));
    await db.query(readFileSync(new URL('../supabase/migrations/20261211120000_g10_stock_transfer_gate.sql', import.meta.url), 'utf8'));
    await testStockTransferGate(db, async () => {
      const client = new pg.Client({
        host: '127.0.0.1', port, user: 'postgres', password: process.env.MKP_TEST_PG_PASSWORD || 'postgres',
        database: name, ssl: false,
      });
      await client.connect();
      return client;
    });
  } finally {
    await db.end();
  }
}

const invokedDirectly = process.argv[1] && process.argv[1].endsWith('test-stock-transfer-gate.mjs');
if (invokedDirectly) {
  await standalone();
}
