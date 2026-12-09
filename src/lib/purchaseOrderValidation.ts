interface PurchaseLine {
  product_name: string;
  quantity_ordered: number;
  unit_cost: number;
  tax_rate: number;
}
export function validatePurchaseLines<T extends PurchaseLine>(lines: T[]) {
  if (!lines.length) throw new RangeError("Au moins une ligne est requise");
  let subtotal = 0, taxAmount = 0;
  const items = lines.map((line, index) => {
    const { quantity_ordered: q, unit_cost: cost, tax_rate: tax } = line;
    if (!line.product_name.trim() || !Number.isSafeInteger(q) || q < 1 ||
        q > 2147483647 || !Number.isFinite(cost) || cost < 0 ||
        !Number.isFinite(tax) || tax < 0 || tax > 100) {
      throw new RangeError("Ligne de commande invalide : " + (index + 1));
    }
    const line_total = q * cost;
    subtotal += line_total;
    taxAmount += line_total * tax / 100;
    return { ...line, product_name: line.product_name.trim(), line_total };
  });
  const total = subtotal + taxAmount;
  if (!Number.isFinite(total) || total > Number.MAX_SAFE_INTEGER)
    throw new RangeError("Montant de commande trop élevé");
  return { items, subtotal, taxAmount, total };
}
