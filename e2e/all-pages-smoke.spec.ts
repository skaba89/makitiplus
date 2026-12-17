import { expect, test, type Page } from "@playwright/test";
import { openAdminPage } from "./fixtures/admin-ui";

// Parcours de toutes les pages avec un Supabase simulé (fixtures/admin-ui).
// Vérifie qu'aucune page ne plante, ne lève d'erreur JS, ne déborde
// horizontalement, et qu'elle expose un titre <h1>.
test.use({ serviceWorkers: "block" });

const PUBLIC_PAGES = [
  "/", "/auth", "/pricing", "/legal/cgu", "/legal/confidentialite", "/route-inexistante",
  "/auth?reset_token=jeton-de-test", "/unsubscribe/jeton-de-test-0000000000000000000000000",
];

const APP_PAGES = [
  "/dashboard", "/dashboard/pos", "/dashboard/products", "/dashboard/categories", "/dashboard/customers",
  "/dashboard/reminders", "/dashboard/suppliers", "/dashboard/purchase-orders", "/dashboard/expenses",
  "/dashboard/cash-closing", "/dashboard/returns", "/dashboard/transfers", "/dashboard/inventory-counts", "/dashboard/reports", "/dashboard/seller-activity",
  "/dashboard/commercial-alerts", "/dashboard/store-comparison", "/dashboard/stores", "/dashboard/users",
  "/dashboard/settings", "/dashboard/billing", "/dashboard/offline-sales", "/dashboard/offline-supervision",
  "/dashboard/sync-conflicts", "/dashboard/ai-assistant", "/diagnostic", "/diagnostic-stores", "/onboarding",
];

/** La caisse est un écran plein cadre sans titre de page. */
const WITHOUT_H1 = new Set(["/dashboard/pos"]);

async function spaNavigate(page: Page, path: string) {
  // Session gardée en mémoire par la fixture : navigation SPA, pas de rechargement.
  await page.evaluate((target) => {
    history.pushState({}, "", target);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, path);
}

async function checkPage(page: Page, path: string, errors: string[]) {
  await page.waitForTimeout(1200);
  const problems: string[] = [];
  if (await page.getByText(/Erreur sur cette page|Une erreur est survenue/).count()) problems.push("page en erreur");
  if (errors.length) problems.push(`erreurs JS : ${errors.join(" | ")}`);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (overflow > 1) problems.push(`débordement horizontal de ${overflow}px`);
  if (!WITHOUT_H1.has(path) && (await page.locator("h1").count()) === 0) problems.push("aucun <h1>");
  return problems.map((p) => `${path} : ${p}`);
}

test("toutes les pages s'affichent sans erreur ni débordement", async ({ page }) => {
  test.setTimeout(300_000);
  let errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message.slice(0, 160)));
  const problems: string[] = [];

  for (const path of PUBLIC_PAGES) {
    errors = [];
    await page.goto(path);
    problems.push(...(await checkPage(page, path, errors)));
  }

  await openAdminPage(page, "/dashboard", false);
  for (const path of APP_PAGES) {
    errors = [];
    await spaNavigate(page, path);
    problems.push(...(await checkPage(page, path, errors)));
  }

  expect(problems, problems.join("\n")).toEqual([]);
});
