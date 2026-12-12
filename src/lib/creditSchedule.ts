import { classifyCreditDueDate } from "./creditDueDate";
import { summarizeCreditAging, type OutstandingCredit } from "./creditAgingSummary";

const MAX_CREDIT_AMOUNT = 2_147_483_647;
const MAX_TERM_DAYS = 3650;

export class CreditCeilingError extends Error {
  readonly code = "credit_ceiling_exceeded";

  constructor() {
    super("credit_ceiling_exceeded");
    this.name = "CreditCeilingError";
  }
}

function assertWholeAmount(amount: number, label: string): void {
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > MAX_CREDIT_AMOUNT) {
    throw new RangeError(`Invalid ${label} amount`);
  }
}

/** Calendar date in the runtime's local zone, as YYYY-MM-DD. */
export function localCalendarDate(now = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

export function formatCalendarDate(isoDate: string): string {
  classifyCreditDueDate(isoDate, isoDate);
  const [year, month, day] = isoDate.split("-");
  return `${day}/${month}/${year}`;
}

export function addCalendarDays(isoDate: string, days: number): string {
  classifyCreditDueDate(isoDate, isoDate);
  if (!Number.isSafeInteger(days) || days < 0 || days > MAX_TERM_DAYS) {
    throw new RangeError("Invalid credit term");
  }
  const time = Date.parse(`${isoDate}T00:00:00.000Z`) + days * 86_400_000;
  return new Date(time).toISOString().slice(0, 10);
}

/**
 * Due date stored for a credit row.
 * A row that already exists keeps the date it has, including none.
 * A term is applied only while the row is being inserted, and only when
 * the caller did not pass a date.
 */
export function dueDateForCreditInsert(input: {
  recordedDueDate: string | null;
  isNewRow: boolean;
  termDays: number | null;
  today: string;
}): string | null {
  if (!input.isNewRow) return input.recordedDueDate;
  if (input.recordedDueDate !== null) {
    classifyCreditDueDate(input.recordedDueDate, input.recordedDueDate);
    return input.recordedDueDate;
  }
  if (input.termDays === null) return null;
  return addCalendarDays(input.today, input.termDays);
}

/** Customer open balance after a positive integer payment that does not exceed it. */
export function applyPartialPayment(openBalance: number, payment: number): number {
  assertWholeAmount(openBalance, "outstanding");
  if (!Number.isSafeInteger(payment) || payment <= 0 || payment > MAX_CREDIT_AMOUNT) {
    throw new RangeError("Invalid payment amount");
  }
  if (payment > openBalance) throw new RangeError("Payment exceeds open balance");
  return openBalance - payment;
}

export interface OpenCreditLine {
  id: string;
  dueDate: string | null;
  openAmount: number;
}

/**
 * Applies a payment to scheduled lines, earliest due date first.
 * A line with no due date stays without one and is paid after dated lines.
 * Money that does not fit on a line is returned as unallocated; the customer
 * balance still falls by the full payment.
 */
export function allocatePaymentToOpenLines(lines: OpenCreditLine[], payment: number): {
  lines: OpenCreditLine[];
  unallocated: number;
} {
  if (!Number.isSafeInteger(payment) || payment <= 0 || payment > MAX_CREDIT_AMOUNT) {
    throw new RangeError("Invalid payment amount");
  }
  const sorted = [...lines].sort((a, b) => {
    if (a.dueDate === b.dueDate) return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    if (a.dueDate === null) return 1;
    if (b.dueDate === null) return -1;
    return a.dueDate < b.dueDate ? -1 : 1;
  });
  let remaining = payment;
  const next = sorted.map((line) => {
    assertWholeAmount(line.openAmount, "outstanding");
    const take = Math.min(line.openAmount, remaining);
    remaining -= take;
    return { ...line, openAmount: line.openAmount - take };
  });
  return { lines: next, unallocated: remaining };
}

/**
 * Balance after a new integer credit. A null ceiling does not limit the customer.
 * The next open balance is returned when the credit is allowed.
 */
export function assertCreditWithinCeiling(
  openBalance: number,
  additional: number,
  ceiling: number | null,
): number {
  assertWholeAmount(openBalance, "outstanding");
  if (!Number.isSafeInteger(additional) || additional <= 0 || additional > MAX_CREDIT_AMOUNT) {
    throw new RangeError("Invalid credit amount");
  }
  const next = openBalance + additional;
  if (!Number.isSafeInteger(next)) throw new RangeError("Outstanding total overflow");
  if (ceiling === null) return next;
  assertWholeAmount(ceiling, "ceiling");
  if (next > ceiling) throw new CreditCeilingError();
  return next;
}

export interface ReceivableCustomer {
  id: string;
  totalCredit: number;
}

export interface ReceivableLine {
  customerId: string;
  dueDate: string | null;
  openAmount: number;
}

/**
 * Open receivables. Scheduled lines keep the due date that was stored.
 * The part of a customer balance that has no scheduled line is reported
 * with a null due date, which the aging summary keeps in `unknown`.
 */
export function receivableLines(input: {
  customers: ReceivableCustomer[];
  openLines: ReceivableLine[];
}): OutstandingCredit[] {
  const byCustomer = new Map<string, OutstandingCredit[]>();
  for (const line of input.openLines) {
    assertWholeAmount(line.openAmount, "outstanding");
    if (line.dueDate !== null) classifyCreditDueDate(line.dueDate, line.dueDate);
    const list = byCustomer.get(line.customerId) ?? [];
    list.push({ dueDate: line.dueDate, outstandingMinor: line.openAmount });
    byCustomer.set(line.customerId, list);
  }

  const rows: OutstandingCredit[] = [];
  const seen = new Set<string>();
  for (const customer of input.customers) {
    seen.add(customer.id);
    assertWholeAmount(customer.totalCredit, "outstanding");
    const lines = byCustomer.get(customer.id) ?? [];
    const tracked = lines.reduce((sum, line) => sum + line.outstandingMinor, 0);
    const remainder = customer.totalCredit - tracked;
    if (!Number.isSafeInteger(remainder) || remainder < 0) {
      throw new RangeError("Open schedule exceeds customer balance");
    }
    rows.push(...lines);
    if (remainder > 0) rows.push({ dueDate: null, outstandingMinor: remainder });
  }
  for (const [customerId, lines] of byCustomer) {
    if (!seen.has(customerId)) rows.push(...lines);
  }
  return rows;
}

export function summarizeReceivables(
  input: { customers: ReceivableCustomer[]; openLines: ReceivableLine[] },
  asOfDate: string,
) {
  return summarizeCreditAging(receivableLines(input), asOfDate);
}
