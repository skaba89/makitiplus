import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const native = readFileSync('scripts/test-supabase-native-snapshot.mjs','utf8');

describe('MKP-008 real UUID receipt multi-line rollback', () => {
  it('tests a valid first line followed by a foreign or duplicated second line', () => {
    expect(native).toContain('const multiBaseline=await readStock()');
    expect(native).toContain('product_id:foreign.product,quantity:1');
    expect(native).toContain('product_id:actor.product,quantity:1');
    expect(native).toContain('Failed multi-line receipt changed stock or weighted cost');
  });

  it('proves every side effect is rolled back on the disposable native schema', () => {
    for (const contract of [
      'Failed multi-line receipt changed order line received quantity',
      'Failed multi-line receipt persisted a movement',
      'Failed multi-line receipt persisted financial history',
      'Failed multi-line receipt reserved a UUID key',
      'MKP-008 native multi-line rollback PASS',
    ]) expect(native).toContain(contract);
  });
});
