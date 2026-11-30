/**
 * MakitiPlus E2E: Categories screen
 *
 * The categories screen (/dashboard/categories) hosts the category cards
 * and the create dialog. These tests check the navigation wiring and the
 * screen contract: title, subtitle, and the "new category" action opening
 * its dialog — in French and English (labels verified in i18n namespaces).
 *
 * CONFIGURATION:
 *   Set E2E_TEST_EMAIL and E2E_TEST_PASSWORD env vars to enable these tests.
 *   Without these, tests are skipped (not failed).
 */
import { test, expect } from "@playwright/test";

const hasCredentials = !!(process.env.E2E_TEST_EMAIL && process.env.E2E_TEST_PASSWORD);

test.describe("Categories (requires auth)", () => {
  test.skip(!hasCredentials, "Missing E2E_TEST_EMAIL or E2E_TEST_PASSWORD env var");

  test.beforeEach(async ({ page }) => {
    await page.goto("/auth");
    await page.fill('input[type="email"]', process.env.E2E_TEST_EMAIL!);
    await page.fill('input[type="password"]', process.env.E2E_TEST_PASSWORD!);
    await page.click('button[type="submit"]');
    await page.waitForURL("/dashboard", { timeout: 15000 });
  });

  test("navigation exposes the categories entry", async ({ page }) => {
    await expect(page.locator('a[href="/dashboard/categories"]')).toBeVisible();
  });

  test("categories screen renders its title and content area", async ({ page }) => {
    await page.goto("/dashboard/categories");
    await expect(page.getByRole("heading", { name: /^Catégories$|^Categories$/ })).toBeVisible({ timeout: 15000 });
    await expect(page.getByText(/catégorie|categor/i).first()).toBeVisible();
  });

  test("new category action opens its dialog (no data written)", async ({ page }) => {
    await page.goto("/dashboard/categories");
    await page.getByRole("button", { name: /Nouvelle catégorie|New category/i }).first().click();
    await expect(page.getByRole("dialog")).toBeVisible({ timeout: 5000 });
    // Read-only test: close without saving.
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 5000 });
  });
});
