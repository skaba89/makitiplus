/**
 * Formation documents contract.
 *
 * The training guides (docs/formation) quote exact UI labels. When a screen
 * label changes in code, the guides silently go stale and sellers follow
 * instructions for buttons that no longer exist. This contract pins the
 * critical quoted labels to their real sources (i18n namespaces or source
 * files): if a label moves or changes, this test breaks until the guides
 * are updated in the same PR.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8");

const i18n = {
  productsFr: JSON.parse(read("src/i18n/locales/fr/products.json")),
  customersFr: JSON.parse(read("src/i18n/locales/fr/customers.json")),
  productsEn: JSON.parse(read("src/i18n/locales/en/products.json")),
  customersEn: JSON.parse(read("src/i18n/locales/en/customers.json")),
};

/** Labels quoted by the offline guides — rendered from source, not i18n. */
const offlineSource = read("src/pages/OfflineSalesQueue.tsx");
const supervisionLayout = read("src/components/dashboard/DashboardLayout.tsx");
const expensesSource = read("src/pages/Expenses.tsx");

describe("formation guides ↔ UI labels contract", () => {
  it("offline guide labels still exist in OfflineSalesQueue (fr and en)", () => {
    // Guide vendeur + guide manager quote the screen title and the sync button.
    expect(offlineSource).toContain("Ventes hors ligne de cet appareil");
    expect(offlineSource).toContain("Offline sales on this device");
    expect(offlineSource).toContain("Tout synchroniser");
    expect(offlineSource).toContain("Synchronize all");
    // The golden rule banner quoted by the guide.
    expect(offlineSource).toContain("Never clear site data while a sale is pending");
  });

  it("manager guide still matches the supervision navigation entry", () => {
    expect(supervisionLayout).toContain("Supervision offline");
  });

  it("products guide labels match the products i18n namespace", () => {
    expect(i18n.productsFr.actions.addProduct).toBe("Ajouter un produit");
    expect(i18n.productsEn.actions.addProduct).toBe("Add a product");
    expect(i18n.productsFr.title).toBe("Produits");
    expect(i18n.productsEn.title).toBe("Products");
    expect(i18n.productsFr.toasts.stockAdjustedSuccess).toBe("Stock ajusté");
    expect(i18n.productsEn.toasts.stockAdjustedSuccess).toBe("Stock adjusted");
  });

  it("customers guide labels match the customers i18n namespace", () => {
    expect(i18n.customersFr.actions.addCustomer).toBe("Ajouter un client");
    expect(i18n.customersEn.actions.addCustomer).toBe("Add a customer");
    expect(i18n.customersFr.title).toBe("Clients");
    expect(i18n.customersEn.title).toBe("Customers");
  });

  it("expenses guide labels match the Expenses screen source", () => {
    expect(expensesSource).toContain("Dépenses du mois");
    expect(expensesSource).toContain("Nombre ce mois");
  });

  it("the guides quoting these labels are actually present", () => {
    const formation = fs.readdirSync(path.join(process.cwd(), "docs/formation"));
    expect(formation).toContain("OFFLINE_SUPERVISION_GUIDE_MANAGER.md");
    // The seller offline guide (OFFLINE_SALES_GUIDE_VENDEUR.md) arrives with
    // PR #232 — its assertion is added in that merge, not before, so this
    // contract stays green on main at all times.
  });
});
