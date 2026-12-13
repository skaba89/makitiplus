import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ReorderEstimateDialog } from "@/components/products/ReorderEstimateDialog";

describe("ReorderEstimateDialog", () => {
  const product = { name: "Riz", stock_quantity: 25, unit: "sac" };
  function fill(demand: string, lead: string, safety: string, incoming: string) {
    for (const [label, value] of [
      ["Demande quotidienne estimée", demand],
      ["Délai fournisseur (jours)", lead],
      ["Stock de sécurité", safety],
      ["Quantité déjà commandée", incoming],
    ]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
  it("calculates from manual inputs and existing stock", () => {
    render(<ReorderEstimateDialog product={product} onClose={vi.fn()} />);
    fill("15", "7", "20", "10");
    expect(screen.getByText("90", { exact: true })).toBeTruthy();
  });
  it("does not interpret missing demand as zero", () => {
    render(<ReorderEstimateDialog product={product} onClose={vi.fn()} />);
    fill("", "7", "20", "10");
    expect(screen.getByText("—", { exact: true })).toBeTruthy();
  });
  it("rejects negative input", () => {
    render(<ReorderEstimateDialog product={product} onClose={vi.fn()} />);
    fill("-1", "7", "20", "10");
    expect(screen.getByText("—", { exact: true })).toBeTruthy();
  });
  it("shows a real zero when stock covers demand", () => {
    render(<ReorderEstimateDialog product={product} onClose={vi.fn()} />);
    fill("1", "7", "0", "0");
    expect(screen.getByText("0", { exact: true })).toBeTruthy();
  });
  it("shows zero when a decimal demand exactly matches stock and incoming orders", () => {
    render(<ReorderEstimateDialog product={product} onClose={vi.fn()} />);
    fill("1.1", "100", "0", "85");
    expect(screen.getByText("0", { exact: true })).toBeVisible();
  });
});
