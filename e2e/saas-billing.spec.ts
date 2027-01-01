import { expect, test } from "@playwright/test";
import { openAdminPage } from "./fixtures/admin-ui";

// Le service worker contourne page.route() : voir inventory-counts.spec.ts.
test.use({ serviceWorkers: "block" });

// Écrans de facturation avec un serveur simulé. Les règles elles-mêmes sont
// vérifiées sur PostgreSQL par src/test/saasBilling*Server.test.ts.
const ORG = "20000000-0000-4000-8000-000000000001";
const PLAN = {
  id: "essentiel", name: "Essentiel", price_monthly: 195000, price_yearly: null, currency: "GNF", sort_order: 1,
  is_active: true, is_public: true, max_stores: 1, max_users: 3, max_products: 500, max_sales_per_month: null,
};
const invoice = (entries: unknown[] = []) => ({
  id: "50000000-0000-4000-8000-000000000001", organization_id: ORG, kind: "subscription", plan_id: "essentiel",
  period_start: "2027-03-01", period_end: "2027-03-31", due_date: "2027-03-01", amount: 195000, saas_invoice_entries: entries,
});

test("le super_admin active un client puis note son paiement", async ({ page }, info) => {
  let enrolled = false;
  const entries: Record<string, unknown>[] = [];
  const calls: Record<string, unknown>[] = [];
  await openAdminPage(page, "/dashboard/billing", false, [], {
    rest: ({ name, method, body, url }) => {
      const args = body as Record<string, unknown>;
      if (name === "user_roles") return { role: "super_admin" };
      if (name === "plans") return [PLAN];
      if (name === "organizations" && method === "GET" && url.searchParams.get("select")?.includes("owner_user_id")) {
        return [{ id: ORG, name: "Boutique Madina", owner_user_id: null, created_at: "2027-01-01T00:00:00Z" }];
      }
      if (name === "saas_billing_runs") return [{ ran_at: new Date().toISOString(), errors: [] }];
      if (name === "admin_saas_billing_overview") {
        return enrolled ? [{
          organization_id: ORG, organization_name: "Boutique Madina", plan_id: "essentiel", next_plan_id: null, service_end: null,
          suspended_on: null, state: "ok", overdue_days: 0, unpaid_count: 1, unpaid_amount: 195000, overpaid_count: 0, anomaly_count: 0,
        }] : [];
      }
      if (name === "saas_invoices") return enrolled ? [invoice(entries)] : [];
      if (name === "admin_saas_billing_action") {
        calls.push(args);
        enrolled = true;
        return { changed: true };
      }
      if (name === "admin_record_saas_entry") {
        calls.push(args);
        entries.push({ id: args.p_id, kind: args.p_kind, side: "paid", amount: args.p_amount, entry_date: args.p_entry_date, reverses: null, reference: args.p_reference });
        return { reactivated: false };
      }
      return undefined;
    },
  });

  await page.getByRole("button", { name: "Activer la facturation" }).click();
  await page.getByRole("combobox", { name: "Forfait" }).click();
  await page.getByRole("option", { name: /Essentiel/ }).click();
  await page.getByRole("button", { name: "Confirmer" }).click();
  await expect(page.getByText("Impayée", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Paiement reçu" }).click();
  await expect(page.getByLabel("Montant reçu (GNF)")).toHaveValue("195000");
  await page.getByLabel("Référence (facultatif)").fill("OM-123");
  await page.screenshot({ path: info.outputPath("g20-billing-paiement.png") });
  await page.getByRole("button", { name: "Confirmer" }).click();
  await expect(page.getByText("Payée", { exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("g20-billing-facture.png") });

  expect(calls).toMatchObject([
    { p_organization_id: ORG, p_action: "enroll", p_plan_id: "essentiel" },
    { p_kind: "payment", p_amount: 195000, p_reference: "OM-123" },
  ]);
});

test("une boutique suspendue voit pourquoi et retrouve sa facture", async ({ page }, info) => {
  await openAdminPage(page, "/dashboard", false, [], {
    rest: ({ name }) => {
      if (name === "is_my_organization_suspended") return true;
      if (name === "saas_invoices") return [invoice()];
      return undefined;
    },
  });
  await expect(page.getByText("Abonnement suspendu")).toBeVisible();
  await page.screenshot({ path: info.outputPath("g20-billing-bandeau.png") });
  await page.getByRole("link", { name: "Voir mes factures" }).click();
  await expect(page.getByText("Impayée", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Paiement reçu" })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("g20-billing-mes-factures.png"), fullPage: true });
});
