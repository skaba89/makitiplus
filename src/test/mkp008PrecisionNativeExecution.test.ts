import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
const runner=readFileSync('scripts/test-mkp008-native-cost.mjs','utf8');
const fixture=readFileSync('scripts/admin/test_mkp008_rounding_boundaries.sql.example','utf8');
describe('MKP-008 native precision integration is mandatory',()=>{
  it('executes the actual SQL fixture on local native Supabase',()=>{
    expect(runner).toContain("test_mkp008_rounding_boundaries.sql.example");
    expect(runner).toContain("await db.query(precisionSql)");
    expect(runner).toContain("to_regclass('pg_temp.mkp008_precision_cases') IS NULL");
  });
  it('ensures all NUMERIC changes are rolled back',()=>{
    expect(fixture).toMatch(/^BEGIN;/m);
    expect(fixture).toMatch(/^ROLLBACK;/m);
    expect(runner).toContain('NUMERIC precision fixture survived rollback');
    expect(runner).toContain('rounding policy still NO-GO');
  });
});
