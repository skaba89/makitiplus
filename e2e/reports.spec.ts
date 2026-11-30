/**
 * MakitiPlus E2E: Reports screen
 *
 * The reports screen (/dashboard/reports) is the consolidated analytics
 * surface (revenue, transactions, profitability). These tests check the
 * navigation wiring and the screen contract — strictly read-only: title,
 * subtitle and the summary stat cards. Card titles are verified in the i18n
 * namespaces (fr/en).
 *
 * CONFIGURATION:
 *   Set E2E_TEST_EMAIL and E2E_TEST_PASSWORD env vars to enable these tests.
 *   Without these, tests are skipped (not failed).
 */
import { test, expect } from "@playwright/test";

const hasCredentials = !!(process.env.E2E_TEST_EMAIL && process.env.E2E_TEST_PASSWORD);

test.describe("Reports (requires auth)", () => {
  test.skip(!hasCredentials, "Missing E2E_TEST_EMAIL or E2E_TEST_PASSWORD env var");

  test.beforeEach(async ({ page }) => {
    await page.goto("/auth");
    await page.fill('input[type="email"]', process.env.E2E_TEST_EMAIL!);
    await page.fill('input[type="password"]', process.env.E2E_TEST_PASSWORD!);
    await page.click('button[type="submit"]');
    await page.waitForURL("/dashboard", { timeout: 15000 });
  });

  test("navigation exposes the reports entry", async ({ page }) => {
    await expect(page.locator('a[href="/dashboard/reports"]')).toBeVisible();
  });

  test("reports screen renders its title and summary cards", async ({ page }) => {
    await page.goto("/dashboard/reports");
    await expect(page.getByRole("heading", { name: /^Rapports$|^Reports$/ })).toBeVisible({ timeout: 15000 });
    await expect(page.getByText(/Analysez les performances|Analyze.*performance/i).first()).toBeVisible();
    // Summary cards verified in i18n: revenue and transactions.
    await expect(page.getByText(/Chiffre d'affaires|Revenue/i).first()).toBeVisible();
    await expect(page.getByText(/^Transactions$/).first()).toBeVisible();
  });
});
