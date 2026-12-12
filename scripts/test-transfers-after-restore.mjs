import assert from 'node:assert/strict';
import { Client } from 'pg';
import { testStockTransferGate } from './test-stock-transfer-gate.mjs';

// Only the local, ephemeral Actions service used by replay and restore.
const port = Number(process.env.MKP_TEST_PG_PORT);
assert.ok(process.env.GITHUB_ACTIONS === 'true' && Number.isInteger(port) && port > 0 && port <= 65535,
  'Expected the disposable PostgreSQL service port from GitHub Actions');
const connect = async () => {
  const client = new Client({
    host: '127.0.0.1', port, user: 'postgres', password: 'postgres',
    database: 'postgres', ssl: false, connectionTimeoutMillis: 5000,
  });
  await client.connect();
  return client;
};

const db = await connect();
try {
  await testStockTransferGate(db, connect);
} finally {
  await db.end();
}
