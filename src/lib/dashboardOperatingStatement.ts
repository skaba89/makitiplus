/**
 * Dashboard operating statement for one organization and one currency.
 *
 * Amounts are whole currency units already stored on the sale, the expense,
 * and the customer balance. The recorded sale total is used as revenue.
 * Tax stored on the sale is not read and is not recomputed.
 *
 *   revenue = Σ sale.total_amount
 *   cost of goods sold = Σ sale line quantity × sale line cost_price
 *       withheld when any sold line, or any sale with no lines, has no cost
 *   gross margin = revenue − cost of goods sold
 *   operating expenses = Σ expense.amount
 *   operating result = gross margin − operating expenses
 *   cash in = Σ (amount_paid − change_amount) + Σ customer credit payments
 *   cash out = Σ expense.amount paid by a recorded non-credit method
 *       withheld when any expense has no recorded payment method
 *   customer receivables = Σ customers.total_credit where total_credit > 0
 *
 * This is not net profit. Net profit would need taxes, interest, and other
 * results this ledger does not record.
 */

const CASH_OUT_METHODS = new Set([
  "cash",
  "wave",
  "orange_money",
  "mtn_money",
  "moov_money",
  "mpesa",
  "card",
]);

export interface SaleLineInput {
  quantity: number;
  costPrice: number | null;
}

export interface SaleInput {
  totalAmount: number;
  amountPaid: number;
  changeAmount: number;
  lines: SaleLineInput[];
}

export interface ExpenseInput {
  amount: number;
  /** Null when the expense was stored without a payment method. */
  paymentMethod: string | null;
}

export interface OperatingTotals {
  revenue: number;
  knownCostOfGoodsSold: number;
  linesMissingCost: number;
  operatingExpenses: number;
  cashOutAmount: number;
  expensesMissingPaymentMethod: number;
  cashCollectedOnSales: number;
  creditPaymentsReceived: number;
  customerReceivables: number;
}

export interface OperatingStatement {
  currency: string;
  revenue: number;
  costOfGoodsSold: number | null;
  grossMargin: number | null;
  operatingExpenses: number;
  operatingResult: number | null;
  cashIn: number;
  cashOut: number | null;
  customerReceivables: number;
  linesMissingCost: number;
  expensesMissingPaymentMethod: number;
}

export function readIntegerAmount(value: unknown, label: string): number {
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) {
      throw new RangeError(`${label} must be an integer amount`);
    }
    return value;
  }
  if (typeof value === "string" && /^-?\d+(?:\.0+)?$/.test(value.trim())) {
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed)) {
      throw new RangeError(`${label} exceeds a safe integer`);
    }
    return parsed;
  }
  throw new RangeError(`${label} must be an integer amount`);
}

function assertCurrency(currency: string): string {
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new RangeError("Currency must be a three-letter ISO code");
  }
  return currency;
}

function assertNonNegativeInteger(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative integer`);
  }
  return value;
}

function addInteger(left: number, right: number, label: string): number {
  const sum = left + right;
  if (!Number.isSafeInteger(sum)) throw new RangeError(`${label} total overflow`);
  return sum;
}

function subtractInteger(left: number, right: number, label: string): number {
  const difference = left - right;
  if (!Number.isSafeInteger(difference)) throw new RangeError(`${label} overflow`);
  return difference;
}

function lineCost(quantity: number, costPrice: number): number {
  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new RangeError("Sold quantity must be a positive finite number");
  }
  assertNonNegativeInteger(costPrice, "Cost");
  const cost = quantity * costPrice;
  if (!Number.isSafeInteger(cost)) {
    throw new RangeError("Line cost must be an integer amount");
  }
  return cost;
}

export function totalsFromActivity(input: {
  sales: SaleInput[];
  expenses: ExpenseInput[];
  creditPayments: number[];
  receivableBalances: number[];
}): OperatingTotals {
  let revenue = 0;
  let knownCostOfGoodsSold = 0;
  let linesMissingCost = 0;
  let cashCollectedOnSales = 0;

  for (const sale of input.sales) {
    const totalAmount = assertNonNegativeInteger(sale.totalAmount, "Revenue");
    const amountPaid = assertNonNegativeInteger(sale.amountPaid, "Amount paid");
    const changeAmount = assertNonNegativeInteger(sale.changeAmount, "Change");
    if (changeAmount > amountPaid) {
      throw new RangeError("Change exceeds the amount paid");
    }
    revenue = addInteger(revenue, totalAmount, "Revenue");
    cashCollectedOnSales = addInteger(
      cashCollectedOnSales,
      amountPaid - changeAmount,
      "Cash collected",
    );
    if (sale.lines.length === 0) {
      linesMissingCost = addInteger(linesMissingCost, 1, "Lines missing cost");
      continue;
    }
    for (const line of sale.lines) {
      if (line.costPrice === null) {
        linesMissingCost = addInteger(linesMissingCost, 1, "Lines missing cost");
        continue;
      }
      knownCostOfGoodsSold = addInteger(
        knownCostOfGoodsSold,
        lineCost(line.quantity, line.costPrice),
        "Cost of goods sold",
      );
    }
  }

  let operatingExpenses = 0;
  let cashOutAmount = 0;
  let expensesMissingPaymentMethod = 0;
  for (const expense of input.expenses) {
    const amount = assertNonNegativeInteger(expense.amount, "Operating expense");
    operatingExpenses = addInteger(operatingExpenses, amount, "Operating expenses");
    if (expense.paymentMethod === "credit") continue;
    if (expense.paymentMethod !== null && CASH_OUT_METHODS.has(expense.paymentMethod)) {
      cashOutAmount = addInteger(cashOutAmount, amount, "Cash out");
      continue;
    }
    expensesMissingPaymentMethod = addInteger(
      expensesMissingPaymentMethod,
      1,
      "Expenses missing a payment method",
    );
  }
  if (cashOutAmount > operatingExpenses) {
    throw new RangeError("Cash out exceeds operating expenses");
  }

  let creditPaymentsReceived = 0;
  for (const amount of input.creditPayments) {
    creditPaymentsReceived = addInteger(
      creditPaymentsReceived,
      assertNonNegativeInteger(amount, "Credit payment"),
      "Credit payments",
    );
  }

  let customerReceivables = 0;
  for (const balance of input.receivableBalances) {
    customerReceivables = addInteger(
      customerReceivables,
      assertNonNegativeInteger(balance, "Customer receivable"),
      "Customer receivables",
    );
  }

  return {
    revenue,
    knownCostOfGoodsSold,
    linesMissingCost,
    operatingExpenses,
    cashOutAmount,
    expensesMissingPaymentMethod,
    cashCollectedOnSales,
    creditPaymentsReceived,
    customerReceivables,
  };
}

export function buildOperatingStatement(input: {
  currency: string;
  sales: SaleInput[];
  expenses: ExpenseInput[];
  creditPayments: number[];
  receivableBalances: number[];
}): OperatingStatement {
  return buildOperatingStatementFromTotals({
    currency: input.currency,
    ...totalsFromActivity(input),
  });
}

export function buildOperatingStatementFromTotals(
  totals: OperatingTotals & { currency: string },
): OperatingStatement {
  const currency = assertCurrency(totals.currency);
  const revenue = assertNonNegativeInteger(totals.revenue, "Revenue");
  const knownCostOfGoodsSold = assertNonNegativeInteger(
    totals.knownCostOfGoodsSold,
    "Cost of goods sold",
  );
  const linesMissingCost = assertNonNegativeInteger(totals.linesMissingCost, "Lines missing cost");
  const operatingExpenses = assertNonNegativeInteger(totals.operatingExpenses, "Operating expenses");
  const cashOutAmount = assertNonNegativeInteger(totals.cashOutAmount, "Cash out");
  const expensesMissingPaymentMethod = assertNonNegativeInteger(
    totals.expensesMissingPaymentMethod,
    "Expenses missing a payment method",
  );
  const cashCollectedOnSales = assertNonNegativeInteger(
    totals.cashCollectedOnSales,
    "Cash collected",
  );
  const creditPaymentsReceived = assertNonNegativeInteger(
    totals.creditPaymentsReceived,
    "Credit payments",
  );
  const customerReceivables = assertNonNegativeInteger(
    totals.customerReceivables,
    "Customer receivables",
  );
  if (cashOutAmount > operatingExpenses) {
    throw new RangeError("Cash out exceeds operating expenses");
  }

  const costComplete = linesMissingCost === 0;
  const costOfGoodsSold = costComplete ? knownCostOfGoodsSold : null;
  const grossMargin = costOfGoodsSold === null
    ? null
    : subtractInteger(revenue, costOfGoodsSold, "Gross margin");
  const operatingResult = grossMargin === null
    ? null
    : subtractInteger(grossMargin, operatingExpenses, "Operating result");

  return {
    currency,
    revenue,
    costOfGoodsSold,
    grossMargin,
    operatingExpenses,
    operatingResult,
    cashIn: addInteger(cashCollectedOnSales, creditPaymentsReceived, "Cash in"),
    cashOut: expensesMissingPaymentMethod === 0 ? cashOutAmount : null,
    customerReceivables,
    linesMissingCost,
    expensesMissingPaymentMethod,
  };
}

export function mapSaleRow(row: {
  total_amount: unknown;
  amount_paid: unknown;
  change_amount: unknown;
  sale_items: unknown;
}): SaleInput {
  const nested = row.sale_items;
  const rawLines = nested == null ? [] : Array.isArray(nested) ? nested : [nested];
  const lines: SaleLineInput[] = rawLines.map((line) => {
    if (line === null || typeof line !== "object") {
      throw new RangeError("Sale line is not an object");
    }
    const record = line as { quantity?: unknown; cost_price?: unknown };
    const quantity = typeof record.quantity === "number"
      ? record.quantity
      : typeof record.quantity === "string" && record.quantity.trim() !== ""
        ? Number(record.quantity)
        : Number.NaN;
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw new RangeError("Sold quantity must be a positive finite number");
    }
    return {
      quantity,
      costPrice: record.cost_price == null ? null : readIntegerAmount(record.cost_price, "Cost"),
    };
  });
  return {
    totalAmount: readIntegerAmount(row.total_amount, "Revenue"),
    amountPaid: readIntegerAmount(row.amount_paid, "Amount paid"),
    changeAmount: row.change_amount == null ? 0 : readIntegerAmount(row.change_amount, "Change"),
    lines,
  };
}

export function mapExpenseRow(row: { amount: unknown; payment_method: unknown }): ExpenseInput {
  const paymentMethod = row.payment_method;
  if (paymentMethod !== null && typeof paymentMethod !== "string") {
    throw new RangeError("Expense payment method is invalid");
  }
  return {
    amount: readIntegerAmount(row.amount, "Operating expense"),
    paymentMethod,
  };
}
