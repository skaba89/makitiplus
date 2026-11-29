// MKP-008: two independent PostgreSQL sessions, LOCAL UNLINKED SUPABASE ONLY.
// Advisory and row-level locks verify inter-session ordering, NOT the receipt RPC.
// A synthetic table is created and dropped on disposable local Supabase only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';

assert.equal(process.argv.length,3,'Usage: node scripts/test-mkp008-two-sessions.mjs <local-status.json>');
const status=JSON.parse(readFileSync(process.argv[2],'utf8'));
const url=new URL(status.DB_URL);
assert.equal(url.protocol,'postgresql:');
assert.ok(['localhost','127.0.0.1'].includes(url.hostname),'remote host forbidden');
assert.equal(url.port,'54322','non-default Supabase local port forbidden');
assert.equal(url.pathname,'/postgres');
const first=new Client({connectionString:url.href,ssl:false});
const second=new Client({connectionString:url.href,ssl:false});
let firstOpen=false,secondOpen=false,firstTx=false,secondTx=false;
let rowProbeCreated=false;
const probeTable='mkp008_lock_'+randomUUID().replaceAll('-','');
try {
  await first.connect();firstOpen=true;
  await second.connect();secondOpen=true;
  for(const db of [first,second]){
    const {rows:[identity]}=await db.query(
      'SELECT current_database() AS db,inet_server_port() AS port');
    assert.equal(identity.db,'postgres');
    assert.equal(identity.port,5432);
  }
  // PG advisory lock key is dedicated to this disposable test.
  const key=826008271;
  await first.query('BEGIN');firstTx=true;
  await second.query('BEGIN');secondTx=true;
  await first.query('SELECT pg_advisory_xact_lock($1)',[key]);
  const blocked=await second.query(
    'SELECT pg_try_advisory_xact_lock($1) AS acquired',[key]);
  assert.equal(blocked.rows[0].acquired,false,
    'Second session acquired an already held transaction lock');
  await first.query('COMMIT');firstTx=false;
  const available=await second.query(
    'SELECT pg_try_advisory_xact_lock($1) AS acquired',[key]);
  assert.equal(available.rows[0].acquired,true,
    'Lock did not become available after first transaction committed');
  await second.query('ROLLBACK');secondTx=false;

  // Test a real PostgreSQL row-level FOR UPDATE lock with two clients.
  // The only table created has a randomized test-only name on this local
  // disposable database and is dropped in finally, including on failure.
  await first.query(`CREATE TABLE public.${probeTable}(
    id integer PRIMARY KEY, quantity integer NOT NULL)`);
  rowProbeCreated=true;
  await first.query(`INSERT INTO public.${probeTable}(id,quantity) VALUES (1,10)`);
  await first.query('BEGIN');firstTx=true;
  await first.query(`UPDATE public.${probeTable} SET quantity=quantity+5 WHERE id=1`);
  await second.query('BEGIN');secondTx=true;
  await assert.rejects(
    second.query(`SELECT quantity FROM public.${probeTable} WHERE id=1 FOR UPDATE NOWAIT`),
    {code:'55P03'},
    'Second session should reject NOWAIT while row is locked',
  );
  await second.query('ROLLBACK');secondTx=false;
  const pending=(await first.query(
    `SELECT quantity FROM public.${probeTable} WHERE id=1`)).rows[0];
  assert.equal(pending.quantity,15);
  await first.query('COMMIT');firstTx=false;
  await second.query('BEGIN');secondTx=true;
  const visible=(await second.query(
    `SELECT quantity FROM public.${probeTable} WHERE id=1 FOR UPDATE NOWAIT`)).rows[0];
  assert.equal(visible.quantity,15,'Committed row was not visible after lock release');
  await second.query('ROLLBACK');secondTx=false;
  console.log('MKP-008 two-session PostgreSQL row lock PASS: NOWAIT conflict, commit, stable quantity (not receipt RPC)');

  console.log('MKP-008 two-session PostgreSQL transaction lock PASS (not receipt RPC)');
} finally {
  if(secondTx)await second.query('ROLLBACK').catch(()=>{});
  if(firstTx)await first.query('ROLLBACK').catch(()=>{});
  if(rowProbeCreated && firstOpen)await first.query(`DROP TABLE IF EXISTS public.${probeTable}`).catch(()=>{});
  if(secondOpen)await second.end();
  if(firstOpen)await first.end();
}
