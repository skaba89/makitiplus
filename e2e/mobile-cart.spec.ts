import { test, expect } from "@playwright/test";
import { openAdminPage } from "./fixtures/admin-ui";

test.use({ serviceWorkers: "block" });

test("G20 mobile cart keeps long GNF totals visible and opens by keyboard", async ({ page }, info) => {
  const name = "Riz parfumé de Coyah en sac de 50 kilogrammes pour vente en gros";
  await page.setViewportSize({ width: 320, height: 900 });
  const writes = await openAdminPage(page, "/dashboard/pos", false, [{
    id: "30000000-0000-4000-8000-000000000001", name, price: 1250000000,
    stock_quantity: 48, is_active: true, cost_price: 1100000000,
  }]);
  await page.getByRole("button", { name: "Ajouter " + name, exact: true }).click();
  const cart = page.getByRole("button", { name: /voir le panier|view cart/i });
  const summary = page.locator("#mobile-cart-summary");
  for (const width of [320, 390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    if (width < 1024) {
      await expect(cart).toBeVisible();
      await expect(summary).toContainText(/GNF/i);
      await expect.poll(() => summary.evaluate(node => {
        const rect = node.getBoundingClientRect();
        return rect.left >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight &&
          node.scrollWidth <= node.clientWidth + 1;
      })).toBe(true);
    } else {
      await expect(summary).toBeHidden();
    }
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    const path = info.outputPath(`g20-cart-${width}.png`);
    await page.screenshot({ path, animations: "disabled" });
    await info.attach(`pos-${width}`, { path, contentType: "image/png" });
  }
  await page.setViewportSize({ width: 320, height: 900 });
  await cart.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(writes).toEqual([]);
});
