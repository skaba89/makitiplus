/**
 * MakitiPlus E2E: export complet des données (MKP-019), sur le vrai backend.
 *
 * Ce scénario écrit dans le journal d'audit (début et fin d'export) : il ne
 * tourne QUE sur le Supabase local jetable de e2e-real-local.yml, reconnu à la
 * variable E2E_TEST_ORG_NAME posée par scripts/seed-e2e-local-supabase.mjs.
 * Jamais sur la production ni sur les données d'un commerce pilote.
 *
 * Il prouve, à travers les vraies politiques RLS :
 * - l'administrateur télécharge une archive ZIP lisible, avec un CSV par table ;
 * - les produits des deux magasins de l'organisation y sont (siège + annexe) ;
 * - un vendeur ne voit pas la carte d'export.
 */
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";

const localSeed = !!process.env.E2E_TEST_ORG_NAME;
const hasAdmin = !!(process.env.E2E_ADMIN_EMAIL && process.env.E2E_ADMIN_PASSWORD);
const hasVendor = !!(process.env.E2E_VENDOR_EMAIL && process.env.E2E_VENDOR_PASSWORD);

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/auth");
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.click('button[type="submit"]');
  await page.waitForURL(/\/dashboard/, { timeout: 15000 });
}

/**
 * Ouvre Paramètres par le menu (navigation SPA). Pas de page.goto() : le client
 * Supabase est en persistSession: false (sécurité pilote), un rechargement
 * complet perdrait la session et renverrait vers /auth.
 */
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
  const link = page.locator('a[href="/dashboard/settings"]:visible').first();
  if (await link.count()) {
    await link.click();
    await page.waitForURL(/\/dashboard\/settings/, { timeout: 15000 });
  }
}

test.describe("Export des données (backend local jetable)", () => {
  test.skip(!localSeed, "Réservé au Supabase local jetable (E2E_TEST_ORG_NAME absent)");

  test("l'administrateur télécharge toutes les données de son organisation", async ({ page }) => {
    test.skip(!hasAdmin, "Missing E2E_ADMIN_EMAIL or E2E_ADMIN_PASSWORD env var");
    await signIn(page, process.env.E2E_ADMIN_EMAIL!, process.env.E2E_ADMIN_PASSWORD!);
    await openSettings(page);
    const card = page.getByTestId("data-export-card");
    await expect(card).toBeVisible({ timeout: 15000 });

    const downloadPromise = page.waitForEvent("download", { timeout: 60000 });
    await card.getByRole("button", { name: /Exporter toutes mes données/ }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^makitiplus-export-\d{4}-\d{2}-\d{2}\.zip$/);

    const path = await download.path();
    const files = Object.fromEntries(
      Object.entries(unzipSync(readFileSync(path))).map(([name, data]) => [name, strFromU8(data)]),
    );
    for (const name of ["produits.csv", "clients.csv", "dettes.csv", "ventes.csv", "lignes_ventes.csv",
      "depenses.csv", "fournisseurs.csv", "magasins.csv", "LISEZMOI.txt"]) {
      expect(Object.keys(files)).toContain(name);
    }
    // 6 produits sur les deux magasins : l'export couvre toute l'organisation.
    const productLines = files["produits.csv"].trim().split(/\r\n/).slice(1);
    expect(productLines).toHaveLength(6);
    expect(productLines.filter((l) => l.includes("Riz parfumé 5 kg"))).toHaveLength(2);
    expect(files["magasins.csv"]).toContain("E2E Annexe");
    expect(files["LISEZMOI.txt"]).toContain(process.env.E2E_TEST_ORG_NAME!);
    await expect(page.getByText("Export terminé").first()).toBeVisible();
  });

  test("un vendeur ne voit pas l'export", async ({ page }) => {
    test.skip(!hasVendor, "Missing E2E_VENDOR_EMAIL or E2E_VENDOR_PASSWORD env var");
    await signIn(page, process.env.E2E_VENDOR_EMAIL!, process.env.E2E_VENDOR_PASSWORD!);
    await openSettings(page);
    // La carte n'est jamais rendue pour ce rôle (Paramètres ouvert ou non selon ses droits).
    await expect(page.getByRole("main")).toBeVisible();
    await expect(page.getByTestId("data-export-card")).toHaveCount(0);
  });
});
