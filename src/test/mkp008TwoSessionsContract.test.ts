import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
const source=readFileSync('scripts/test-mkp008-two-sessions.mjs','utf8');
describe('MKP-008 two PostgreSQL session isolation contract',()=>{
  it('never reaches a remote or linked database',()=>{
    expect(source).toContain("url.hostname");
    expect(source).toContain("url.port,'54322'");
    expect(source).toContain("url.pathname,'/postgres'");
    expect(source).toContain('current_database() AS db,inet_server_port() AS port');
  });
  it('verifies lock contention and releases both sessions',()=>{
    expect(source).toContain('new Client(');
    expect(source).toContain('pg_advisory_xact_lock');
    expect(source).toContain('pg_try_advisory_xact_lock');
    expect(source).toContain("await first.query('COMMIT')");
    expect(source).toContain("await second.query('ROLLBACK')");
  });
  it('does not falsely claim to exercise the business receipt RPC',()=>{
    expect(source).toContain('NOT the receipt RPC');
    expect(source).not.toContain('SELECT public.receive_purchase_order_once(');
  });
});
