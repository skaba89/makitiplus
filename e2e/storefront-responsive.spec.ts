import { expect, test } from "@playwright/test";
import { openAdminPage } from "./fixtures/admin-ui";

const products = [
  {
    id: "30000000-0000-4000-8000-000000000001",
    name: "Riz local étuvé qualité supérieure sac de 25 kilogrammes",
    price: 2_500_000_000,
    cost_price: 1_800_000_000,
    stock_quantity: 3,
    min_stock_alert: 5,
    unit: "sac",
    is_active: true,
    expiry_date: null,
    barcode: "610000000001",
    supplier_id: null,
    category_id: null,
    image_url: null,
    categories: { name: "Épicerie traditionnelle et produits locaux", color: null, icon: null },
  },
  {
    id: "30000000-0000-4000-8000-000000000002",
    name: "Huile de palme rouge artisanale grand format",
    price: 875_000_000,
    cost_price: 900_000_000,
    stock_quantity: 18,
    min_stock_alert: 5,
    unit: "bidon",
    is_active: true,
    expiry_date: null,
    barcode: "610000000002",
    supplier_id: null,
    category_id: null,
    image_url: null,
    categories: { name: "Épicerie traditionnelle et produits locaux", color: null, icon: null },
  },
];

const widths = [320, 390, 768, 1024, 1440, 1920];

async function expectNoHorizontalOverflow(page: import("@playwright/test").Page) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

test("catalogue cards stay legible at mobile, tablet, and desktop widths", async ({ page }, testInfo) => {
  await openAdminPage(page, "/dashboard/products", false, products);

  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    const card = page.getByTestId(`catalog-product-card-${products[0].id}`);
    await expect(card).toBeVisible();
    await expect(page.getByText(products[0].name)).toBeVisible();
    await expectNoHorizontalOverflow(page);
    const dimensions = await card.evaluate((element) => ({
      width: element.clientWidth,
      contentWidth: element.scrollWidth,
    }));
    expect(dimensions.contentWidth).toBeLessThanOrEqual(dimensions.width + 1);

    await page.screenshot({
      path: testInfo.outputPath(`g20-storefront-catalogue-${width}-${testInfo.project.name}.png`),
      fullPage: true,
    });
  }
});

test("POS cards and a large GNF cart total stay usable across viewport widths", async ({ page }, testInfo) => {
  await openAdminPage(page, "/dashboard/pos", false, products);
  await page.getByRole("button", { name: "Vue grille" }).click();

  const firstProduct = page.getByTestId(`product-card-${products[0].id}`);
  await expect(firstProduct).toBeVisible();
  await firstProduct.click();

  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await expect(firstProduct).toBeVisible();
    await expectNoHorizontalOverflow(page);
    if (width < 1024) await expect(page.getByRole("button", { name: /panier/i })).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath(`g20-storefront-pos-${width}-${testInfo.project.name}.png`),
      fullPage: true,
    });
  }
});