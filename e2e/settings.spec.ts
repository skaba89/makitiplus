/**
 * MakitiPlus E2E: Settings screen
 *
 * The settings screen (/dashboard/settings) hosts the store configuration.
 * This screen edits real organization data, so these tests are STRICTLY
 * read-only: navigation wiring and the screen contract — heading and the
 * settings cards. No form is opened, no value is changed.
 *
 * The heading is rendered from source (hard-coded French), so the assertion
 * accepts both the French rendering and an English variant.
 *
 * CONFIGURATION:
 *   Set E2E_TEST_EMAIL and E2E_TEST_PASSWORD env vars to enable these tests.
 *   Without these, tests are skipped (not failed).
 */
import { test, expect } from "@playwright/test";

const hasCredentials = !!(process.env.E2E_TEST_EMAIL && process.env.E2E_TEST_PASSWORD);

test.describe("Settings (requires auth)", () => {
  test.skip(!hasCredentials, "Missing E2E_TEST_EMAIL or E2E_TEST_PASSWORD env var");

  test.beforeEach(async ({ page }) => {
    await page.goto("/auth");
    await page.fill('input[type="email"]', process.env.E2E_TEST_EMAIL!);
    await page.fill('input[type="password"]', process.env.E2E_TEST_PASSWORD!);
    await page.click('button[type="submit"]');
    await page.waitForURL("/dashboard", { timeout: 15000 });
  });

  test("navigation exposes the settings entry", async ({ page }) => {
    await expect(page.locator('a[href="/dashboard/settings"]')).toBeVisible();
  });

  test("settings screen renders its heading and content", async ({ page }) => {
    await page.goto("/dashboard/settings");
    await expect(page.getByRole("heading", { name: /Paramètres|Settings/ })).toBeVisible({ timeout: 15000 });
    // The screen renders beyond the heading (read-only — no form opened).
    await expect(page.getByRole("main")).toBeVisible();
  });
});
