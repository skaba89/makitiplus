/** Classify overdue days calculated from calendar dates by the caller. */
export function creditAgingBucket(daysOverdue: number): "current" | "1-30" | "31-60" | "61-90" | "90+" {
  if (!Number.isSafeInteger(daysOverdue)) throw new RangeError("Invalid overdue days");
  if (daysOverdue <= 0) return "current";
  if (daysOverdue <= 30) return "1-30";
  if (daysOverdue <= 60) return "31-60";
  if (daysOverdue <= 90) return "61-90";
  return "90+";
}
