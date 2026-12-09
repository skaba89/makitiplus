export interface OriginalSaleLine { id: string; sold: number; alreadyReturned: number }
export interface RequestedReturn { saleLineId: string; quantity: number }

/** Preview validation only. Authoritative checks must use locked database rows. */
export function validateReturnQuantities(lines: OriginalSaleLine[], requested: RequestedReturn[]) {
  const available = new Map<string, number>();
  for (const line of lines) {
    if (!line.id || available.has(line.id) || !Number.isSafeInteger(line.sold) || line.sold <= 0 ||
        !Number.isSafeInteger(line.alreadyReturned) || line.alreadyReturned < 0 || line.alreadyReturned > line.sold)
      throw new RangeError("Invalid original sale line");
    available.set(line.id, line.sold - line.alreadyReturned);
  }
  if (!requested.length) throw new RangeError("Return requires at least one line");
  const seen = new Set<string>();
  return requested.map(row => {
    const remaining = available.get(row.saleLineId);
    if (remaining === undefined || seen.has(row.saleLineId) ||
        !Number.isSafeInteger(row.quantity) || row.quantity <= 0 || row.quantity > remaining)
      throw new RangeError("Invalid return quantity or sale line");
    seen.add(row.saleLineId);
    return { ...row, remainingAfterReturn: remaining - row.quantity };
  });
}
