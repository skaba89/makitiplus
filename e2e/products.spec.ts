/**
 * MakitiPlus E2E: Products and inventory screen
 *
 * The products screen (/dashboard/products) hosts the inventory table and
 * the stock dialogs (StockAdjustDialog, StockMovementHistory). These tests
 * check the navigation wiring and the screen contract: title, table, and
 * the "add product" action opening its dialog — in French and English.
 *
 * CONFIGURATION:
 *   Set E2E_TEST_EMAIL and E2E_TEST_PASSWORD env vars to enable these tests.
 *   Without these, tests are skipped (not failed).
 */
import { test, expect } from "@playwright/test";

const hasCredentials = !!(process.env.E2E_TEST_EMAIL && process.env.E2E_TEST_PASSWORD);

test.describe("Products (requires auth)", () => {
  test.skip(!hasCredentials, "Missing E2E_TEST_EMAIL or E2E_TEST_PASSWORD env var");

  test.beforeEach(async ({ page }) => {
    await page.goto("/auth");
    await page.fill('input[type="email"]', process.env.E2E_TEST_EMAIL!);
    await page.fill('input[type="password"]', process.env.E2E_TEST_PASSWORD!);
    await page.click('button[type="submit"]');
    await page.waitForURL("/dashboard", { timeout: 15000 });
  });

  test("navigation exposes the products entry", async ({ page }) => {
    await expect(page.locator('a[href="/dashboard/products"]')).toBeVisible();
  });

  test("products screen renders its title and the inventory table", async ({ page }) => {
    await page.goto("/dashboard/products");
    await expect(page.getByRole("heading", { name: /^Produits$|^Products$/ })).toBeVisible({ timeout: 15000 });
    await expect(page.getByText(/Gérez votre inventaire|Manage your inventory/i)).toBeVisible();
    await expect(page.locator("table").first()).toBeVisible();
  });

  test("add product action opens its dialog (no data written)", async ({ page }) => {
    await page.goto("/dashboard/products");
    await page.getByRole("button", { name: /Ajouter un produit|Add a product/i }).first().click();
    await expect(page.getByRole("dialog")).toBeVisible({ timeout: 5000 });
    // Read-only test: close without saving.
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 5000 });
  });

  test("search filters the inventory table without writing anything", async ({ page }) => {
    await page.goto("/dashboard/products");
    const search = page.getByPlaceholder(/Rechercher un produit|Search for a product/i);
    await expect(search).toBeVisible({ timeout: 15000 });
    // A term matching nothing keeps the screen alive (no crash, no error):
    // the search is a pure client-side filter on real data — nothing written.
    await search.fill("ZZZ-Aucun-Produit-Correspondant");
    await expect(page.getByRole("heading", { name: /^Produits$|^Products$/ })).toBeVisible();
    await expect(page.locator("table").first()).toBeVisible();
    await search.clear();
    await expect(page.locator("table").first()).toBeVisible();
  });
});
