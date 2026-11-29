import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
const fixture=readFileSync('scripts/admin/test_mkp008_rounding_boundaries.sql.example','utf8');
describe('MKP-008 financial rounding review gate',()=>{
  it('remains ephemeral and explicitly separates rounding policy from DB behavior',()=>{
    expect(fixture).toMatch(/^BEGIN;/m);
    expect(fixture).toMatch(/^ROLLBACK;/m);
    expect(fixture).toContain('CREATE TEMP TABLE mkp008_precision_cases');
    expect(fixture).toContain('Not a production rounding policy');
  });
  it('characterizes boundary inputs and NUMERIC arithmetic',()=>{
    for(const scenario of ['zero-stock','exact-fraction','tiny-price',
      'large-quantity','free-incoming','zero-opening-cost']){
      expect(fixture).toContain(scenario);
    }
    expect(fixture).toContain('round(0.015::numeric,2)');
    expect(fixture).toContain('trunc(0.015::numeric,2)');
  });
});
