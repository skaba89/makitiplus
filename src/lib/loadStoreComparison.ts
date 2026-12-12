import { format, endOfDay, endOfMonth, endOfWeek, startOfDay, startOfMonth, startOfWeek } from "date-fns";
import { fetchAllRows } from "@/lib/batchedFetch";
import {
  compareAuthorizedStores,
  type AuthorizedStore,
  type ComparisonLine,
  type StoreComparisonResult,
} from "@/lib/storeComparison";

export type ComparisonPeriod = "today" | "week" | "month";

export interface ComparisonFetcherOptions {
  filters: Array<{ column: string; operator: "eq" | "gte" | "lte"; value: string }>;
  orderBy?: { column: string; ascending?: boolean };
}

export type ComparisonFetcher = (
  table: string,
  select: string,
  options: ComparisonFetcherOptions,
) => Promise<unknown[]>;

const defaultFetcher: ComparisonFetcher = (table, select, options) =>
  fetchAllRows(table, select, options);

export function comparisonPeriodRange(period: ComparisonPeriod, now: Date): { periodStart: Date; periodEnd: Date } {
  if (period === "today") return { periodStart: startOfDay(now), periodEnd: endOfDay(now) };
  if (period === "week") {
    return {
      periodStart: startOfWeek(now, { weekStartsOn: 1 }),
      periodEnd: endOfWeek(now, { weekStartsOn: 1 }),
    };
  }
  return { periodStart: startOfMonth(now), periodEnd: endOfMonth(now) };
}

interface StoreRow {
  id?: unknown;
  name?: unknown;
  currency?: unknown;
  is_active?: unknown;
  is_headquarters?: unknown;
  organization_id?: unknown;
}

interface AmountRow {
  store_id?: unknown;
  total_amount?: unknown;
  amount?: unknown;
  organization_id?: unknown;
}

function inOrganization(organizationId: unknown, expected: string): boolean {
  return organizationId === expected;
}

function toStore(row: StoreRow): AuthorizedStore | null {
  if (typeof row.id !== "string" || row.id === "") return null;
  const currency = typeof row.currency === "string" && row.currency.trim() !== "" ? row.currency.trim() : null;
  return {
    id: row.id,
    name: typeof row.name === "string" ? row.name : "",
    currency,
    isActive: typeof row.is_active === "boolean" ? row.is_active : null,
    isHeadquarters: row.is_headquarters === true,
  };
}

/**
 * Reads stores, sales and expenses through the caller's existing row fetch
 * (RLS plus an organization_id filter). Rows whose organization_id is not
 * the requested organization are dropped before comparison.
 */
export async function loadStoreComparison(
  input: { organizationId: string; periodStart: Date; periodEnd: Date },
  fetchRows: ComparisonFetcher = defaultFetcher,
): Promise<StoreComparisonResult> {
  const { organizationId, periodStart, periodEnd } = input;
  if (!organizationId) throw new Error("organization required");
  if (Number.isNaN(periodStart.getTime()) || Number.isNaN(periodEnd.getTime())) {
    throw new Error("invalid period");
  }

  const orgFilter = { column: "organization_id", operator: "eq" as const, value: organizationId };
  const salesStart = periodStart.toISOString();
  const salesEnd = periodEnd.toISOString();
  const expenseStart = format(periodStart, "yyyy-MM-dd");
  const expenseEnd = format(periodEnd, "yyyy-MM-dd");

  const [storeRows, saleRows, expenseRows] = await Promise.all([
    fetchRows("stores", "id,name,currency,is_active,is_headquarters,organization_id", {
      filters: [orgFilter],
      orderBy: { column: "name", ascending: true },
    }),
    fetchRows("sales", "store_id,total_amount,organization_id", {
      filters: [
        orgFilter,
        { column: "created_at", operator: "gte", value: salesStart },
        { column: "created_at", operator: "lte", value: salesEnd },
      ],
    }),
    fetchRows("expenses", "store_id,amount,organization_id", {
      filters: [
        orgFilter,
        { column: "expense_date", operator: "gte", value: expenseStart },
        { column: "expense_date", operator: "lte", value: expenseEnd },
      ],
    }),
  ]);

  const stores = (storeRows as StoreRow[])
    .filter((row) => inOrganization(row.organization_id, organizationId))
    .map(toStore)
    .filter((store): store is AuthorizedStore => store !== null);

  const sales: ComparisonLine[] = (saleRows as AmountRow[])
    .filter((row) => inOrganization(row.organization_id, organizationId))
    .map((row) => ({ storeId: row.store_id, amount: row.total_amount }));

  const expenses: ComparisonLine[] = (expenseRows as AmountRow[])
    .filter((row) => inOrganization(row.organization_id, organizationId))
    .map((row) => ({ storeId: row.store_id, amount: row.amount }));

  return compareAuthorizedStores(stores, sales, expenses);
}
