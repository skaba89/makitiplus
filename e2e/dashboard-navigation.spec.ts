import { expect, test } from "@playwright/test";
import { openAdminPage } from "./fixtures/admin-ui";

test("navigation categories remain legible across supported viewport widths", async ({ page }, testInfo) => {
  await openAdminPage(page, "/dashboard");

  for (const width of [320, 390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });

    if (width < 1024 && await page.getByRole("button", { name: "Ouvrir le menu" }).isVisible()) {
      await page.getByRole("button", { name: "Ouvrir le menu" }).click();
    }

    const navigation = page.getByRole("navigation", { name: "Navigation principale" });
    await expect(navigation).toBeVisible();
    await expect(page.getByRole("button", { name: /modules de Vue d’ensemble/ })).toBeVisible();
    await expect(page.getByRole("link", { name: "Tableau de bord" })).toHaveAttribute("aria-current", "page");
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    await page.screenshot({
      path: testInfo.outputPath(`g20-menu-${width}-${testInfo.project.name}.png`),
      fullPage: true,
    });
  }

  await expect(page.getByRole("link", { name: "Rapports" })).toBeVisible();
  await page.getByRole("button", { name: "Masquer les modules de Pilotage" }).click();
  await expect(page.getByRole("link", { name: "Rapports" })).toHaveCount(0);
  await page.getByRole("button", { name: "Afficher les modules de Pilotage" }).click();
  await expect(page.getByRole("link", { name: "Rapports" })).toBeVisible();

  const search = page.getByRole("searchbox", { name: "Filtrer la navigation" });
  await search.fill("administration");
  await expect(page.getByRole("link", { name: "Utilisateurs" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Rapports" })).toHaveCount(0);
});