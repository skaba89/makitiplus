import type { RefundReceipt, RefundSettlement } from "@/lib/saleReturn";

const settlementLabels: Record<RefundSettlement, string> = {
  cash: "Espèces",
  customer_credit: "Crédit client",
  tender: "Même moyen que la vente",
};

export function formatRefundReceipt(receipt: RefundReceipt): string {
  const lines = receipt.lines.map((line) => {
    const stock = line.restock ? "stock réintégré" : "stock non réintégré";
    return `${line.productName}  x${line.quantity}  ${line.refundMinor}  (${stock})`;
  });
  return [
    "RECU DE REMBOURSEMENT",
    `N° ${receipt.returnNumber}`,
    `Vente d'origine : ${receipt.saleNumber}`,
    `Règlement : ${settlementLabels[receipt.settlement]}`,
    "---",
    ...lines,
    "---",
    `Total remboursé : ${receipt.totalMinor}`,
  ].join("\n");
}
