import { expect, test } from "@playwright/test";
import { openAdminPage } from "./fixtures/admin-ui";

// These tests mock Supabase through page.route. Blocking the production service
// worker keeps its API cache from bypassing the deterministic browser fixtures.
test.use({ serviceWorkers: "block" });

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

async function expectNoHorizontalOverflow(page: import("@playwright/test").Page, context: string) {
  await expect.poll(() => page.evaluate(() => {
    const root = document.documentElement;
    if (root.scrollWidth <= window.innerWidth) return true;
    const offenders = [...document.querySelectorAll("body *")]
      .map((element) => ({
        element: `${element.tagName.toLowerCase()}${typeof element.className === "string" && element.className ? `.${element.className.trim().replace(/\s+/g, ".")}` : ""}`,
        right: Math.round(element.getBoundingClientRect().right),
        width: Math.round(element.getBoundingClientRect().width),
      }))
      .filter((element) => element.right > window.innerWidth + 1)
      .slice(0, 5);
    return `scrollWidth=${root.scrollWidth}, viewport=${window.innerWidth}, offenders=${JSON.stringify(offenders)}`;
  }), { message: `Horizontal overflow on ${context}` }).toBe(true);
}

test("catalogue cards stay legible at mobile, tablet, and desktop widths", async ({ page }, testInfo) => {
  await openAdminPage(page, "/dashboard/products", false, products);

  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    const card = page.getByTestId(`catalog-product-card-${products[0].id}`);
    await expect(card).toBeVisible();
    await expect(page.getByText(products[0].name)).toBeVisible();
    await expectNoHorizontalOverflow(page, `catalogue ${width}px`);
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
  const productResponses: Array<{ method: string; url: string; status: number; rowCount?: number }> = [];
  await openAdminPage(page, "/dashboard/pos", false, products, {
    onProductResponse: (response) => productResponses.push(response),
  });
  await page.getByRole("button", { name: "Vue grille" }).click();

  const firstProduct = page.getByTestId(`product-card-${products[0].id}`);
  try {
    await expect(firstProduct).toBeVisible();
  } catch (error) {
    console.log("POS fixture diagnostics", JSON.stringify({
      productResponses,
      mainText: (await page.locator("#main-content").innerText()).slice(0, 1200),
    }));
    throw error;
  }
  await firstProduct.click();

  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await expect(firstProduct).toBeVisible();
    await expectNoHorizontalOverflow(page, `POS ${width}px`);
    if (width < 1024) await expect(page.getByRole("button", { name: /panier/i })).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath(`g20-storefront-pos-${width}-${testInfo.project.name}.png`),
      fullPage: true,
    });
  }
});

test("a temporary catalogue API failure is visible and can be retried", async ({ page }) => {
  const productResponses: Array<{ method: string; url: string; status: number }> = [];
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await openAdminPage(page, "/dashboard/products", false, products, {
    failFirstProductListRequests: 1,
    onProductResponse: (response) => productResponses.push(response),
  });

  const notice = page.getByTestId("products-load-error").getByRole("alert");
  await expect(notice).toBeVisible({ timeout: 20_000 });
  await expect(notice).toContainText(/données n'ont pas pu être chargées/i);
  await page.screenshot({ path: "test-results/g20-storefront-data-error.png", fullPage: true });
  await page.getByTestId("products-load-error").getByRole("button", { name: "Réessayer" }).click();
  try {
    await expect.poll(() => productResponses.some((response) =>
      response.status === 200
        && new URL(response.url).pathname.endsWith("/products")
        && new URL(response.url).searchParams.get("limit") === "20",
    )).toBe(true);
  } catch (error) {
    console.log("Catalogue response diagnostics", JSON.stringify({
      productResponses,
      queryEnabled: await page.getByTestId("products-load-error").getAttribute("data-query-enabled"),
      fetchStatus: await page.getByTestId("products-load-error").getAttribute("data-fetch-status"),
      retryOutcome: await page.getByTestId("products-load-error").getAttribute("data-retry-outcome"),
      pageErrors,
      alerts: await page.getByRole("alert").allTextContents(),
      mainText: (await page.locator("#main-content").innerText()).slice(0, 1200),
    }));
    throw error;
  }
  try {
    await expect(page.getByTestId(`catalog-product-card-${products[0].id}`)).toBeVisible();
  } catch (error) {
    console.log("Catalogue retry diagnostics", JSON.stringify({
      productResponses,
      alerts: await page.getByRole("alert").allTextContents(),
      mainText: (await page.locator("#main-content").innerText()).slice(0, 1200),
    }));
    throw error;
  }
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("failed report data is never displayed as zero and recovers after retry", async ({ page }) => {
  await openAdminPage(page, "/dashboard/reports", false, products, { failFirstReportsStatsRequests: 2 });

  const notice = page.getByRole("alert");
  await expect(notice).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("reports-total-sales")).toHaveCount(0);
  await page.screenshot({ path: "test-results/g20-page-reports-error.png", fullPage: true });
  await page.getByRole("button", { name: "Réessayer" }).click();
  await expect(page.getByTestId("reports-total-sales")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("core business pages render at phone, tablet, and desktop sizes", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await openAdminPage(page, "/dashboard", false, products);

  const pages = [
    ["dashboard", "/dashboard"],
    ["pos", "/dashboard/pos"],
    ["products", "/dashboard/products"],
    ["categories", "/dashboard/categories"],
    ["customers", "/dashboard/customers"],
    ["suppliers", "/dashboard/suppliers"],
    ["expenses", "/dashboard/expenses"],
    ["reports", "/dashboard/reports"],
    ["settings", "/dashboard/settings"],
  ] as const;
  const viewports = [390, 768, 1440];

  for (const [pageName, path] of pages) {
    await page.evaluate((target) => {
      history.pushState({}, "", target);
      window.dispatchEvent(new PopStateEvent("popstate"));
    }, path);
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.locator("#main-content")).toBeVisible();
    if (pageName === "pos") {
      await expect(page.getByRole("button", { name: "Vue grille" })).toBeVisible({ timeout: 20_000 });
    } else {
      await expect(page.locator("#main-content h1").first()).toBeVisible({ timeout: 20_000 });
    }

    for (const width of viewports) {
      await page.setViewportSize({ width, height: 900 });
      await expectNoHorizontalOverflow(page, `${pageName} ${width}px`);
      await page.screenshot({
        path: testInfo.outputPath(`g20-page-${pageName}-${width}-${testInfo.project.name}.png`),
        fullPage: true,
      });
    }
  }
});
