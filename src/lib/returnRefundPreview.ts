/** Allocate a historical line total across partial returns without rounding drift.
 * Preview only: final amounts and cumulative quantities require locked database rows.
 */
export function previewReturnRefund(totalMinor: number, sold: number, previous: number, quantity: number): number {
  if (![totalMinor, sold, previous, quantity].every(Number.isSafeInteger) ||
      totalMinor < 0 || sold <= 0 || previous < 0 || quantity <= 0 || previous > sold || quantity > sold - previous)
    throw new RangeError("Invalid refund allocation");
  const allocate = (units: number) => BigInt(totalMinor) * BigInt(units) / BigInt(sold);
  return Number(allocate(previous + quantity) - allocate(previous));
}
