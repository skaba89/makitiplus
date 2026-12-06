/** Deterministic advisory calculation, not an automatic purchase order. */
export function recommendReorder(onHand: number, dailyDemand: number, leadDays: number, safetyStock: number, incoming = 0): number {
  if (![onHand, dailyDemand, leadDays, safetyStock, incoming].every(n => Number.isFinite(n) && n >= 0)) throw new RangeError("Invalid reorder inputs");
  const target = dailyDemand * leadDays + safetyStock;
  const quantity = Math.ceil(Math.max(0, target - onHand - incoming));
  if (!Number.isSafeInteger(quantity)) throw new RangeError("Reorder overflow");
  return quantity;
}
