import { classifyCreditDueDate } from "./creditDueDate";
export interface OutstandingCredit { dueDate: string | null; outstandingMinor: number }
/** Amounts must be nonnegative integer minor units in a single currency. */
export function summarizeCreditAging(rows: OutstandingCredit[], asOfDate: string) {
  classifyCreditDueDate(asOfDate, asOfDate);
  const buckets = { current: 0, "1-30": 0, "31-60": 0, "61-90": 0, "90+": 0, unknown: 0 };
  let total = 0;
  for (const row of rows) {
    if (!Number.isSafeInteger(row.outstandingMinor) || row.outstandingMinor < 0)
      throw new RangeError("Invalid outstanding amount");
    const bucket = row.dueDate === null ? "unknown" : classifyCreditDueDate(row.dueDate, asOfDate).bucket;
    total += row.outstandingMinor;
    if (!Number.isSafeInteger(total)) throw new RangeError("Outstanding total overflow");
    buckets[bucket] += row.outstandingMinor;
  }
  return { buckets, total };
}
