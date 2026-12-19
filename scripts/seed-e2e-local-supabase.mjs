// Seeds a DISPOSABLE local Supabase stack (supabase start, ports 54321/54322)
// with one test organization and the accounts the credential-gated Playwright
// specs need. Refuses anything that is not the local CLI stack inside GitHub
// Actions: it never reads production credentials and never targets a remote
// project.
//
// Usage: node scripts/seed-e2e-local-supabase.mjs <local-status.json>
// Writes the URL, public key and generated credentials to $GITHUB_ENV (each
// secret masked first). Passwords are random per run and never printed.
import assert from 'node:assert/strict';
import { appendFileSync, readFileSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import pg from 'pg';

const statusPath = process.argv[2];
assert.ok(statusPath, 'usage: seed-e2e-local-supabase.mjs <local-status.json>');
assert.equal(process.env.GITHUB_ACTIONS, 'true', 'Seeding is only allowed on a disposable GitHub Actions stack');
const status = JSON.parse(readFileSync(statusPath, 'utf8'));
const api = new URL(status.API_URL);
const dbUrl = new URL(status.DB_URL);
const local = url => ['127.0.0.1', 'localhost'].includes(url.hostname);
assert.ok(local(api) && api.port === '54321', 'API must be the local CLI stack');
assert.ok(local(dbUrl) && dbUrl.port === '54322', 'DB must be the local CLI stack');
const publicKey = status.ANON_KEY ?? status.PUBLISHABLE_KEY;
const serverKey = status.SERVICE_ROLE_KEY ?? status.SECRET_KEY;
assert.ok(publicKey && serverKey, 'Local CLI keys missing');

const ORG_NAME = 'E2E_TEST_ORG Recette';
const admin = createClient(api.origin, serverKey, { auth: { persistSession: false, autoRefreshToken: false } });
const db = new pg.Client({ connectionString: dbUrl.href, ssl: false });
await db.connect();

const env = [];
const secret = (name, value) => {
  console.log(`::add-mask::${value}`);
  env.push(`${name}=${value}`);
};

async function user(role) {
  const email = `e2e-${role}-${randomUUID().slice(0, 8)}@example.test`;
  const password = `E2e!${randomBytes(18).toString('hex')}`;
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ok(!created.error && created.data.user?.id, `createUser ${role}: ${created.error?.message}`);
  return { id: created.data.user.id, email, password };
}

try {
  const superAdmin = await user('superadmin');
  const owner = await user('admin');
  const manager = await user('manager');
  const vendor = await user('vendeur');

  const org = randomUUID();
  // Same sequencing as the repository fixtures: the onboarding trigger calls
  // insert_default_categories, which requires the signed-in owner. Seed with
  // it disabled inside one transaction, then create the main store below.
  await db.query('BEGIN');
  await db.query('ALTER TABLE public.organizations DISABLE TRIGGER trigger_auto_create_store_settings');
  await db.query(
    "INSERT INTO public.organizations (id, name, owner_user_id, subscription_plan) VALUES ($1,$2,$3,'enterprise')",
    [org, ORG_NAME, owner.id]);
  await db.query('ALTER TABLE public.organizations ENABLE TRIGGER trigger_auto_create_store_settings');
  await db.query('COMMIT');
  const { rows: [plan] } = await db.query(
    `SELECT id FROM public.plans ORDER BY (max_stores IS NULL) DESC, max_stores DESC NULLS FIRST, id LIMIT 1`);
  await db.query(
    `INSERT INTO public.subscriptions (organization_id, plan_id, status) VALUES ($1,$2,'active')
     ON CONFLICT (organization_id) DO UPDATE SET plan_id = EXCLUDED.plan_id, status = 'active'`, [org, plan.id]);

  // Main store (created here since the onboarding trigger was skipped) and an
  // annex for the multi-store scenarios.
  let { rows: [hq] } = await db.query(
    'SELECT id FROM public.stores WHERE organization_id=$1 ORDER BY is_headquarters DESC, created_at, id LIMIT 1', [org]);
  if (!hq) {
    ({ rows: [hq] } = await db.query(
      `INSERT INTO public.stores (organization_id, name, slug, is_headquarters) VALUES ($1,'E2E Siège','e2e-siege',true) RETURNING id`, [org]));
  }
  const { rows: [annex] } = await db.query(
    `INSERT INTO public.stores (organization_id, name, slug) VALUES ($1,'E2E Annexe','e2e-annexe') RETURNING id`, [org]);

  for (const [u, role, name] of [[superAdmin, 'super_admin', 'E2E Super Admin'], [owner, 'admin', 'E2E Admin'],
    [manager, 'manager', 'E2E Manager'], [vendor, 'vendeur', 'E2E Vendeur']]) {
    // A sign-up trigger may already have created a profile / role: align them.
    const updated = await db.query(
      `UPDATE public.profiles SET organization_id=$2, business_name=$3, owner_name=$4, current_store_id=$5 WHERE user_id=$1`,
      [u.id, org, ORG_NAME, name, hq.id]);
    if (updated.rowCount === 0) {
      await db.query(
        `INSERT INTO public.profiles (user_id, organization_id, business_name, owner_name, current_store_id) VALUES ($1,$2,$3,$4,$5)`,
        [u.id, org, ORG_NAME, name, hq.id]);
    }
    await db.query('DELETE FROM public.user_roles WHERE user_id=$1', [u.id]);
    await db.query('INSERT INTO public.user_roles (user_id, role) VALUES ($1,$2::public.app_role)', [u.id, role]);
    if (role !== 'super_admin' && (await db.query("SELECT to_regclass('public.store_staff_roles') AS t")).rows[0].t) {
      await db.query(
        `INSERT INTO public.store_staff_roles (organization_id, store_id, user_id, role) VALUES ($1,$2,$3,$4::public.app_role)
         ON CONFLICT (store_id, user_id) DO NOTHING`, [org, hq.id, u.id, role]);
    }
  }

  const products = [
    ['Riz parfumé 5 kg', 85000, 60000, 40], ['Huile végétale 1 L', 25000, 18000, 60],
    ['Sucre en poudre 1 kg', 12000, 9000, 80], ['Savon de ménage', 3000, 1800, 120],
    ['Lait en poudre 400 g', 35000, 26000, 30],
  ];
  for (const [name, price, cost, qty] of products) {
    await db.query(
      `INSERT INTO public.products (user_id, organization_id, store_id, name, price, cost_price, stock_quantity, is_active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,true)`, [owner.id, org, hq.id, name, price, cost, qty]);
  }
  await db.query(
    `INSERT INTO public.products (user_id, organization_id, store_id, name, price, cost_price, stock_quantity, is_active)
     VALUES ($1,$2,$3,'Riz parfumé 5 kg',85000,60000,10,true)`, [owner.id, org, annex.id]);

  // Every account must be able to sign in through the real Auth API.
  for (const u of [superAdmin, owner, manager, vendor]) {
    const client = createClient(api.origin, publicKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const login = await client.auth.signInWithPassword({ email: u.email, password: u.password });
    assert.ok(!login.error && login.data.user?.id === u.id, `login check failed: ${login.error?.message}`);
  }

  env.push(`VITE_SUPABASE_URL=${api.origin}`);
  env.push(`VITE_SUPABASE_PUBLISHABLE_KEY=${publicKey}`);
  env.push(`E2E_TEST_ORG_NAME=${ORG_NAME}`);
  secret('E2E_SUPER_ADMIN_EMAIL', superAdmin.email); secret('E2E_SUPER_ADMIN_PASSWORD', superAdmin.password);
  secret('E2E_TEST_EMAIL', owner.email); secret('E2E_TEST_PASSWORD', owner.password);
  secret('E2E_ADMIN_EMAIL', owner.email); secret('E2E_ADMIN_PASSWORD', owner.password);
  secret('E2E_MANAGER_EMAIL', manager.email); secret('E2E_MANAGER_PASSWORD', manager.password);
  secret('E2E_VENDOR_EMAIL', vendor.email); secret('E2E_VENDOR_PASSWORD', vendor.password);
  if (process.env.GITHUB_ENV) appendFileSync(process.env.GITHUB_ENV, env.join('\n') + '\n');
  console.log(`E2E local seed PASS: organization "${ORG_NAME}" (plan ${plan.id}), 2 stores, 4 accounts (super_admin, admin, manager, vendeur), 6 products; real Auth login verified`);
} finally {
  await db.end();
}
