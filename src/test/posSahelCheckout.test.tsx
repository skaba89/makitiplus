import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { POSPaymentDialog } from "@/components/pos/POSPaymentDialog";
import { POSProductGrid } from "@/components/pos/POSProductGrid";

vi.mock("@/hooks/useCurrency", () => ({
  useCurrency: () => ({
    formatPrice: (value: number) => `${value} GNF`,
    availablePaymentMethods: ["orange_money", "mtn_money"],
    phoneCode: "+224",
  }),
}));

function renderDialog(total = 12500) {
  const onConfirm = vi.fn();
  render(
    <POSPaymentDialog isOpen onClose={() => {}} total={total} onConfirm={onConfirm} isLoading={false} />,
  );
  return { onConfirm };
}

describe("caisse Sahel Pro — encaissement", () => {
  it("garde les moyens de paiement en onglets accessibles, espèces d'abord et crédit en dernier", () => {
    renderDialog();
    const tabs = screen.getAllByRole("tab").map((tab) => tab.textContent);
    expect(tabs[0]).toMatch(/Espèces/);
    expect(tabs[tabs.length - 1]).toMatch(/crédit/);
    expect(screen.getByRole("tablist")).toHaveAttribute("aria-labelledby", "pos-payment-method-label");
  });

  it("le pavé numérique remplace le montant pré-rempli puis calcule la monnaie", () => {
    const { onConfirm } = renderDialog(12500);
    const keypad = screen.getByRole("group", { name: "sahel.keypad" });
    const key = (label: string) =>
      Array.from(keypad.querySelectorAll("button")).find((button) => button.textContent === label)!;

    fireEvent.click(key("2"));
    fireEvent.click(key("000"));
    fireEvent.click(key("0"));
    expect(screen.getByLabelText("Montant reçu")).toHaveValue(20000);
    expect(screen.getByText("Monnaie à rendre")).toBeInTheDocument();
    expect(screen.getByText("7500 GNF")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "sahel.backspace" }));
    expect(screen.getByLabelText("Montant reçu")).toHaveValue(2000);
    expect(screen.getByText("sahel.missing")).toBeInTheDocument();
    expect(screen.getByTestId("confirm-sale-btn")).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /sahel.exact/ }));
    fireEvent.click(screen.getByTestId("confirm-sale-btn"));
    expect(onConfirm).toHaveBeenCalledWith("cash", 12500, undefined, undefined, undefined);
  });
});

describe("caisse Sahel Pro — tuiles produits", () => {
  const product = (id: string, name: string, stock: number) => ({
    id,
    name,
    price: 5000,
    stock_quantity: stock,
    image_url: null,
    categories: null,
  }) as unknown as Parameters<typeof POSProductGrid>[0]["products"][number];

  it("affiche la quantité au panier, le stock bas et bloque les ruptures", () => {
    const onAdd = vi.fn();
    render(
      <POSProductGrid
        products={[product("a", "Huile Dinor 5 L", 3), product("b", "Lait en poudre", 0)]}
        onAddToCart={onAdd}
        cartQuantities={{ a: 2 }}
      />,
    );
    const oil = screen.getByTestId("product-card-a");
    expect(oil).toHaveTextContent("HD");
    expect(oil).toHaveTextContent("2");
    expect(oil).toHaveTextContent("sahel.lowStock");
    fireEvent.keyDown(oil, { key: "Enter" });
    expect(onAdd).toHaveBeenCalledTimes(1);

    const milk = screen.getByTestId("product-card-b");
    expect(milk).toHaveAttribute("aria-disabled", "true");
    expect(milk).toHaveAttribute("aria-label", expect.stringContaining("Rupture"));
    fireEvent.click(milk);
    expect(onAdd).toHaveBeenCalledTimes(1);
  });
});
