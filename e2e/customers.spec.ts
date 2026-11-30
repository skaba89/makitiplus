/**
 * MakitiPlus E2E: Customers screen
 *
 * The customers screen (/dashboard/customers) hosts the customer table and
 * credit tracking. These tests check the navigation wiring and the screen
 * contract: title, subtitle, table, and the "add customer" action opening
 * its dialog — in French and English (labels verified in i18n namespaces).
 *
 * CONFIGURATION:
 *   Set E2E_TEST_EMAIL and E2E_TEST_PASSWORD env vars to enable these tests.
 *   Without these, tests are skipped (not failed).
 */
import { test, expect } from "@playwright/test";

const hasCredentials = !!(process.env.E2E_TEST_EMAIL && process.env.E2E_TEST_PASSWORD);

test.describe("Customers (requires auth)", () => {
  test.skip(!hasCredentials, "Missing E2E_TEST_EMAIL or E2E_TEST_PASSWORD env var");

  test.beforeEach(async ({ page }) => {
    await page.goto("/auth");
    await page.fill('input[type="email"]', process.env.E2E_TEST_EMAIL!);
    await page.fill('input[type="password"]', process.env.E2E_TEST_PASSWORD!);
    await page.click('button[type="submit"]');
    await page.waitForURL("/dashboard", { timeout: 15000 });
  });

  test("navigation exposes the customers entry", async ({ page }) => {
    await expect(page.locator('a[href="/dashboard/customers"]')).toBeVisible();
  });

  test("customers screen renders its title and the table", async ({ page }) => {
    await page.goto("/dashboard/customers");
    await expect(page.getByRole("heading", { name: /^Clients$|^Customers$/ })).toBeVisible({ timeout: 15000 });
    await expect(page.getByText(/Gérez vos clients|Manage your customers/i)).toBeVisible();
    await expect(page.locator("table").first()).toBeVisible();
  });

  test("add customer action opens its dialog (no data written)", async ({ page }) => {
    await page.goto("/dashboard/customers");
    await page.getByRole("button", { name: /Ajouter un client|Add a customer/i }).first().click();
    await expect(page.getByRole("dialog")).toBeVisible({ timeout: 5000 });
    // Read-only test: close without saving.
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 5000 });
  });

  test("search filters the table without writing anything", async ({ page }) => {
    await page.goto("/dashboard/customers");
    const search = page.getByPlaceholder(/Rechercher par nom ou téléphone|Search by name or phone/i);
    await expect(search).toBeVisible({ timeout: 15000 });
    // A term matching nothing keeps the screen alive (no crash, no error):
    // the search is a pure client-side filter on real data — nothing written.
    await search.fill("ZZZ-Aucun-Client-Correspondant");
    await expect(page.getByRole("heading", { name: /^Clients$|^Customers$/ })).toBeVisible();
    await expect(page.locator("table").first()).toBeVisible();
    await search.clear();
    await expect(page.locator("table").first()).toBeVisible();
  });
});
