/**
 * MakitiPlus E2E: Offline supervision consolidated screen (MKP-004)
 *
 * The consolidated supervision screen (/dashboard/offline-supervision) is
 * the manager-facing surface added by the MKP-004 server work: it reads the
 * tenant-scoped offline_queue_supervision view. These tests check the real
 * navigation wiring and the screen contract (title, consolidated table,
 * refresh/CSV actions, and the local per-device screen still reachable).
 *
 * CONFIGURATION:
 *   Set E2E_TEST_EMAIL and E2E_TEST_PASSWORD env vars to enable these tests.
 *   Without these, tests are skipped (not failed).
 */
import { test, expect } from "@playwright/test";

const hasCredentials = !!(process.env.E2E_TEST_EMAIL && process.env.E2E_TEST_PASSWORD);

test.describe("Offline supervision (requires auth)", () => {
  test.skip(!hasCredentials, "Missing E2E_TEST_EMAIL or E2E_TEST_PASSWORD env var");

  test.beforeEach(async ({ page }) => {
    await page.goto("/auth");
    await page.fill('input[type="email"]', process.env.E2E_TEST_EMAIL!);
    await page.fill('input[type="password"]', process.env.E2E_TEST_PASSWORD!);
    await page.click('button[type="submit"]');
    await page.waitForURL("/dashboard", { timeout: 15000 });
  });

  test("navigation exposes the consolidated supervision entry", async ({ page }) => {
    await expect(page.locator('a[href="/dashboard/offline-supervision"]')).toBeVisible();
    await expect(page.locator('a[href="/dashboard/offline-sales"]')).toBeVisible();
  });

  test("consolidated screen renders title, actions and the consolidated table", async ({ page }) => {
    await page.goto("/dashboard/offline-supervision");
    await expect(page.getByRole("heading", { name: /tous les appareils|all devices/i })).toBeVisible({ timeout: 15000 });
    // Read-only surface: no per-entry retry button, refresh and CSV export.
    await expect(page.getByRole("button", { name: /actualiser|refresh/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /csv/i })).toBeVisible();
    await expect(page.getByText(/vue consolidée|consolidated view/i)).toBeVisible();
    await expect(page.locator("table")).toBeVisible();
    // The view groups by store and reports pending totals and device health.
    await expect(page.getByText(/magasin|store/i).first()).toBeVisible();
    await expect(page.getByText(/en attente|pending/i).first()).toBeVisible();
  });

  test("local per-device screen stays reachable from its own entry (no regression)", async ({ page }) => {
    await page.goto("/dashboard/offline-sales");
    await expect(page.getByRole("heading", { name: /cet appareil|this device/i })).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole("button", { name: /tout synchroniser|synchronize all/i })).toBeVisible();
  });
});
