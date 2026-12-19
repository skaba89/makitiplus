import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Client } from 'pg';
import { testCreditTransactions } from './test-postgres-credit.mjs';
import { testCreditConcurrencyReal } from './test-credit-concurrency-real.mjs';
import { testStockCreditIntegrityReal } from './test-stock-credit-integrity-real.mjs';
import { testCashConcurrencyReal } from './test-cash-concurrency-real.mjs';
import { testPurchaseOrderAtomicReal } from './test-purchase-order-concurrency-real.mjs';
import { testOfflineQueueSupervisionReal } from './test-offline-queue-supervision-real.mjs';
import { testRlsMultiTableReal } from './test-rls-multi-table-real.mjs';
import { testRlsBatch2Real } from './test-rls-batch2-real.mjs';
import { testRlsBatch3Real } from './test-rls-batch3-real.mjs';
import { testSecurityHardeningReal } from './test-security-hardening-real.mjs';
import { testInventoryCountsReal } from './test-inventory-counts-real.mjs';
import { testSplitPaymentsReal } from './test-split-payments-real.mjs';
import { testSaleReturnsReal } from './test-sale-returns-real.mjs';
import { testCreditSchedulesReal } from './test-credit-schedules-real.mjs';
import { testStoreRemovalReal } from './test-store-removal-real.mjs';
import { repairNames, repairHistoricalMigration } from './postgres-replay-repairs.mjs';

// Intentionally no DATABASE_URL, PGHOST, or production credentials accepted.
const port = Number(process.env.MKP_TEST_PG_PORT || 55432);
const settings = { host: '127.0.0.1', port, user: 'postgres', password: 'postgres', database: 'postgres', ssl: false };
const client = new Client(settings);
const fromRoot = path => new URL(`../${path}`, import.meta.url);
const read = path => readFileSync(fromRoot(path), 'utf8');
await client.connect();
try {
  const { rows: [state] } = await client.query("SELECT current_setting('server_version_num')::int AS version, to_regnamespace('auth') IS NULL AND to_regclass('public.profiles') IS NULL AS empty");
  if (!state.empty || state.version < 160000 || state.version >= 170000) throw new Error('Requires a fresh disposable PostgreSQL 16 database');
  await client.query(read('scripts/postgres-test-bootstrap.sql'));
  // Real extension, but the worker must never launch a job. Do not install
  // pg_net or permit the historical HTTP target to be contacted.
  const {rows:[cronState]} = await client.query(`SELECT
    current_setting('cron.launch_active_jobs', true) = 'off' AS disabled,
    to_regnamespace('net') IS NULL AND NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname='pg_net') AS no_net`);
  if (!cronState.disabled || !cronState.no_net) throw new Error('Replay requires disabled pg_cron jobs and no pg_net');
  await client.query('CREATE EXTENSION pg_cron WITH SCHEMA pg_catalog');
  const cronFile = '20260426042625_fac2f592-7105-47f9-b6d5-63e8c4135346.sql';
  const cronHash = '1a843e3558ae11b55529f2d44c3a57d66432f20d127f7ba95227955104d4ddbc';
  const isolated = [];
  await client.query(read('supabase/00000_initial_schema.sql'));
  const files = readdirSync(fromRoot('supabase/migrations')).filter(n => /^\d{14}_.+\.sql$/.test(n)).sort();
  const failures = [];
  const repaired = [];
  const baseline = JSON.parse(read('scripts/postgres-replay-known-failures.json'));
  for (const name of files) {
    const sql = read(`supabase/migrations/${name}`);
    if (name === cronFile) {
      if (createHash('sha256').update(sql).digest('hex') !== cronHash) throw new Error('Historical cron source changed');
      const command = sql.match(/\$\$([\s\S]+?)\$\$/)?.[1];
      if (!command) throw new Error('Historical cron command missing');
      const {rows:[safe]} = await client.query(`SELECT current_setting('cron.launch_active_jobs')='off'
        AND to_regnamespace('net') IS NULL AND NOT EXISTS (SELECT 1 FROM cron.job) AS safe`);
      if (!safe.safe) throw new Error('Unsafe scheduler state');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        const {rows:[job]} = await client.query(`SELECT count(*)::int=1 AS valid FROM cron.job
          WHERE jobname='rotate-test-accounts-daily' AND schedule='0 3 * * *' AND command=$1 AND database=current_database()`,[command]);
        if (!job.valid) throw new Error('Historical cron registration did not match');
      } finally { await client.query('ROLLBACK'); }
      const {rows:[clean]} = await client.query(`SELECT NOT EXISTS (SELECT 1 FROM cron.job)
        AND NOT EXISTS (SELECT 1 FROM cron.job_run_details) AS clean`);
      if (!clean.clean) throw new Error('Cron test must leave no jobs or runs');
      isolated.push({name, validation:'Real pg_cron registration verified and rolled back; HTTP execution deliberately not tested'});
      continue;
    }
    try {
      await client.query(sql);
    } catch (err) {
      await client.query('ROLLBACK');
      const failure = { name, code: err.code, sha256: createHash('sha256').update(sql).digest('hex'), reason: err.message };
      if (repairNames.has(name) && baseline[name]?.[0] === failure.code && baseline[name]?.[1] === failure.sha256) {
        const repair = await repairHistoricalMigration(client, name, sql);
        repaired.push({ ...failure, repair });
      } else failures.push(failure);
    }
  }
  const unexpected = failures.filter(f => !baseline[f.name] || baseline[f.name][0] !== f.code || baseline[f.name][1] !== f.sha256);
  const resolved = Object.keys(baseline).filter(name => ![...failures,...repaired].some(f => f.name === name));
  const missingRepairs = [...repairNames].filter(name => !repaired.some(f => f.name === name));
  // A successful CREATE FUNCTION is not proof that its body executes.
  // These checks only establish the presence of the critical schema objects.
  const { rows: [contracts] } = await client.query(`SELECT
    to_regprocedure('public.create_credit_sale_atomic(text,numeric,numeric,jsonb,numeric,text,numeric,numeric,text,text,text,numeric,uuid,text)') IS NOT NULL AS credit_rpc,
    to_regclass('public.sales_org_sale_number_unique') IS NOT NULL AS sale_idempotency,
    to_regclass('public.customer_credits') IS NOT NULL AS credit_ledger,
    to_regprocedure('public.update_organization_subscription(text,text,text)') IS NULL AS unsafe_subscription_absent,
    to_regprocedure('public.select_plan(text)') IS NULL AS unsafe_select_plan_absent,
    to_regprocedure('public.admin_update_organization_subscription(uuid,text,text,text,text)') IS NOT NULL AS guarded_subscription_rpc,
    current_setting('cron.launch_active_jobs')='off' AND to_regnamespace('net') IS NULL
      AND NOT EXISTS (SELECT 1 FROM cron.job) AND NOT EXISTS (SELECT 1 FROM cron.job_run_details) AS scheduler_isolated`);
  if (!Object.values(contracts).every(Boolean)) throw new Error(`Missing critical schema contracts: ${JSON.stringify(contracts)}`);
  console.log(JSON.stringify({ total: files.length, passed: files.length - failures.length - repaired.length - isolated.length, repaired, isolated, failures, unexpected, resolved, missingRepairs }, null, 2));
  if (failures.length || resolved.length || missingRepairs.length || isolated.length!==1 || (process.argv.includes('--strict') && (repaired.length || isolated.length))) process.exitCode = 1;
  else {
    const openSession = async () => { const c = new Client(settings); await c.connect(); return c; };
    await testCreditTransactions(client, openSession);
    await testCreditConcurrencyReal(client, openSession);
    await testStockCreditIntegrityReal(client, openSession);
    await testCashConcurrencyReal(client, openSession);
    await testPurchaseOrderAtomicReal(client, openSession);
    await testOfflineQueueSupervisionReal(client, openSession);
    await testRlsMultiTableReal(client, openSession);
    await testRlsBatch2Real(client, openSession);
    await testRlsBatch3Real(client, openSession);
    await testSecurityHardeningReal(client, openSession);
    await testInventoryCountsReal(client, openSession);
    await testSplitPaymentsReal(client, openSession);
    await testSaleReturnsReal(client, openSession);
    await testCreditSchedulesReal(client, openSession);
    await testStoreRemovalReal(client, openSession);
  }
} finally {
  await client.end();
}
