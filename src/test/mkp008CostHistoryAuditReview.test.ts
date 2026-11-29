import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
const sql=readFileSync('scripts/admin/audit_mkp008_cost_history_consistency.sql.example','utf8');
describe('MKP-008 read-only financial journal reconciliation',()=>{
  it('never modifies schema, authorization or financial data',()=>{
    expect(sql).toContain('READ-ONLY');
    expect(sql).toMatch(/WITH checks AS \(/);
    for(const forbidden of [
      /^\s*(?:INSERT|UPDATE|DELETE|TRUNCATE|ALTER|CREATE|DROP|GRANT|REVOKE)\b/im,
      /\bEXECUTE\b/i,
    ])expect(sql).not.toMatch(forbidden);
  });
  it('checks financial formula, receipt UUID and tenant/order scope',()=>{
    for(const code of [
      'stock_balance_mismatch','zero_stock_cost_mismatch',
      'weighted_cost_arithmetic_mismatch','order_tenant_mismatch',
      'order_line_mismatch','product_tenant_mismatch',
      'order_store_mismatch','receipt_uuid_ledger_mismatch',
    ]) expect(sql).toContain(code);
  });
  it('does not mistake later legitimate product valuation for a mismatch',()=>{
    expect(sql).toContain('CURRENT cost_price');
    expect(sql).not.toMatch(/prod\.cost_price/i);
    expect(sql).toContain('WHERE issue_code IS NOT NULL');
  });
});
