import { test, expect, type Page } from "@playwright/test";
import { openAdminPage } from "./fixtures/admin-ui";

// R90-06 — paiement fractionné à la caisse. Toutes les requêtes Supabase sont
// interceptées : le test vérifie la charge utile envoyée à la RPC atomique,
// jamais une écriture réelle.
test.use({ serviceWorkers: "block" });

const product = {
  id: "30000000-0000-4000-8000-000000000061",
  name: "Savon de Kindia",
  price: 3000,
  stock_quantity: 20,
  is_active: true,
  cost_price: 1800,
};

async function openCheckout(page: Page, calls: { name: string; body: unknown }[]) {
  await openAdminPage(page, "/dashboard/pos", false, [product], {
    rest: ({ name, method, body }) => {
      if (method !== "POST") return undefined;
      if (name === "generate_sale_number") return "VTE-SPLIT-0001";
      if (name === "create_sale_with_limit") {
        calls.push({ name, body });
        return "50000000-0000-4000-8000-000000000061";
      }
      return undefined;
    },
  });
  // Grille (bureau) : la carte entière est le bouton ; liste (mobile) : bouton « Ajouter … ».
  await page
    .getByRole("button", { name: new RegExp(`^${product.name} —`) })
    .or(page.getByRole("button", { name: `Ajouter ${product.name}`, exact: true }))
    .first()
    .click();
  const checkout = page.getByTestId("checkout-btn");
  if (!(await checkout.isVisible().catch(() => false))) {
    await page.getByRole("button", { name: /voir le panier|view cart/i }).click();
  }
  await page.getByRole("button", { name: /^Encaisser/ }).filter({ visible: true }).first().click();
  await expect(page.getByTestId("payment-dialog")).toBeVisible();
}

test("encaisser une vente en espèces + Orange Money, monnaie rendue en espèces", async ({ page }) => {
  const calls: { name: string; body: unknown }[] = [];
  await openCheckout(page, calls);

  await page.getByRole("tab", { name: /Fractionné/ }).click();
  const split = page.getByTestId("split-payment");
  await expect(split.getByTestId("split-line")).toHaveCount(2);
  await expect(page.getByTestId("confirm-sale-btn")).toBeDisabled();
  await expect(split.getByTestId("split-remaining")).toContainText(/3[\s. ]?000/);

  await split.getByLabel("Montant Orange Money").fill("1500");
  await split.getByLabel("Référence Orange Money (optionnel)").fill("MP240001");
  await split.getByLabel("Montant Espèces").fill("2000");
  await expect(split.getByTestId("split-change")).toContainText(/500/);
  await expect(split.getByTestId("split-remaining")).toHaveCount(0);

  await page.getByTestId("confirm-sale-btn").click();
  await expect.poll(() => calls.length).toBe(1);
  expect(calls[0].body).toMatchObject({
    p_sale_number: "VTE-SPLIT-0001",
    p_payment_method: "mixed",
    p_total_amount: 3000,
    p_amount_paid: 3500,
    p_change_amount: 500,
    p_payments: [
      { method: "cash", amount: 2000 },
      { method: "orange_money", amount: 1500, reference: "MP240001" },
    ],
  });
  expect((calls[0].body as Record<string, unknown>).p_payment_reference).toBeUndefined();
});

test("refuser une monnaie que l'Orange Money devrait rendre", async ({ page }) => {
  const calls: { name: string; body: unknown }[] = [];
  await openCheckout(page, calls);

  await page.getByRole("tab", { name: /Fractionné/ }).click();
  const split = page.getByTestId("split-payment");
  // 4 000 reçus pour 3 000 dus : 1 000 à rendre, plus que les 500 d'espèces.
  await split.getByLabel("Montant Espèces").fill("500");
  await split.getByLabel("Montant Orange Money").fill("3500");
  await expect(split.getByRole("alert")).toContainText(/uniquement en espèces/);
  await expect(page.getByTestId("confirm-sale-btn")).toBeDisabled();

  // « Solde » sur la ligne espèces ramène le total exact.
  await split.getByLabel("Montant Orange Money").fill("2000");
  await split.getByTestId("split-line").first().getByRole("button", { name: "Solde" }).click();
  await expect(split.getByLabel("Montant Espèces")).toHaveValue("1000");
  await expect(page.getByTestId("confirm-sale-btn")).toBeEnabled();
  expect(calls).toEqual([]);
});
