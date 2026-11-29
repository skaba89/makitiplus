import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const schema = readFileSync(
  'scripts/admin/mkp008_cost_history_schema.sql.example',
  'utf8',
);
const poMigration = readFileSync(
  'supabase/migrations/20260702130001_purchase_orders.sql',
  'utf8',
);

describe('MKP-008 cost-history journal review contract', () => {
  it('tracks receipt, tenant, store, actor and original PO row', () => {
    for (const part of [
      'receipt_id uuid NOT NULL',
      'purchase_order_id uuid NOT NULL',
      'purchase_order_item_id uuid NOT NULL',
      'product_id uuid NOT NULL',
      'organization_id uuid NOT NULL',
      'store_id uuid',
      'actor_id uuid NOT NULL',
    ]) expect(schema).toContain(part);
  });

  it('records quantity and cost before/after with invalid-value constraints', () => {
    for (const part of [
      'previous_stock_quantity integer NOT NULL CHECK (previous_stock_quantity >= 0)',
      'received_quantity integer NOT NULL CHECK (received_quantity > 0)',
      'new_stock_quantity integer NOT NULL CHECK (new_stock_quantity >= 0)',
      'previous_unit_cost numeric NOT NULL CHECK (previous_unit_cost >= 0)',
      'received_unit_cost numeric NOT NULL CHECK (received_unit_cost >= 0)',
      'new_weighted_unit_cost numeric NOT NULL CHECK (new_weighted_unit_cost >= 0)',
      'new_stock_quantity = previous_stock_quantity + received_quantity',
      'UNIQUE (receipt_id, product_id)',
    ]) expect(schema).toContain(part);
  });

  it('does not grant direct client writes or disable tenant row security', () => {
    expect(schema).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(schema).toMatch(/FORCE ROW LEVEL SECURITY/);
    expect(schema).toMatch(/REVOKE ALL ON TABLE public\.purchase_receipt_cost_history\s+FROM PUBLIC, anon, authenticated/);
    expect(schema).not.toMatch(/^\s*GRANT\s+(?:INSERT|UPDATE|DELETE|ALL)\b/im);
    expect(schema).not.toMatch(/^\s*CREATE POLICY\b/im);
  });

  it('refuses direct updates and deletes through an append-only trigger', () => {
    expect(schema).toContain('CREATE TRIGGER trg_mkp008_cost_history_append_only');
    expect(schema).toContain('BEFORE UPDATE OR DELETE ON public.purchase_receipt_cost_history');
    expect(schema).toContain('mkp008_reject_cost_history_mutation');
    expect(schema).toContain('AS $mkp008_trigger
    expect(schema).toContain("USING ERRCODE = '42501'");
  });

  it('is deliberately not an executable production migration', () => {
    expect(schema).toContain('NOT a numbered migration');
    expect(schema).toContain('DO NOT RUN on real/pilot/customer databases');
    expect(schema).toContain('NOT a completed feature');
  });

  it('uses an existing purchase order item unit cost type in the repository', () => {
    expect(poMigration).toMatch(/unit_cost\s+NUMERIC\(12,2\)/i);
  });
});
);
    expect(schema).toContain('$mkp008_trigger$;');
    expect(schema).toContain("USING ERRCODE = '42501'");
  });

  it('is deliberately not an executable production migration', () => {
    expect(schema).toContain('NOT a numbered migration');
    expect(schema).toContain('DO NOT RUN on real/pilot/customer databases');
    expect(schema).toContain('NOT a completed feature');
  });

  it('uses an existing purchase order item unit cost type in the repository', () => {
    expect(poMigration).toMatch(/unit_cost\s+NUMERIC\(12,2\)/i);
  });
});
