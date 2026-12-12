import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ReturnDesk, type FoundSale } from "@/components/returns/ReturnDesk";
import type { RefundReceipt } from "@/lib/saleReturn";

const sale: FoundSale = {
  saleId: "sale-1",
  saleNumber: "VNT-100",
  paymentMethod: "cash",
  totalMinor: 100,
  lines: [{ saleItemId: "line-a", productId: "prod-1", productName: "Riz", sold: 3, totalMinor: 100, returned: 0, remaining: 3 }],
};

const receipt: RefundReceipt = {
  kind: "refund",
  returnId: "r1",
  returnNumber: "RMB-000001",
  saleId: "sale-1",
  saleNumber: "VNT-100",
  organizationId: "org-a",
  settlement: "cash",
  paymentMethod: "cash",
  totalMinor: 33,
  createdAt: "2026-12-11T22:00:00.000Z",
  lines: [{ saleItemId: "line-a", productName: "Riz", quantity: 1, refundMinor: 33, restock: true }],
};

function renderDesk(onFind: (saleNumber: string) => Promise<FoundSale | null>, onSubmit = vi.fn().mockResolvedValue(receipt)) {
  render(<ReturnDesk onFind={onFind} onSubmit={onSubmit} formatAmount={(amount) => `${amount} GNF`} />);
  return onSubmit;
}

async function search(number = "VNT-100") {
  fireEvent.change(screen.getByLabelText("Numéro de vente"), { target: { value: number } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Rechercher" }));
  });
}

describe("return desk", () => {
  it("previews a partial return from the sale history", async () => {
    const onSubmit = renderDesk(async () => sale);
    await search();
    fireEvent.change(await screen.findByLabelText("Quantité à retourner Riz"), { target: { value: "1" } });
    expect(await screen.findByText("Remboursement Riz : 33 GNF")).toBeTruthy();
    expect(screen.getByText("Total 33 GNF")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Enregistrer le retour" }));
    });
    expect(onSubmit).toHaveBeenCalledWith(sale, [{ saleItemId: "line-a", quantity: 1, restock: true }], expect.any(String));
    expect(await screen.findByText(/RECU DE REMBOURSEMENT/)).toBeTruthy();
  });

  it("rejects an over-return above the maximum returnable quantity", async () => {
    const onSubmit = renderDesk(async () => sale);
    await search();
    fireEvent.change(await screen.findByLabelText("Quantité à retourner Riz"), { target: { value: "4" } });
    expect(await screen.findByText("Quantité retournée supérieure au maximum retournable")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Enregistrer le retour" })).toBeDisabled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("a second organization cannot see the sale", async () => {
    renderDesk(async () => null);
    await search("VNT-FOREIGN");
    expect(await screen.findByText("Vente introuvable")).toBeTruthy();
    expect(screen.queryByText("Riz")).toBeNull();
    expect(screen.queryByRole("button", { name: "Enregistrer le retour" })).toBeNull();
  });
});
