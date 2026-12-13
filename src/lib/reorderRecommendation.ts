/** Preserve the decimal value of each input until the final ceiling.
 * Binary arithmetic would turn 1.1 × 100 into a recommendation of 111.
 */
function decimal(value: number) {
  if (!Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER) {
    throw new RangeError("Invalid reorder inputs");
  }
  const [mantissa, exponent = "0"] = value.toString().split("e");
  const [whole, fraction = ""] = mantissa.split(".");
  return { digits: BigInt(whole + fraction), places: fraction.length - Number(exponent) };
}

/** Deterministic advisory calculation, not an automatic purchase order. */
export function recommendReorder(onHand: number, dailyDemand: number, leadDays: number, safetyStock: number, incoming = 0): number {
  const demand = decimal(dailyDemand);
  const lead = decimal(leadDays);
  const cover = { digits: demand.digits * lead.digits, places: demand.places + lead.places };
  const stock = decimal(onHand);
  const safety = decimal(safetyStock);
  const ordered = decimal(incoming);

  const places = Math.max(0, cover.places, stock.places, safety.places, ordered.places);
  const scaled = (value: ReturnType<typeof decimal>) =>
    value.digits * BigInt(10) ** BigInt(places - value.places);
  const shortage = scaled(cover) + scaled(safety) - scaled(stock) - scaled(ordered);
  if (shortage <= 0) return 0;

  const unit = BigInt(10) ** BigInt(places);
  const quantity = (shortage + unit - BigInt(1)) / unit;
  if (quantity > Number.MAX_SAFE_INTEGER) throw new RangeError("Reorder overflow");
  return Number(quantity);
}
