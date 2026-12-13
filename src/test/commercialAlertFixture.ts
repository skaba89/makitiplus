import type { CommercialAlertInput } from "@/lib/commercialAlerts";

/** Known organization snapshot: negative catalog margin, zero stock, and stable rotation. */
export const commercialAlertFixture: CommercialAlertInput = {
  asOf: "2026-12-11",
  periodDays: 30,
  leadDays: 7,
  trendThresholdPercent: 10,
  products: [
    { id: "riz", name: "Riz cassé", stockQuantity: 20, minStock: 0, priceMinor: 500, costMinor: 800 },
    { id: "huile", name: "Huile", stockQuantity: 0, minStock: 5, priceMinor: 2000, costMinor: 1000 },
    { id: "savon", name: "Savon", stockQuantity: 30, minStock: 2, priceMinor: 1500, costMinor: 900 },
  ],
  sales: [
    { productId: "riz", quantity: 10, unitPriceMinor: 500, unitCostMinor: 500, soldOn: "2026-12-01" },
    { productId: "riz", quantity: 10, unitPriceMinor: 500, unitCostMinor: 500, soldOn: "2026-11-01" },
    { productId: "savon", quantity: 15, unitPriceMinor: 1500, unitCostMinor: 900, soldOn: "2026-12-01" },
    { productId: "savon", quantity: 15, unitPriceMinor: 1500, unitCostMinor: 900, soldOn: "2026-11-01" },
  ],
  incoming: [],
};
