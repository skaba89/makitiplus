/**
 * MakitiPlus E2E: Users screen
 *
 * The users screen (/dashboard/users) hosts the organization's user
 * management (roles, invitations). This screen edits sensitive data, so
 * these tests are STRICTLY read-only: navigation wiring, the heading
 * ("Gestion des utilisateurs" — rendered from source, hard-coded French;
 * an English variant is accepted) and the management table. No invitation,
 * no role change, nothing written.
 *
 * CONFIGURATION:
 *   Set E2E_TEST_EMAIL and E2E_TEST_PASSWORD env vars to enable these tests.
 *   Without these, tests are skipped (not failed).
 */
import { test, expect } from "@playwright/test";

const hasCredentials = !!(process.env.E2E_TEST_EMAIL && process.env.E2E_TEST_PASSWORD);

test.describe("Users (requires auth)", () => {
  test.skip(!hasCredentials, "Missing E2E_TEST_EMAIL or E2E_TEST_PASSWORD env var");

  test.beforeEach(async ({ page }) => {
    await page.goto("/auth");
    await page.fill('input[type="email"]', process.env.E2E_TEST_EMAIL!);
    await page.fill('input[type="password"]', process.env.E2E_TEST_PASSWORD!);
    await page.click('button[type="submit"]');
    await page.waitForURL("/dashboard", { timeout: 15000 });
  });

  test("navigation exposes the users entry", async ({ page }) => {
    await expect(page.locator('a[href="/dashboard/users"]')).toBeVisible();
  });

  test("users screen renders its heading and the management table", async ({ page }) => {
    await page.goto("/dashboard/users");
    await expect(page.getByRole("heading", { name: /Gestion des utilisateurs|User Management/i })).toBeVisible({ timeout: 15000 });
    await expect(page.locator("table").first()).toBeVisible();
  });
});
