import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const guard = readFileSync('scripts/admin/mkp008_atomic_cost_history_guard.sql.example','utf8');
const wrapper = readFileSync('scripts/admin/mkp008_atomic_cost_history_once.sql.example','utf8');
const native = readFileSync('scripts/test-supabase-native-snapshot.mjs','utf8');

describe('MKP-008 private atomic cost-history receipt candidate', () => {
  it('keeps the new implementation behind the UUID wrapper', () => {
    expect(wrapper).toContain('public.receive_purchase_order_logged_guarded(p_order_id,p_received_items,p_receipt_id,p_notes)');
    expect(wrapper).toContain('Conflit de rejeu de réception');
    expect(wrapper).toContain('FOR UPDATE');
    expect(guard).toContain('public.receive_purchase_order_logged_guarded(');
    expect(guard).toMatch(/REVOKE EXECUTE ON FUNCTION public\.receive_purchase_order_logged_guarded\(uuid,jsonb,uuid,text\)\s+FROM PUBLIC, anon, authenticated/);
    expect(guard).not.toMatch(/^\s*GRANT EXECUTE\b/im);
  });

  it('records the before and after values in the same guarded transaction', () => {
    expect(guard).toContain('v_prev_stock');
    expect(guard).toContain('v_prev_cost');
    expect(guard).toContain('RETURNING stock_quantity, cost_price INTO v_new_stock, v_new_cost');
    expect(guard).toContain('INSERT INTO public.purchase_receipt_cost_history');
    expect(guard).toContain('p_receipt_id, p_order_id, v_line.id, v_product_id');
    expect(guard.indexOf('INSERT INTO public.purchase_receipt_cost_history'))
      .toBeLessThan(guard.indexOf('UPDATE public.purchase_order_items'));
  });

  it('retains tenant, store and role checks without new application migrations', () => {
    for (const part of [
      'public.is_member_of_organization(v_org_id)',
      "ur.role IN ('admin','manager')",
      'AND organization_id=v_org_id',
      'AND store_id IS NOT DISTINCT FROM v_order.store_id',
      'v_qty > v_line.quantity_ordered - COALESCE(v_line.quantity_received,0)',
      'v_line.unit_cost IS NULL OR v_line.unit_cost < 0',
    ]) expect(guard).toContain(part);
    expect(guard).toContain('NOT A NUMBERED MIGRATION');
    expect(wrapper).toContain('NOT A NUMBERED MIGRATION');
  });

  it('has an integration test with a rollback-only disposable Supabase probe', () => {
    expect(native).toContain("SAVEPOINT mkp008_atomic_journal_probe");
    expect(native).toContain("ROLLBACK TO SAVEPOINT mkp008_atomic_journal_probe");
    expect(native).toContain('MKP-008 actual atomic candidate PASS');
  });

  it('uses valid named PL/pgSQL quoting instead of bare dollar markers', () => {
    expect(guard).toContain('AS $mkp008_guarded$');
    expect(guard).toContain('$mkp008_guarded$;');
    expect(wrapper).toContain('AS $mkp008_once$');
    expect(wrapper).toContain('$mkp008_once$;');
  });
});
