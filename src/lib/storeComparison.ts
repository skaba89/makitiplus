/**
 * Display-only comparison of boutiques the caller already listed.
 * Amounts are sums of the lines passed in. A store id that is not in that
 * list is omitted: it does not become a row, an unassigned bucket, or part
 * of a total.
 */

export interface AuthorizedStore {
  id: string;
  name: string;
  currency: string | null;
  isActive: boolean | null;
  isHeadquarters: boolean;
}

export interface ComparisonLine {
  storeId: unknown;
  amount: unknown;
}

export interface StoreComparisonRow {
  storeId: string;
  name: string;
  currency: string | null;
  isActive: boolean | null;
  isHeadquarters: boolean;
  saleCount: number;
  salesTotal: number;
  expenseCount: number;
  expenseTotal: number;
  net: number;
}

export interface UnassignedActivity {
  saleCount: number;
  salesTotal: number;
  expenseCount: number;
  expenseTotal: number;
}

export interface BoutiqueTotals {
  saleCount: number;
  expenseCount: number;
  money: {
    currency: string;
    salesTotal: number;
    expenseTotal: number;
    net: number;
  } | null;
  moneyOmitted: null | "mixed_currency" | "missing_currency";
}

export interface StoreComparisonResult {
  rows: StoreComparisonRow[];
  unassigned: UnassignedActivity;
  unreadableAmountCount: number;
  omittedLineCount: number;
  boutiqueTotals: BoutiqueTotals;
}

interface Accumulator {
  saleCount: number;
  salesTotal: number;
  expenseCount: number;
  expenseTotal: number;
}

function emptyAccumulator(): Accumulator {
  return { saleCount: 0, salesTotal: 0, expenseCount: 0, expenseTotal: 0 };
}

/** Finite number, or a plain decimal string. Locale-formatted text is unreadable. */
export function readComparisonAmount(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value)) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function storeKey(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && value !== "") return value;
  return undefined;
}

function addLine(
  target: Accumulator,
  kind: "sale" | "expense",
  amount: number,
) {
  if (kind === "sale") {
    target.saleCount += 1;
    target.salesTotal += amount;
    return;
  }
  target.expenseCount += 1;
  target.expenseTotal += amount;
}

function boutiqueMoney(rows: StoreComparisonRow[]): Pick<BoutiqueTotals, "money" | "moneyOmitted"> {
  if (rows.length === 0) return { money: null, moneyOmitted: null };
  const withMoney = rows.filter((row) => row.salesTotal !== 0 || row.expenseTotal !== 0);
  const scope = withMoney.length > 0 ? withMoney : rows;
  if (scope.some((row) => !row.currency)) return { money: null, moneyOmitted: "missing_currency" };
  const currencies = new Set(scope.map((row) => row.currency));
  if (currencies.size !== 1) return { money: null, moneyOmitted: "mixed_currency" };
  const currency = scope[0].currency as string;
  const included = rows.filter((row) => row.currency === currency);
  const salesTotal = included.reduce((sum, row) => sum + row.salesTotal, 0);
  const expenseTotal = included.reduce((sum, row) => sum + row.expenseTotal, 0);
  return {
    money: { currency, salesTotal, expenseTotal, net: salesTotal - expenseTotal },
    moneyOmitted: null,
  };
}

export function compareAuthorizedStores(
  stores: AuthorizedStore[],
  sales: ComparisonLine[],
  expenses: ComparisonLine[],
): StoreComparisonResult {
  const byId = new Map<string, AuthorizedStore>();
  for (const store of stores) {
    if (!store.id || byId.has(store.id)) continue;
    byId.set(store.id, store);
  }

  const buckets = new Map<string, Accumulator>();
  for (const id of byId.keys()) buckets.set(id, emptyAccumulator());
  const unassigned = emptyAccumulator();
  let unreadableAmountCount = 0;
  let omittedLineCount = 0;

  const consume = (lines: ComparisonLine[], kind: "sale" | "expense") => {
    for (const line of lines) {
      const key = storeKey(line.storeId);
      if (key === undefined || (key !== null && !byId.has(key))) {
        omittedLineCount += 1;
        continue;
      }
      const amount = readComparisonAmount(line.amount);
      if (amount === null) {
        unreadableAmountCount += 1;
        continue;
      }
      addLine(key === null ? unassigned : buckets.get(key)!, kind, amount);
    }
  };

  consume(sales, "sale");
  consume(expenses, "expense");

  const rows: StoreComparisonRow[] = [...byId.values()].map((store) => {
    const bucket = buckets.get(store.id) ?? emptyAccumulator();
    const name = store.name.trim() ? store.name.trim() : store.id;
    return {
      storeId: store.id,
      name,
      currency: store.currency,
      isActive: store.isActive,
      isHeadquarters: store.isHeadquarters,
      saleCount: bucket.saleCount,
      salesTotal: bucket.salesTotal,
      expenseCount: bucket.expenseCount,
      expenseTotal: bucket.expenseTotal,
      net: bucket.salesTotal - bucket.expenseTotal,
    };
  });

  rows.sort((a, b) => {
    if (b.salesTotal !== a.salesTotal) return b.salesTotal - a.salesTotal;
    return a.name.localeCompare(b.name, "fr");
  });

  const money = boutiqueMoney(rows);
  return {
    rows,
    unassigned: {
      saleCount: unassigned.saleCount,
      salesTotal: unassigned.salesTotal,
      expenseCount: unassigned.expenseCount,
      expenseTotal: unassigned.expenseTotal,
    },
    unreadableAmountCount,
    omittedLineCount,
    boutiqueTotals: {
      saleCount: rows.reduce((sum, row) => sum + row.saleCount, 0),
      expenseCount: rows.reduce((sum, row) => sum + row.expenseCount, 0),
      ...money,
    },
  };
}

export function formatStoreAmount(amount: number, currency: string | null, language: string): string {
  const locale = language.toLowerCase().startsWith("en") ? "en-GB" : "fr-FR";
  const plain = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(amount);
  if (!currency) return plain;
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency }).format(amount);
  } catch {
    return `${plain} ${currency}`;
  }
}
