import { fireEvent, render, screen } from "@testing-library/react";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { expect, it, vi } from "vitest";
import { ProductList } from "@/components/products/ProductList";
import fr from "@/i18n/locales/fr/products.json";
import en from "@/i18n/locales/en/products.json";

vi.mock("@/hooks/useCurrency", () => ({ useCurrency: () => ({}) }));
vi.mock("@/hooks/useDisplayCurrency", () => ({
  useDisplayCurrency: () => ({ formatDisplayPrice: String, isConverted: false }),
}));
vi.mock("@/components/products/BarcodeLabelPrinter", () => ({ BarcodeLabelPrinter: () => null }));
vi.mock("@/components/products/ReorderEstimateDialog", () => ({ ReorderEstimateDialog: () => null }));
vi.mock("@/components/products/WholesaleEstimateDialog", () => ({ WholesaleEstimateDialog: () => null }));

const products = ["Riz", "Huile & sel"].map((name, i) => ({
  id: String(i), name, price: 2500, stock_quantity: 4, is_active: true,
  barcode: null, category_id: null, cost_price: null, description: null, expiry_date: null,
  image_url: null, min_stock_alert: null, organization_id: "org", store_id: null,
  supplier_id: null, sync_status: null, tax_rate: null, unit: null, user_id: "user",
  created_at: "2026-01-01", updated_at: "2026-01-01",
}));

it.each(["fr", "en"] as const)("identifies the target product for each card action in %s", async (lng) => {
  const i18n = createInstance();
  await i18n.init({ lng, resources: { fr: { products: fr }, en: { products: en } } });
  const onDelete = vi.fn();
  render(
    <I18nextProvider i18n={i18n}>
      <ProductList products={products} onDelete={onDelete} onEdit={vi.fn()}
        onStockAdjust={vi.fn()} onStockHistory={vi.fn()} />
    </I18nextProvider>,
  );

  const labels = { fr, en }[lng].cardActions;
  for (const product of products) {
    for (const label of Object.values(labels)) {
      expect(screen.getByRole("button", { name: `${label} — ${product.name}` })).toBeEnabled();
    }
  }
  fireEvent.click(screen.getByRole("button", { name: `${labels.delete} — Huile & sel` }));
  expect(onDelete).toHaveBeenCalledTimes(1);
  expect(onDelete).toHaveBeenCalledWith(products[1].id);
});
