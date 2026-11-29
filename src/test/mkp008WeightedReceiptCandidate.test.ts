import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (file: string) => readFileSync(file, 'utf8');
const current = read('scripts/admin/receive_purchase_order_guard.sql.example');
const candidate = read('scripts/admin/receive_purchase_order_weighted_cost_candidate.sql.example');
const currentPrefix = current.slice(0, current.indexOf('    UPDATE public.products\n'));
const candidatePrefix = candidate.slice(0, candidate.indexOf('    -- The source cost'));
const after = "    UPDATE public.purchase_order_items\n";
const currentSuffix = current.slice(current.indexOf(after));
const candidateSuffix = candidate.slice(candidate.indexOf(after));

describe('MKP-008: review-only guarded receipt cost candidate', () => {
  it('retains auth, tenant, order lock, quantity and store protections verbatim', () => {
    expect(candidatePrefix.endsWith(currentPrefix)).toBe(true);
    expect(candidateSuffix).toBe(currentSuffix);
  });

  it('gets cost from the purchase order line, not from the caller JSON', () => {
    expect(candidate).toContain('v_line.unit_cost IS NULL OR v_line.unit_cost < 0');
    expect(candidate).toContain('WHEN stock_quantity=0 THEN v_line.unit_cost');
    expect(candidate).toMatch(/stock_quantity::numeric \* cost_price\s*\+ v_qty::numeric \* v_line\.unit_cost/);
    expect(candidate).not.toContain("v_item->>'unit_cost'");
  });

  it('updates cost and stock together and does not alter historic sale snapshots', () => {
    expect(candidate).toMatch(/UPDATE public\.products\s+SET cost_price=CASE[\s\S]*?stock_quantity=stock_quantity\+v_qty/);
    expect(candidate).toContain('AND organization_id=v_org_id');
    expect(candidate).toContain('AND store_id IS NOT DISTINCT FROM v_order.store_id');
    expect(candidate).not.toMatch(/UPDATE\s+public\.sale_items/i);
  });

  it('remains explicitly nondeployable until UUID cutover and cost history are designed', () => {
    expect(candidate).toContain('NOT A NUMBERED MIGRATION');
    expect(candidate).toContain('DO NOT RUN ON A REAL DATABASE');
    expect(candidate).toContain('NO-GO release');
  });
});
