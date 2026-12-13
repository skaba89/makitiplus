interface PurchaseLine {
  product_name: string;
  quantity_ordered: number;
  unit_cost: number;
  tax_rate: number;
}

interface AtomicPurchaseLine extends PurchaseLine {
  product_id: string | null;
}

export function validatePurchaseLines<T extends PurchaseLine>(lines: T[]) {
  if (!lines.length) throw new RangeError("Au moins une ligne est requise");
  let subtotal = 0, taxAmount = 0;
  const items = lines.map((line, index) => {
    const { quantity_ordered: q, unit_cost: cost, tax_rate: tax } = line;
    if (!line.product_name.trim() || !Number.isSafeInteger(q) || q < 1 ||
        q > 2147483647 || !Number.isSafeInteger(cost) || cost < 0 ||
        !Number.isSafeInteger(tax) || tax < 0 || tax > 100) {
      throw new RangeError("Ligne de commande invalide : " + (index + 1));
    }
    const line_total = q * cost;
    const lineTax = line_total * tax / 100;
    if (!Number.isSafeInteger(line_total) || !Number.isSafeInteger(lineTax)) {
      throw new RangeError("Montant de commande non entier : " + (index + 1));
    }
    subtotal += line_total;
    taxAmount += lineTax;
    return { ...line, product_name: line.product_name.trim(), line_total };
  });
  const total = subtotal + taxAmount;
  if (!Number.isSafeInteger(total))
    throw new RangeError("Montant de commande trop élevé");
  return { items, subtotal, taxAmount, total };
}

export function buildAtomicPurchaseOrderArgs(input: {
  storeId: string | null | undefined;
  supplierId: string;
  idempotencyKey: string;
  notes: string;
  expectedDelivery: string;
  lines: AtomicPurchaseLine[];
}) {
  if (!input.storeId) throw new RangeError("Magasin requis");
  if (!input.supplierId) throw new RangeError("Fournisseur requis");
  const key = input.idempotencyKey.trim();
  if (key.length < 8 || key.length > 128 || key !== input.idempotencyKey) {
    throw new RangeError("Clé d'idempotence invalide");
  }
  const validated = validatePurchaseLines(input.lines);
  if (validated.items.some((item) => !item.product_id)) {
    throw new RangeError("Chaque ligne doit référencer un produit");
  }
  return {
    p_store_id: input.storeId,
    p_supplier_id: input.supplierId,
    p_idempotency_key: key,
    p_notes: input.notes.trim() || undefined,
    p_expected_delivery: input.expectedDelivery || undefined,
    p_items: validated.items.map((item) => ({
      product_id: item.product_id,
      quantity: item.quantity_ordered,
      unit_cost: item.unit_cost,
      tax_rate: item.tax_rate,
    })),
  };
}
