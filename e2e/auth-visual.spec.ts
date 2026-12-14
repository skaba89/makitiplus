import { expect, test } from "@playwright/test";

test("login page stays polished and usable across phone, tablet, and desktop", async ({ page }, testInfo) => {
  await page.route("**/rest/v1/rpc/admin_exists", route => route.fulfill({ json: true }));
  await page.goto("/auth");
  await expect(page.getByLabel(/email/i)).toBeVisible();
  await expect(page.getByLabel(/^(?:mot de passe|password)$/i)).toBeVisible();
  await expect(page.getByRole("button", { name: /se connecter|sign in/i })).toBeVisible();

  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("g20-auth-login-" + width + ".png"), fullPage: true });
  }

  const password = page.getByLabel(/^(?:mot de passe|password)$/i);
  await page.getByRole("button", { name: /afficher le mot de passe|show password/i }).click();
  await expect(password).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: /masquer le mot de passe|hide password/i }).click();
  await expect(password).toHaveAttribute("type", "password");
});
