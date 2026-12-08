import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { WholesaleEstimateDialog } from "@/components/products/WholesaleEstimateDialog";
vi.mock("@/hooks/useCurrency", () => ({ useCurrency: () => ({ formatPrice: (n: number) => n + " GNF" }) }));
describe("WholesaleEstimateDialog", () => {
  const product = { name: "Boissons", stock_quantity: 500, price: 8000, unit: "unité" };
  function fill(size: string, count: string, price: string) {
    for (const [label, value] of [
      ["Unités par conditionnement", size],
      ["Nombre de conditionnements", count],
      ["Prix par conditionnement (devise du produit)", price],
    ]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
  it("calculates quantities, unit price and total in GNF", () => {
    render(<WholesaleEstimateDialog product={product} onClose={vi.fn()} />);
    fill("24", "10", "180000");
    expect(screen.getByText("240", { exact: true })).toBeTruthy();
    expect(screen.getByText("7500 GNF", { exact: true })).toBeTruthy();
    expect(screen.getByText("1800000 GNF", { exact: true })).toBeTruthy();
  });
  it("compares the quote against current retail pricing", () => {
    render(<WholesaleEstimateDialog product={product} onClose={vi.fn()} />);
    fill("24", "10", "180000");
    expect(screen.getByText("1920000 GNF", { exact: true })).toBeTruthy();
    expect(screen.getByText("120000 GNF", { exact: true })).toBeTruthy();
  });
  it("rejects totals outside safe numeric magnitude", () => {
    render(<WholesaleEstimateDialog product={product} onClose={vi.fn()} />);
    fill("1", "10000000", "1000000000");
    expect(screen.getByText("Renseignez les quantités entières et un prix valide.")).toBeTruthy();
  });
  it("warns when requested units exceed stock", () => {
    render(<WholesaleEstimateDialog product={product} onClose={vi.fn()} />);
    fill("24", "30", "180000");
    expect(screen.getByText("Quantité supérieure au stock affiché.")).toBeTruthy();
  });
  it("rejects fractional package counts", () => {
    render(<WholesaleEstimateDialog product={product} onClose={vi.fn()} />);
    fill("24", "1.5", "180000");
    expect(screen.getByText("Renseignez les quantités entières et un prix valide.")).toBeTruthy();
  });
  it("does not interpret missing price as free goods", () => {
    render(<WholesaleEstimateDialog product={product} onClose={vi.fn()} />);
    fill("24", "10", "");
    expect(screen.getByText("Renseignez les quantités entières et un prix valide.")).toBeTruthy();
  });
});
