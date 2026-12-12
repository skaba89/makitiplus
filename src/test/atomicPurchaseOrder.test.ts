import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { buildAtomicPurchaseOrderArgs } from "@/lib/purchaseOrderValidation";

const root = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");
const sql = read("supabase/migrations/20261211230000_atomic_purchase_order.sql");
const page = read("src/pages/PurchaseOrders.tsx");
const replay = read("scripts/test-postgres-replay.mjs");

const line = {
  product_id: "30000000-0000-4000-8000-000000000021",
  product_name: "Riz",
  quantity_ordered: 10,
  quantity_received: 0,
  unit_cost: 1000,
  tax_rate: 18,
  line_total: 1,
};

describe("atomic purchase order client", () => {
  it("sends the scope and the lines, and omits client totals", () => {
    const args = buildAtomicPurchaseOrderArgs({
      storeId: "store-1",
      supplierId: "supplier-1",
      idempotencyKey: "idem-key-1",
      notes: "  laisser à la porte  ",
      expectedDelivery: "2026-12-20",
      lines: [line],
    });
    expect(args).toEqual({
      p_store_id: "store-1",
      p_supplier_id: "supplier-1",
      p_idempotency_key: "idem-key-1",
      p_notes: "laisser à la porte",
      p_expected_delivery: "2026-12-20",
      p_items: [{ product_id: line.product_id, quantity: 10, unit_cost: 1000, tax_rate: 18 }],
    });
    expect(JSON.stringify(args)).not.toMatch(/subtotal|total_amount|line_total|organization_id|order_number/);
  });

  it("requires a store, a supplier, a product and an idempotency key", () => {
    const base = {
      storeId: "store-1",
      supplierId: "supplier-1",
      idempotencyKey: "idem-key-1",
      notes: "",
      expectedDelivery: "",
      lines: [line],
    };
    expect(() => buildAtomicPurchaseOrderArgs({ ...base, storeId: null })).toThrow(/Magasin/);
    expect(() => buildAtomicPurchaseOrderArgs({ ...base, supplierId: "" })).toThrow(/Fournisseur/);
    expect(() => buildAtomicPurchaseOrderArgs({ ...base, idempotencyKey: "short" })).toThrow(/idempotence/);
    expect(() => buildAtomicPurchaseOrderArgs({
      ...base,
      lines: [{ ...line, product_id: null }],
    })).toThrow(/produit/);
  });

  it("creates the order with one RPC and does not delete a partial header", () => {
    const create = page.slice(page.indexOf("const createMutation"), page.indexOf("const updateStatusMutation"));
    expect(create).toContain("buildAtomicPurchaseOrderArgs");
    expect(create).toContain('rpc("create_purchase_order_atomic"');
    expect(create).not.toContain(".insert(");
    expect(create).not.toContain(".delete(");
    expect(create).not.toContain("generate_order_number");
    expect(create).not.toContain("purchase_order_items");
  });
});

describe("atomic purchase order SQL", () => {
  it("authorizes the organization and store before any write", () => {
    const body = sql.slice(sql.indexOf("BEGIN"), sql.indexOf("INSERT INTO public.purchase_orders"));
    expect(body).toContain("auth.uid()");
    expect(body).toContain("public.get_user_organization_id()");
    expect(body).toContain("public.is_member_of_organization(v_org_id)");
    expect(body).toContain("Accès refusé à cette organisation");
    expect(body).toContain("Magasin hors organisation ou inactif");
    expect(body).toContain("Fournisseur hors organisation ou inactif");
    expect(body.indexOf("Accès refusé à cette organisation")).toBeLessThan(body.indexOf("idempotency_key = p_idempotency_key"));
  });

  it("checks integers, computes totals, and allocates one order number", () => {
    expect(sql).toContain("COALESCE(v_item->>'quantity', '') !~ '^[0-9]{1,10}$'");
    expect(sql).toContain("COALESCE(v_item->>'unit_cost', '') !~ '^[0-9]{1,10}$'");
    expect(sql).toContain("Montant de taxe non entier");
    expect(sql).toContain("v_subtotal := v_subtotal + v_line_total");
    expect(sql).toContain("v_tax := v_tax + v_line_tax");
    expect(sql).toContain("pg_advisory_xact_lock");
    expect(sql).toContain("purchase_orders_org_idempotency_key");
    expect(sql).not.toMatch(/p_subtotal|p_total_amount|p_organization_id/);
  });

  it("raises after the header insert and does not delete the order", () => {
    const header = sql.indexOf("INSERT INTO public.purchase_orders");
    const refusal = sql.indexOf("Produit hors organisation ou inexistant");
    expect(header).toBeGreaterThan(0);
    expect(refusal).toBeGreaterThan(header);
    expect(sql).not.toMatch(/DELETE\s+FROM\s+public\.purchase_orders/i);
    expect(sql).not.toMatch(/EXCEPTION\s+WHEN\s+OTHERS/i);
    expect(sql).toContain('DROP POLICY IF EXISTS "po_insert_admin"');
    expect(sql).toContain('DROP POLICY IF EXISTS "poi_insert_admin"');
  });

  it("is exercised by the disposable PostgreSQL concurrency suite", () => {
    expect(replay).toContain("testPurchaseOrderAtomicReal");
    expect(read("scripts/test-purchase-order-concurrency-real.mjs")).toContain("Promise.allSettled");
    expect(read("scripts/test-purchase-order-concurrency-real.mjs")).toContain("po-xorg-store");
  });
});
