import {
  DEFAULT_LEAD_DAYS,
  DEFAULT_PERIOD_DAYS,
  DEFAULT_TREND_THRESHOLD_PERCENT,
  type CommercialAlertInput,
  type CommercialIncomingInput,
  type CommercialProductInput,
  type CommercialSaleInput,
  parseUtcDate,
} from "@/lib/commercialAlerts";

const MAX_QUANTITY = 2147483647;
const OPEN_PURCHASE_ORDER_STATUSES = new Set(["draft", "sent", "confirmed", "partial"]);

export interface RejectedCommercialRow {
  source: "product" | "sale" | "incoming";
  id: string;
  reason: "invalid_number" | "invalid_date" | "duplicate_product" | "missing_name" | "missing_product";
}

export interface CommercialAlertSnapshot {
  input: CommercialAlertInput;
  rejected: RejectedCommercialRow[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readInteger(value: unknown, max: number): number | null {
  let numeric: number;
  if (typeof value === "number") numeric = value;
  else if (typeof value === "string" && /^\d+$/.test(value)) numeric = Number(value);
  else return null;
  if (!Number.isSafeInteger(numeric) || numeric < 0 || numeric > max) return null;
  return numeric;
}

function readMoney(value: unknown, allowNull: boolean): number | null | undefined {
  if (value === null || value === undefined) return allowNull ? null : undefined;
  const numeric = readInteger(value, Number.MAX_SAFE_INTEGER);
  return numeric === null ? undefined : numeric;
}

function readSoldOn(value: unknown): string | null {
  if (typeof value !== "string" || value.length < 10) return null;
  const soldOn = value.slice(0, 10);
  try {
    parseUtcDate(soldOn);
  } catch {
    return null;
  }
  return soldOn;
}

function asRows(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function buildCommercialAlertInput(args: {
  asOf: string;
  periodDays?: number;
  leadDays?: number;
  trendThresholdPercent?: number;
  products: unknown;
  sales: unknown;
  purchaseOrders: unknown;
}): CommercialAlertSnapshot {
  parseUtcDate(args.asOf);
  const rejected: RejectedCommercialRow[] = [];
  const products: CommercialProductInput[] = [];
  const seen = new Set<string>();
  for (const row of asRows(args.products)) {
    if (!isRecord(row) || typeof row.id !== "string" || !row.id) {
      rejected.push({ source: "product", id: "", reason: "missing_product" });
      continue;
    }
    if (row.is_active === false) continue;
    const name = typeof row.name === "string" ? row.name.trim() : "";
    if (!name) {
      rejected.push({ source: "product", id: row.id, reason: "missing_name" });
      continue;
    }
    if (seen.has(row.id)) {
      rejected.push({ source: "product", id: row.id, reason: "duplicate_product" });
      continue;
    }
    const stockQuantity = readInteger(row.stock_quantity, MAX_QUANTITY);
    const minStock = readInteger(row.min_stock_alert ?? 0, MAX_QUANTITY);
    const priceMinor = readMoney(row.price, false);
    const costMinor = readMoney(row.cost_price, true);
    if (stockQuantity === null || minStock === null || priceMinor == null || costMinor === undefined) {
      rejected.push({ source: "product", id: row.id, reason: "invalid_number" });
      continue;
    }
    seen.add(row.id);
    products.push({ id: row.id, name, stockQuantity, minStock, priceMinor, costMinor });
  }

  const sales: CommercialSaleInput[] = [];
  for (const row of asRows(args.sales)) {
    if (!isRecord(row)) continue;
    const saleId = typeof row.id === "string" ? row.id : "";
    const soldOn = readSoldOn(row.created_at);
    if (!soldOn) {
      rejected.push({ source: "sale", id: saleId, reason: "invalid_date" });
      continue;
    }
    for (const item of asRows(row.sale_items)) {
      if (!isRecord(item)) {
        rejected.push({ source: "sale", id: saleId, reason: "invalid_number" });
        continue;
      }
      const quantity = readInteger(item.quantity, MAX_QUANTITY);
      const unitPriceMinor = readMoney(item.unit_price, false);
      const unitCostMinor = readMoney(item.cost_price, true);
      const productId = typeof item.product_id === "string" ? item.product_id : null;
      if (quantity === null || unitPriceMinor == null || unitCostMinor === undefined) {
        rejected.push({ source: "sale", id: productId ?? saleId, reason: "invalid_number" });
        continue;
      }
      sales.push({ productId, quantity, unitPriceMinor, unitCostMinor, soldOn });
    }
  }

  const incoming: CommercialIncomingInput[] = [];
  for (const order of asRows(args.purchaseOrders)) {
    if (!isRecord(order) || typeof order.status !== "string" || !OPEN_PURCHASE_ORDER_STATUSES.has(order.status)) continue;
    const orderId = typeof order.id === "string" ? order.id : "";
    for (const item of asRows(order.purchase_order_items)) {
      if (!isRecord(item) || typeof item.product_id !== "string" || !item.product_id) {
        rejected.push({ source: "incoming", id: orderId, reason: "missing_product" });
        continue;
      }
      const ordered = readInteger(item.quantity_ordered, MAX_QUANTITY);
      const received = readInteger(item.quantity_received, MAX_QUANTITY);
      if (ordered === null || received === null || received > ordered) {
        rejected.push({ source: "incoming", id: item.product_id, reason: "invalid_number" });
        continue;
      }
      incoming.push({ productId: item.product_id, quantity: ordered - received });
    }
  }

  return {
    input: {
      asOf: args.asOf,
      periodDays: args.periodDays ?? DEFAULT_PERIOD_DAYS,
      leadDays: args.leadDays ?? DEFAULT_LEAD_DAYS,
      trendThresholdPercent: args.trendThresholdPercent ?? DEFAULT_TREND_THRESHOLD_PERCENT,
      products,
      sales,
      incoming,
    },
    rejected,
  };
}
