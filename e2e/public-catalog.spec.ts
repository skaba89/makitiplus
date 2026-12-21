/**
 * MakitiPlus E2E : catalogue public WhatsApp (MKP-018), sur le vrai backend.
 *
 * Écrit un réglage de catalogue et des lignes d'audit : réservé au Supabase
 * local jetable de e2e-real-local.yml (variable E2E_TEST_ORG_NAME posée par
 * scripts/seed-e2e-local-supabase.mjs). Jamais sur un commerce pilote.
 *
 * Prouve à travers les vraies politiques et fonctions :
 * - l'admin publie le catalogue du siège et obtient un lien ;
 * - un visiteur NON connecté voit les produits et prix du siège, jamais le
 *   coût d'achat ni les produits de l'annexe, et prépare une commande WhatsApp ;
 * - après retrait, le même lien ne montre plus rien.
 */
import { expect, test, type Page } from "@playwright/test";

const localSeed = !!process.env.E2E_TEST_ORG_NAME;
const hasAdmin = !!(process.env.E2E_ADMIN_EMAIL && process.env.E2E_ADMIN_PASSWORD);

async function signIn(page: Page) {
  await page.goto("/auth");
  await page.fill('input[type="email"]', process.env.E2E_ADMIN_EMAIL!);
  await page.fill('input[type="password"]', process.env.E2E_ADMIN_PASSWORD!);
  await page.click('button[type="submit"]');
  await page.waitForURL(/\/dashboard/, { timeout: 15000 });
}

/** Navigation SPA : persistSession:false, un page.goto() perdrait la session. */
async function openSettings(page: Page) {
  await expect(page.locator("aside nav").getByRole("link", { name: "Tableau de bord", exact: true })).toBeAttached();
  if (await page.evaluate(() => matchMedia("(max-width: 1023px)").matches)) {
    const header = page.locator("header");
    const openButton = header.getByRole("button", { name: "Ouvrir le menu", exact: true });
    const closeButton = header.getByRole("button", { name: "Fermer le menu", exact: true });
    await expect(openButton.or(closeButton)).toBeVisible();
    if (await openButton.isVisible()) await openButton.click();
    await expect(closeButton).toBeVisible();
  }
  await page.locator('a[href="/dashboard/settings"]:visible').first().click();
  await page.waitForURL(/\/dashboard\/settings/, { timeout: 15000 });
}

async function setPublished(page: Page, published: boolean) {
  const card = page.getByTestId("public-catalog-card");
  await expect(card).toBeVisible({ timeout: 15000 });
  const toggle = card.getByRole("switch", { name: "Publier le catalogue" });
  if ((await toggle.getAttribute("aria-checked")) !== String(published)) await toggle.click();
  await card.getByLabel("Numéro WhatsApp qui reçoit les commandes").fill("+224 620 00 00 00");
  await card.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText(published ? "Catalogue publié" : "Catalogue retiré").first()).toBeVisible();
  return card;
}

test.describe("Catalogue public WhatsApp (backend local jetable)", () => {
  test.skip(!localSeed, "Réservé au Supabase local jetable (E2E_TEST_ORG_NAME absent)");
  test.skip(!hasAdmin, "Missing E2E_ADMIN_EMAIL or E2E_ADMIN_PASSWORD env var");

  test("publier, consulter sans connexion, commander, puis retirer", async ({ page, browser }) => {
    await signIn(page);
    await openSettings(page);
    const card = await setPublished(page, true);
    const link = (await card.getByTestId("public-catalog-link").textContent())!.trim();
    expect(link).toMatch(/\/catalogue\/[0-9a-f]{20}$/);

    const visitorContext = await browser.newContext();
    const visitor = await visitorContext.newPage();
    try {
      await visitor.goto(link);
      // Le siège est le magasin créé par le trigger d'organisation : son nom n'est
      // pas fixé par le seed, seule l'absence de page d'erreur est vérifiée.
      const products = visitor.getByTestId("public-product");
      await expect(products.first()).toBeVisible({ timeout: 15000 });
      await expect(visitor.getByRole("heading", { level: 1 })).not.toHaveText(/Catalogue indisponible|Connexion difficile/);
      // 5 produits du siège ; le riz de l'annexe (même nom) n'apparaît pas.
      await expect(products).toHaveCount(5);
      await expect(visitor.getByText("Riz parfumé 5 kg", { exact: true })).toHaveCount(1);
      await expect(visitor.getByText(/85 000 GNF/).first()).toBeVisible();
      // Coût d'achat du riz (60 000) et stock exact jamais affichés par défaut.
      await expect(visitor.getByText(/60 000/)).toHaveCount(0);
      await expect(visitor.getByText(/en stock/)).toHaveCount(0);

      await visitor.getByRole("button", { name: "Ajouter un Riz parfumé 5 kg" }).click();
      await visitor.getByRole("button", { name: "Ajouter un Riz parfumé 5 kg" }).click();
      const order = visitor.getByRole("link", { name: /Commander sur WhatsApp/ });
      const href = (await order.getAttribute("href"))!;
      expect(href.startsWith("https://wa.me/224620000000?text=")).toBe(true);
      expect(decodeURIComponent(href.split("text=")[1])).toContain("2 × Riz parfumé 5 kg (85 000 GNF)");

      await setPublished(page, false);
      await visitor.reload();
      await expect(visitor.getByRole("heading", { name: "Catalogue indisponible" })).toBeVisible({ timeout: 15000 });
    } finally {
      await visitorContext.close();
    }
  });
});
