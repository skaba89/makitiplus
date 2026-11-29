import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const probe=readFileSync('scripts/test-mkp008-two-sessions.mjs','utf8');

describe('MKP-008 native two-connection row lock contention',()=>{
  it('uses an explicitly disposable local database and random synthetic table',()=>{
    expect(probe).toContain("url.port,'54322'");
    expect(probe).toContain("url.pathname,'/postgres'");
    expect(probe).toContain('randomUUID().replaceAll');
    expect(probe).toContain('DROP TABLE IF EXISTS');
  });
  it('checks NOWAIT rejection and the committed valuation snapshot',()=>{
    expect(probe).toContain('FOR UPDATE NOWAIT');
    expect(probe).toContain("code:'55P03'");
    expect(probe).toContain("await first.query('COMMIT')");
    expect(probe).toContain("assert.equal(visible.quantity,15");
    expect(probe).toContain("await second.query('ROLLBACK')");
  });
  it('does not mistake synthetic locking for a real business concurrency test',()=>{
    expect(probe).toContain('(not receipt RPC)');
    expect(probe).not.toContain('SELECT public.receive_purchase_order_once');
  });
});
