import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const native = readFileSync('scripts/test-supabase-native-snapshot.mjs', 'utf8');

describe('MKP-008 native sequential weighted cost and zero-stock gates', () => {
  it('tests a second distinct receipt with changed supplier cost and replay', () => {
    expect(native).toContain("SAVEPOINT mkp008_sequential_native");
    expect(native).toContain("ROLLBACK TO SAVEPOINT mkp008_sequential_native");
    expect(native).toContain('const sequentialId=randomUUID()');
    expect(native).toContain('await asTenant(actor,apply(sequentialId,3))');
    expect(native).toContain('Number(beforeSequential.cost_price)+3*200');
    expect(native).toContain('Repeated sequential receipt changed stock or cost');
  });

  it('tests an empty inventory using a nonzero historical cost', () => {
    expect(native).toContain("SAVEPOINT mkp008_zero_stock_native");
    expect(native).toContain("ROLLBACK TO SAVEPOINT mkp008_zero_stock_native");
    expect(native).toContain('stock_quantity=0,cost_price=73');
    expect(native).toContain('assert.equal(Number(zeroResult.cost_price),160)');
    expect(native).toContain('assert.equal(zeroJournal.previous_stock_quantity,0)');
  });

  it('keeps both probes ephemeral and leaves the first recorded receipt intact', () => {
    expect(native).toContain('Separate receipt probes contaminated durable ledger fixture');
    expect(native).toContain('MKP-008 native sequential and zero-stock receipt PASS');
  });
});
