// Executes the MKP-008 arithmetic characterization ONLY on an unlinked,
// loopback-only Supabase database created by the native-snapshot CI workflow.
// The SQL creates a TEMP table and always ROLLBACKs. No production writes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Client } from 'pg';
import { execFileSync } from 'node:child_process';

assert.equal(process.argv.length, 3, 'Usage: node test-mkp008-native-cost.mjs <supabase-local-status.json>');
const status = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const url = new URL(status.DB_URL);
assert.equal(url.protocol, 'postgresql:', 'Database must use PostgreSQL');
assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname), 'Remote DB forbidden');
assert.equal(url.port, '54322', 'Only default local Supabase DB port is allowed');
assert.equal(url.pathname, '/postgres', 'Only disposable local Supabase database is allowed');

const sql = readFileSync(
  new URL('./admin/test_mkp008_cost_average.sql.example', import.meta.url),
  'utf8',
);
assert.match(sql, /^BEGIN;/m);
assert.match(sql, /^ROLLBACK;/m);
assert.match(sql, /CREATE TEMP TABLE mkp008_cost_cases/);
const db = new Client({ connectionString: url.href, ssl: false });
await db.connect();
try {
  // Hard fail unless this is the local disposable project initialized by CI.
  const { rows: [identity] } = await db.query(
    "SELECT current_database() AS db, inet_server_port() AS port",
  );
  assert.equal(identity.db, 'postgres');
  assert.equal(identity.port, 5432);
  await db.query(sql);
  const { rows: [check] } = await db.query(
    "SELECT to_regclass('pg_temp.mkp008_cost_cases') IS NULL AS cleaned",
  );
  assert.equal(check.cleaned, true, 'Temporary test relation survived rollback');
  console.log('MKP-008 nine SQL arithmetic cases PASS; transaction rolled back on local Supabase');

  // The published precision fixture must actually execute against NUMERIC,
  // not merely pass static Vitest string checks. A local transaction rolls
  // back every temporary table; no financial production policy is implied.
  const precisionSql = readFileSync(
    new URL('./admin/test_mkp008_rounding_boundaries.sql.example', import.meta.url),
    'utf8',
  );
  assert.match(precisionSql, /^BEGIN;/m);
  assert.match(precisionSql, /^ROLLBACK;/m);
  assert.match(precisionSql, /CREATE TEMP TABLE mkp008_precision_cases/);
  assert.match(precisionSql, /DO \$mkp008_precision\$/);
  await db.query(precisionSql);
  const { rows: [precisionCleanup] } = await db.query(
    "SELECT to_regclass('pg_temp.mkp008_precision_cases') IS NULL AS cleaned",
  );
  assert.equal(precisionCleanup.cleaned,true,'NUMERIC precision fixture survived rollback');
  console.log('MKP-008 native NUMERIC precision boundaries PASS (rounding policy still NO-GO)');


  // Second independent transaction: sequential receipts, idempotent replay
  // and historical sale-cost snapshot, all on temporary synthetic tables.
  const marginsSql = readFileSync(
    new URL('./admin/test_mkp008_sequential_margins.sql.example', import.meta.url),
    'utf8',
  );
  assert.match(marginsSql, /^BEGIN;/m);
  assert.match(marginsSql, /^ROLLBACK;/m);
  assert.match(marginsSql, /CREATE TEMP TABLE mkp008_fixture_product/);
  await db.query(marginsSql);
  for (const table of ['mkp008_fixture_product', 'mkp008_fixture_receipts', 'mkp008_fixture_sales']) {
    const { rows: [after] } = await db.query(
      'SELECT to_regclass($1) IS NULL AS cleaned',
      [`pg_temp.${table}`],
    );
    assert.equal(after.cleaned, true, `Temporary test relation survived rollback: ${table}`);
  }
  console.log('MKP-008 sequential WAC, UUID replay and historical margin fixtures PASS');
  // Independent PostgreSQL transaction fixture for ledger uniqueness and
  // the rollback of both stock and journal after a failing constraint.
  const ledgerSql = readFileSync(
    new URL('./admin/test_mkp008_journal_rollback.sql.example', import.meta.url),
    'utf8',
  );
  assert.match(ledgerSql, /^BEGIN;/m);
  assert.match(ledgerSql, /^ROLLBACK;/m);
  assert.match(ledgerSql, /CREATE TEMP TABLE mkp008_journal_history/);
  // Catch malformed PL/pgSQL dollar quotes before connecting to PostgreSQL.
  assert.doesNotMatch(ledgerSql, /(?:^|\n)(?:DO \$|END \$;)(?:\r?\n|$)/);
  await db.query(ledgerSql);
  for (const table of ['mkp008_journal_product', 'mkp008_journal_history']) {
    const { rows: [after] } = await db.query(
      'SELECT to_regclass($1) IS NULL AS cleaned',
      [`pg_temp.${table}`],
    );
    assert.equal(after.cleaned, true, `Temporary ledger fixture survived rollback: ${table}`);
  }
  console.log('MKP-008 duplicate UUID journal and atomic rollback fixture PASS');
} finally {
  await db.end();
}
// Two independent connections check transaction-lock contention on this
// exact same disposable local DB; no persistence or real receipt RPC involved.
execFileSync(process.execPath,[
  new URL('./test-mkp008-two-sessions.mjs',import.meta.url).pathname,
  process.argv[2],
],{stdio:'inherit',timeout:20000});

