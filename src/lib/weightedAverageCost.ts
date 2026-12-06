/** Preview only. The authoritative calculation must run atomically in PostgreSQL. */
export function previewWeightedAverageCost(stock: number, currentCost: number, received: number, receivedCost: number): number {
  if (![stock, currentCost, received, receivedCost].every(Number.isFinite) || stock < 0 || currentCost < 0 || received <= 0 || receivedCost < 0) {
    throw new RangeError("Invalid weighted cost inputs");
  }
  const total = stock + received;
  const value = (stock * currentCost + received * receivedCost) / total;
  if (!Number.isFinite(total) || !Number.isFinite(value)) throw new RangeError("Weighted cost overflow");
  return value;
}
