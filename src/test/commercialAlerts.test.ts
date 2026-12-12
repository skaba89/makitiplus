import fs from "fs";
import path from "path";
import { describe, expect, it, vi } from "vitest";
import { commercialAlertAiGatewayFromEnv, requestCommercialAlertNarrative, toReadOnlyRequest } from "@/lib/commercialAlertAi";
import { evaluateCommercialAlerts, type CommercialAlertInput } from "@/lib/commercialAlerts";
import { buildCommercialAlertInput } from "@/lib/commercialAlertSnapshot";
import { commercialAlertFixture } from "@/test/commercialAlertFixture";

function input(overrides: Partial<CommercialAlertInput> = {}): CommercialAlertInput {
  return {
    asOf: "2026-12-11",
    periodDays: 30,
    leadDays: 7,
    trendThresholdPercent: 10,
    products: [{ id: "a", name: "Article", stockQuantity: 40, minStock: 0, priceMinor: 1000, costMinor: 400 }],
    sales: [],
    incoming: [],
    ...overrides,
  };
}

describe("commercial alerts fixture", () => {
  const report = evaluateCommercialAlerts(commercialAlertFixture);

  it("flags the negative catalog margin", () => {
    expect(report.alerts).toContainEqual({
      kind: "negative_margin",
      source: "catalog",
      productId: "riz",
      productName: "Riz cassé",
      priceMinor: 500,
      costMinor: 800,
      marginMinor: -300,
    });
  });

  it("flags zero stock and suggests a reorder without creating a purchase order", () => {
    expect(report.alerts).toContainEqual(expect.objectContaining({
      kind: "stockout_risk",
      productId: "huile",
      reason: "out_of_stock",
      stockQuantity: 0,
    }));
    expect(report.alerts).toContainEqual({
      kind: "reorder_suggestion",
      productId: "huile",
      productName: "Huile",
      quantity: 5,
      stockQuantity: 0,
      incomingQuantity: 0,
      createsPurchaseOrder: false,
    });
  });

  it("keeps a stable rotation out of the alert list", () => {
    expect(report.rotations).toContainEqual({
      productId: "savon",
      productName: "Savon",
      status: "stable",
      soldQuantity: 15,
      stockQuantity: 30,
    });
    expect(report.alerts.filter((alert) => alert.kind === "stock_rotation")).toEqual([]);
    expect(report.salesTrend).toEqual({ direction: "stable", currentMinor: 27500, previousMinor: 27500, changeMinor: 0 });
  });

  it("is deterministic", () => {
    expect(evaluateCommercialAlerts(commercialAlertFixture)).toEqual(report);
  });
});

describe("commercial alert rules", () => {
  it("ignores the previous period when classifying rotation", () => {
    const report = evaluateCommercialAlerts(input({
      products: [{ id: "a", name: "Article", stockQuantity: 10, minStock: 0, priceMinor: 100, costMinor: 50 }],
      sales: [
        { productId: "a", quantity: 2, unitPriceMinor: 100, unitCostMinor: 50, soldOn: "2026-12-01" },
        { productId: "a", quantity: 100, unitPriceMinor: 100, unitCostMinor: 50, soldOn: "2026-11-01" },
      ],
    }));
    expect(report.rotations[0].status).toBe("slow");
    expect(report.salesTrend.direction).toBe("falling");
  });

  it("classifies a fast rotation and a stock below the minimum", () => {
    const fast = evaluateCommercialAlerts(input({
      products: [{ id: "a", name: "Article", stockQuantity: 4, minStock: 0, priceMinor: 100, costMinor: 40 }],
      sales: [{ productId: "a", quantity: 20, unitPriceMinor: 100, unitCostMinor: 40, soldOn: "2026-12-01" }],
    }));
    expect(fast.rotations[0].status).toBe("fast");
    const low = evaluateCommercialAlerts(input({
      products: [{ id: "a", name: "Article", stockQuantity: 3, minStock: 5, priceMinor: 100, costMinor: 40 }],
    }));
    expect(low.alerts).toContainEqual(expect.objectContaining({ kind: "stockout_risk", reason: "below_minimum" }));
    expect(low.alerts).toContainEqual(expect.objectContaining({ kind: "reorder_suggestion", quantity: 2, createsPurchaseOrder: false }));
  });

  it("rejects a non-integer price", () => {
    expect(() => evaluateCommercialAlerts(input({
      products: [{ id: "a", name: "Article", stockQuantity: 1, minStock: 0, priceMinor: 1.5, costMinor: 1 }],
    }))).toThrow(RangeError);
  });
});

describe("commercial alert snapshot", () => {
  it("drops a fractional price and ignores a received purchase order", () => {
    const snapshot = buildCommercialAlertInput({
      asOf: "2026-12-11",
      products: [
        { id: "p", name: "Ok", stock_quantity: 1, min_stock_alert: 0, price: 100, cost_price: 40, is_active: true },
        { id: "bad", name: "Bad", stock_quantity: 1, min_stock_alert: 0, price: 10.5, cost_price: 1, is_active: true },
      ],
      sales: [],
      purchaseOrders: [
        { id: "done", status: "received", purchase_order_items: [{ product_id: "p", quantity_ordered: 5, quantity_received: 0 }] },
        { id: "open", status: "sent", purchase_order_items: [{ product_id: "p", quantity_ordered: 4, quantity_received: 1 }] },
      ],
    });
    expect(snapshot.input.products.map((product) => product.id)).toEqual(["p"]);
    expect(snapshot.rejected).toEqual([{ source: "product", id: "bad", reason: "invalid_number" }]);
    expect(snapshot.input.incoming).toEqual([{ productId: "p", quantity: 3 }]);
  });
});

describe("commercial alert AI path", () => {
  const report = evaluateCommercialAlerts(commercialAlertFixture);

  it("stays off and does not call fetch when no gateway is configured", async () => {
    const fetchImpl = vi.fn();
    expect(commercialAlertAiGatewayFromEnv({}, fetchImpl)).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
    await expect(requestCommercialAlertNarrative(report, null)).resolves.toEqual({ enabled: false });
  });

  it("returns only the narrative from a configured gateway", async () => {
    let sentBody = "";
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      sentBody = String(init?.body ?? "");
      return new Response(JSON.stringify({
        narrative: "texte",
        price: 12,
        stock_quantity: 4,
        payment: 1,
        journal: 9,
      }), { status: 200 });
    });
    const gateway = commercialAlertAiGatewayFromEnv(
      { VITE_COMMERCIAL_ALERT_AI_GATEWAY_URL: "https://gateway.example/alerts" },
      fetchImpl,
    );
    await expect(requestCommercialAlertNarrative(report, gateway)).resolves.toEqual({ enabled: true, narrative: "texte" });
    const body = JSON.parse(sentBody);
    expect(body.mode).toBe("read_only_suggestion");
    expect(Object.keys(body).sort()).toEqual(["mode", "summaries"]);
    for (const summary of body.summaries) {
      expect(Object.keys(summary).sort()).toEqual(["amountMinor", "kind", "productId", "quantity"]);
    }
    expect(toReadOnlyRequest(report).mode).toBe("read_only_suggestion");
  });
});

describe("commercial alert write boundary", () => {
  it("does not insert, update, or delete from the alert modules", () => {
    for (const file of [
      "src/lib/commercialAlerts.ts",
      "src/lib/commercialAlertAi.ts",
      "src/lib/commercialAlertSnapshot.ts",
      "src/pages/CommercialAlerts.tsx",
      "src/components/commercial-alerts/CommercialAlertsPanel.tsx",
    ]) {
      const source = fs.readFileSync(path.join(process.cwd(), file), "utf8");
      expect(source).not.toMatch(/\.(insert|update|upsert|delete)\s*\(/);
    }
    expect(fs.readFileSync(path.join(process.cwd(), "src/lib/commercialAlertAi.ts"), "utf8")).not.toMatch(/supabase/);
    const app = fs.readFileSync(path.join(process.cwd(), "src/App.tsx"), "utf8");
    expect(app).toContain('path="/dashboard/commercial-alerts"');
  });
});
