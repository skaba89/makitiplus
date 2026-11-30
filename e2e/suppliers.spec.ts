/**
 * MakitiPlus E2E: Suppliers screen
 *
 * The suppliers screen (/dashboard/suppliers) hosts the supplier table and
 * purchase tracking. These tests check the navigation wiring and the screen
 * contract: title, subtitle, table, and the "add supplier" action opening
 * its dialog — in French and English (labels verified in i18n namespaces).
 *
 * CONFIGURATION:
 *   Set E2E_TEST_EMAIL and E2E_TEST_PASSWORD env vars to enable these tests.
 *   Without these, tests are skipped (not failed).
 */
import { test, expect } from "@playwright/test";

const hasCredentials = !!(process.env.E2E_TEST_EMAIL && process.env.E2E_TEST_PASSWORD);

test.describe("Suppliers (requires auth)", () => {
  test.skip(!hasCredentials, "Missing E2E_TEST_EMAIL or E2E_TEST_PASSWORD env var");

  test.beforeEach(async ({ page }) => {
    await page.goto("/auth");
    await page.fill('input[type="email"]', process.env.E2E_TEST_EMAIL!);
    await page.fill('input[type="password"]', process.env.E2E_TEST_PASSWORD!);
    await page.click('button[type="submit"]');
    await page.waitForURL("/dashboard", { timeout: 15000 });
  });

  test("navigation exposes the suppliers entry", async ({ page }) => {
    await expect(page.locator('a[href="/dashboard/suppliers"]')).toBeVisible();
  });

  test("suppliers screen renders its title and the table", async ({ page }) => {
    await page.goto("/dashboard/suppliers");
    await expect(page.getByRole("heading", { name: /^Fournisseurs$|^Suppliers$/ })).toBeVisible({ timeout: 15000 });
    await expect(page.getByText(/fournisseurs|suppliers/i).first()).toBeVisible();
    await expect(page.locator("table").first()).toBeVisible();
  });

  test("add supplier action opens its dialog (no data written)", async ({ page }) => {
    await page.goto("/dashboard/suppliers");
    await page.getByRole("button", { name: /Ajouter un fournisseur|Add a supplier/i }).first().click();
    await expect(page.getByRole("dialog")).toBeVisible({ timeout: 5000 });
    // Read-only test: close without saving.
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 5000 });
  });

  test("search filters the table without writing anything", async ({ page }) => {
    await page.goto("/dashboard/suppliers");
    const search = page.getByPlaceholder(/Rechercher par nom, téléphone, email ou ville|Search by name, phone, email or city/i);
    await expect(search).toBeVisible({ timeout: 15000 });
    // A term matching nothing keeps the screen alive (no crash, no error):
    // the search is a pure client-side filter on real data — nothing written.
    await search.fill("ZZZ-Aucun-Fournisseur-Correspondant");
    await expect(page.getByRole("heading", { name: /^Fournisseurs$|^Suppliers$/ })).toBeVisible();
    await expect(page.locator("table").first()).toBeVisible();
    await search.clear();
    await expect(page.locator("table").first()).toBeVisible();
  });
});
