import { creditAgingBucket } from "./creditAging";

/** Calendar dates (YYYY-MM-DD), independent of browser timezone and DST. */
function calendarDay(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new RangeError("Invalid calendar date");
  const time = Date.parse(value + "T00:00:00.000Z");
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) {
    throw new RangeError("Invalid calendar date");
  }
  return time / 86400000;
}

export function classifyCreditDueDate(dueDate: string, asOfDate: string) {
  const daysOverdue = calendarDay(asOfDate) - calendarDay(dueDate);
  return { daysOverdue, bucket: creditAgingBucket(daysOverdue) };
}
