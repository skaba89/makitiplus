/**
 * MakitiPlus E2E: Expenses screen
 *
 * The expenses screen (/dashboard/expenses) shows monthly expense totals.
 * These tests check the navigation wiring and the screen contract — strictly
 * read-only: heading and summary cards. The heading is rendered from source
 * (hard-coded French), so the assertions accept both the French rendering
 * and an English variant to stay robust across locales.
 *
 * CONFIGURATION:
 *   Set E2E_TEST_EMAIL and E2E_TEST_PASSWORD env vars to enable these tests.
 *   Without these, tests are skipped (not failed).
 */
import { test, expect } from "@playwright/test";

const hasCredentials = !!(process.env.E2E_TEST_EMAIL && process.env.E2E_TEST_PASSWORD);

test.describe("Expenses (requires auth)", () => {
  test.skip(!hasCredentials, "Missing E2E_TEST_EMAIL or E2E_TEST_PASSWORD env var");

  test.beforeEach(async ({ page }) => {
    await page.goto("/auth");
    await page.fill('input[type="email"]', process.env.E2E_TEST_EMAIL!);
    await page.fill('input[type="password"]', process.env.E2E_TEST_PASSWORD!);
    await page.click('button[type="submit"]');
    await page.waitForURL("/dashboard", { timeout: 15000 });
  });

  test("navigation exposes the expenses entry", async ({ page }) => {
    await expect(page.locator('a[href="/dashboard/expenses"]')).toBeVisible();
  });

  test("expenses screen renders its heading and summary cards", async ({ page }) => {
    await page.goto("/dashboard/expenses");
    await expect(page.getByRole("heading", { name: /Dépenses|Expenses/ })).toBeVisible({ timeout: 15000 });
    // Summary cards verified from source (hard-coded card titles).
    await expect(page.getByText(/Dépenses du mois|Expenses this month/i)).toBeVisible();
    await expect(page.getByText(/Nombre ce mois|Count this month/i)).toBeVisible();
  });
});
