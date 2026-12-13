import { recommendReorder } from "@/lib/reorderRecommendation";

/** Deterministic commercial alerts. They never write prices, stock, payments, or a purchase order. */
export const LIVE_COMMERCIAL_ALERTS = [
  "sales_trend",
  "negative_margin",
  "stockout_risk",
  "stock_rotation",
  "reorder_suggestion",
] as const;

export const DEFAULT_PERIOD_DAYS = 30;
export const DEFAULT_LEAD_DAYS = 7;
export const DEFAULT_TREND_THRESHOLD_PERCENT = 10;
const MAX_QUANTITY = 2147483647;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface CommercialProductInput {
  id: string;
  name: string;
  stockQuantity: number;
  minStock: number;
  priceMinor: number;
  /** Null when the organization has no cost yet. That is not treated as zero. */
  costMinor: number | null;
}

export interface CommercialSaleInput {
  productId: string | null;
  quantity: number;
  unitPriceMinor: number;
  unitCostMinor: number | null;
  soldOn: string;
}

export interface CommercialIncomingInput {
  productId: string;
  quantity: number;
}

export interface CommercialAlertInput {
  asOf: string;
  periodDays: number;
  leadDays: number;
  trendThresholdPercent: number;
  products: CommercialProductInput[];
  sales: CommercialSaleInput[];
  incoming: CommercialIncomingInput[];
}

export interface SalesTrend {
  direction: "falling" | "rising" | "stable";
  currentMinor: number;
  previousMinor: number;
  changeMinor: number;
}

export interface StockRotation {
  productId: string;
  productName: string;
  status: "slow" | "stable" | "fast" | "not_applicable";
  soldQuantity: number;
  stockQuantity: number;
}

export type CommercialAlert =
  | (SalesTrend & { kind: "sales_trend"; direction: "falling" | "rising" })
  | {
      kind: "negative_margin";
      source: "catalog" | "sale";
      productId: string;
      productName: string;
      priceMinor: number | null;
      costMinor: number | null;
      marginMinor: number;
    }
  | {
      kind: "stockout_risk";
      productId: string;
      productName: string;
      stockQuantity: number;
      minStock: number;
      reason: "out_of_stock" | "below_minimum" | "cover_short";
      coverDays: number | null;
    }
  | {
      kind: "stock_rotation";
      productId: string;
      productName: string;
      status: "slow" | "fast";
      soldQuantity: number;
      stockQuantity: number;
    }
  | {
      kind: "reorder_suggestion";
      productId: string;
      productName: string;
      quantity: number;
      stockQuantity: number;
      incomingQuantity: number;
      createsPurchaseOrder: false;
    };

export interface CommercialAlertReport {
  asOf: string;
  periodDays: number;
  leadDays: number;
  salesTrend: SalesTrend;
  rotations: StockRotation[];
  alerts: CommercialAlert[];
}

export interface CommercialAlertWindow {
  currentStart: string;
  currentEnd: string;
  previousStart: string;
  previousEnd: string;
}

export function parseUtcDate(iso: string): number {
  const match = DATE_PATTERN.exec(iso);
  if (!match) throw new RangeError("Invalid date");
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = Date.UTC(year, month - 1, day);
  const check = new Date(utc);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    throw new RangeError("Invalid date");
  }
  return utc;
}

export function formatUtcDate(utc: number): string {
  return new Date(utc).toISOString().slice(0, 10);
}

export function addUtcDays(iso: string, days: number): string {
  if (!Number.isSafeInteger(days)) throw new RangeError("Invalid day offset");
  return formatUtcDate(parseUtcDate(iso) + days * 86_400_000);
}

export function commercialAlertWindow(asOf: string, periodDays: number): CommercialAlertWindow {
  assertPeriod(periodDays);
  parseUtcDate(asOf);
  const currentStart = addUtcDays(asOf, -(periodDays - 1));
  const previousEnd = addUtcDays(currentStart, -1);
  return {
    currentStart,
    currentEnd: asOf,
    previousStart: addUtcDays(previousEnd, -(periodDays - 1)),
    previousEnd,
  };
}

function assertPeriod(periodDays: number) {
  if (!Number.isSafeInteger(periodDays) || periodDays < 1 || periodDays > 366) {
    throw new RangeError("Invalid period");
  }
}

function assertQuantity(value: number, label: string) {
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_QUANTITY) throw new RangeError(label);
}

function assertMoney(value: number, label: string) {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(label);
}

function assertOptionalMoney(value: number | null, label: string) {
  if (value !== null) assertMoney(value, label);
}

function inRange(soldOn: string, start: string, end: string) {
  return soldOn >= start && soldOn <= end;
}

function sumRevenue(lines: CommercialSaleInput[]): number {
  let total = 0;
  for (const line of lines) {
    const revenue = line.quantity * line.unitPriceMinor;
    if (!Number.isSafeInteger(revenue)) throw new RangeError("Revenue overflow");
    total += revenue;
    if (!Number.isSafeInteger(total)) throw new RangeError("Revenue overflow");
  }
  return total;
}

function sumQuantity(lines: CommercialSaleInput[]): number {
  let total = 0;
  for (const line of lines) {
    total += line.quantity;
    if (!Number.isSafeInteger(total) || total > MAX_QUANTITY) throw new RangeError("Quantity overflow");
  }
  return total;
}

function validateInput(input: CommercialAlertInput) {
  assertPeriod(input.periodDays);
  parseUtcDate(input.asOf);
  if (!Number.isSafeInteger(input.leadDays) || input.leadDays < 0 || input.leadDays > 366) {
    throw new RangeError("Invalid lead time");
  }
  if (!Number.isSafeInteger(input.trendThresholdPercent) || input.trendThresholdPercent < 0 || input.trendThresholdPercent > 100) {
    throw new RangeError("Invalid trend threshold");
  }
  const seen = new Set<string>();
  for (const product of input.products) {
    if (!product.id || !product.name.trim()) throw new RangeError("Invalid product");
    if (seen.has(product.id)) throw new RangeError("Duplicate product");
    seen.add(product.id);
    assertQuantity(product.stockQuantity, "Invalid stock");
    assertQuantity(product.minStock, "Invalid minimum stock");
    assertMoney(product.priceMinor, "Invalid price");
    assertOptionalMoney(product.costMinor, "Invalid cost");
  }
  for (const line of input.sales) {
    parseUtcDate(line.soldOn);
    assertQuantity(line.quantity, "Invalid sale quantity");
    assertMoney(line.unitPriceMinor, "Invalid sale price");
    assertOptionalMoney(line.unitCostMinor, "Invalid sale cost");
  }
  for (const row of input.incoming) {
    if (!row.productId) throw new RangeError("Invalid incoming product");
    assertQuantity(row.quantity, "Invalid incoming quantity");
  }
}

function trendDirection(currentMinor: number, previousMinor: number, changeMinor: number, thresholdPercent: number): SalesTrend["direction"] {
  if (changeMinor === 0) return "stable";
  if (previousMinor === 0) return "rising";
  const absoluteChange = changeMinor < 0 ? -changeMinor : changeMinor;
  const scaledChange = absoluteChange * 100;
  const scaledPrevious = previousMinor * thresholdPercent;
  if (!Number.isSafeInteger(scaledChange) || !Number.isSafeInteger(scaledPrevious)) {
    throw new RangeError("Trend overflow");
  }
  if (scaledChange <= scaledPrevious) return "stable";
  return changeMinor < 0 ? "falling" : "rising";
}

function coverDays(stockQuantity: number, soldQuantity: number, periodDays: number): number | null {
  if (soldQuantity <= 0) return null;
  const scaled = stockQuantity * periodDays;
  if (!Number.isSafeInteger(scaled)) throw new RangeError("Cover overflow");
  return Math.floor(scaled / soldQuantity);
}

function rotationStatus(stockQuantity: number, soldQuantity: number): StockRotation["status"] {
  if (stockQuantity <= 0) return "not_applicable";
  const slowMark = soldQuantity * 4;
  const fastMark = stockQuantity * 2;
  if (!Number.isSafeInteger(slowMark) || !Number.isSafeInteger(fastMark)) throw new RangeError("Rotation overflow");
  if (slowMark <= stockQuantity) return "slow";
  if (soldQuantity > fastMark) return "fast";
  return "stable";
}

function dailyDemand(soldQuantity: number, periodDays: number): number {
  if (soldQuantity === 0) return 0;
  const daily = Math.floor((soldQuantity + periodDays - 1) / periodDays);
  if (!Number.isSafeInteger(daily)) throw new RangeError("Reorder overflow");
  return daily;
}

export function evaluateCommercialAlerts(input: CommercialAlertInput): CommercialAlertReport {
  validateInput(input);
  const window = commercialAlertWindow(input.asOf, input.periodDays);
  const currentSales = input.sales.filter((line) => inRange(line.soldOn, window.currentStart, window.currentEnd));
  const previousSales = input.sales.filter((line) => inRange(line.soldOn, window.previousStart, window.previousEnd));
  const currentMinor = sumRevenue(currentSales);
  const previousMinor = sumRevenue(previousSales);
  const changeMinor = currentMinor - previousMinor;
  if (!Number.isSafeInteger(changeMinor)) throw new RangeError("Trend overflow");
  const direction = trendDirection(currentMinor, previousMinor, changeMinor, input.trendThresholdPercent);
  const salesTrend: SalesTrend = { direction, currentMinor, previousMinor, changeMinor };
  const alerts: CommercialAlert[] = [];
  if (direction !== "stable") alerts.push({ kind: "sales_trend", direction, currentMinor, previousMinor, changeMinor });

  const rotations: StockRotation[] = [];
  for (const product of input.products) {
    const lines = currentSales.filter((line) => line.productId === product.id);
    const soldQuantity = sumQuantity(lines);
    if (product.costMinor !== null) {
      const marginMinor = product.priceMinor - product.costMinor;
      if (!Number.isSafeInteger(marginMinor)) throw new RangeError("Margin overflow");
      if (marginMinor < 0) {
        alerts.push({
          kind: "negative_margin",
          source: "catalog",
          productId: product.id,
          productName: product.name,
          priceMinor: product.priceMinor,
          costMinor: product.costMinor,
          marginMinor,
        });
      }
    }
    let saleMargin = 0;
    let comparedSale = false;
    for (const line of lines) {
      if (line.unitCostMinor === null) continue;
      const lineMargin = (line.unitPriceMinor - line.unitCostMinor) * line.quantity;
      if (!Number.isSafeInteger(lineMargin)) throw new RangeError("Margin overflow");
      saleMargin += lineMargin;
      if (!Number.isSafeInteger(saleMargin)) throw new RangeError("Margin overflow");
      comparedSale = true;
    }
    if (comparedSale && saleMargin < 0) {
      alerts.push({
        kind: "negative_margin",
        source: "sale",
        productId: product.id,
        productName: product.name,
        priceMinor: null,
        costMinor: null,
        marginMinor: saleMargin,
      });
    }

    const days = coverDays(product.stockQuantity, soldQuantity, input.periodDays);
    let stockout: "out_of_stock" | "below_minimum" | "cover_short" | null = null;
    if (product.stockQuantity <= 0) stockout = "out_of_stock";
    else if (product.stockQuantity <= product.minStock) stockout = "below_minimum";
    else if (soldQuantity > 0) {
      const cover = product.stockQuantity * input.periodDays;
      const need = soldQuantity * input.leadDays;
      if (!Number.isSafeInteger(cover) || !Number.isSafeInteger(need)) throw new RangeError("Cover overflow");
      if (cover < need) stockout = "cover_short";
    }
    if (stockout) {
      alerts.push({
        kind: "stockout_risk",
        productId: product.id,
        productName: product.name,
        stockQuantity: product.stockQuantity,
        minStock: product.minStock,
        reason: stockout,
        coverDays: days,
      });
    }

    const status = rotationStatus(product.stockQuantity, soldQuantity);
    rotations.push({
      productId: product.id,
      productName: product.name,
      status,
      soldQuantity,
      stockQuantity: product.stockQuantity,
    });
    if (status === "slow" || status === "fast") {
      alerts.push({
        kind: "stock_rotation",
        productId: product.id,
        productName: product.name,
        status,
        soldQuantity,
        stockQuantity: product.stockQuantity,
      });
    }

    let incomingQuantity = 0;
    for (const row of input.incoming) {
      if (row.productId !== product.id) continue;
      incomingQuantity += row.quantity;
      if (!Number.isSafeInteger(incomingQuantity) || incomingQuantity > MAX_QUANTITY) {
        throw new RangeError("Incoming overflow");
      }
    }
    const daily = dailyDemand(soldQuantity, input.periodDays);
    const leadCover = daily * input.leadDays;
    if (!Number.isSafeInteger(leadCover)) throw new RangeError("Reorder overflow");
    const quantity = recommendReorder(product.stockQuantity, daily, input.leadDays, product.minStock, incomingQuantity);
    if (quantity > 0) {
      alerts.push({
        kind: "reorder_suggestion",
        productId: product.id,
        productName: product.name,
        quantity,
        stockQuantity: product.stockQuantity,
        incomingQuantity,
        createsPurchaseOrder: false,
      });
    }
  }

  return { asOf: input.asOf, periodDays: input.periodDays, leadDays: input.leadDays, salesTrend, rotations, alerts };
}

export function formatIntegerAmount(value: number): string {
  if (!Number.isSafeInteger(value)) throw new RangeError("Invalid amount");
  const sign = value < 0 ? "-" : "";
  return sign + Math.abs(value).toString().replace(/\B(?=(\d{3})+(?!\d))/g, "\u202f");
}
