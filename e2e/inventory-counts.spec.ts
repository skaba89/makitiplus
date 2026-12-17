import { expect, test } from "@playwright/test";
import { openAdminPage } from "./fixtures/admin-ui";

// The PWA service worker routes Supabase REST GETs (NetworkFirst) once it
// controls the page, and requests it issues escape page.route(). This spec
// qualifies the inventory screen, not the PWA (see offline-cycle.spec.ts).
test.use({ serviceWorkers: "block" });

// R90-09 — parcours UI des inventaires tournants. Les requêtes Supabase sont
// interceptées (fixture) : un petit serveur en mémoire applique les mêmes
// règles que les RPC de la migration 20261218100000. Le comportement SQL
// (delta sur stock courant, isolation, rôles) est qualifié sur PostgreSQL
// réel par scripts/test-inventory-counts-real.mjs (CI).

const STORE = "30000000-0000-4000-8000-00000000000a";
const store = {
  id: STORE, name: "Madina", slug: "madina", address: null, city: "Conakry", country: "GN", currency: "GNF",
  phone: null, is_active: true, is_headquarters: true, category: null, metadata: {}, product_count: 2, sales_this_month: 0,
  created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z",
};

type Line = {
  count_id: string; product_id: string; product_name: string; barcode: string | null; unit_cost: number | null;
  snapshot_quantity: number; expected_quantity: number | null; counted_quantity: number | null; applied_delta: number | null;
};

test("ouvrir, compter au scanner, revoir les écarts puis clôturer un inventaire", async ({ page }) => {
  const counts: Record<string, unknown>[] = [];
  const lines: Line[] = [];
  const calls: { name: string; body: unknown }[] = [];
  const stock: Record<string, number> = { "p-riz": 10, "p-huile": 5 };

  await openAdminPage(page, "/dashboard", false, [], {
    rest: ({ name, method, body, url }) => {
      const args = (body ?? {}) as Record<string, unknown>;
      if (name === "get_organization_stores") return [store];
      if (name === "inventory_counts" && method === "GET") return counts;
      if (name === "inventory_count_lines" && method === "GET") {
        const id = url.searchParams.get("count_id")?.replace(/^eq\./, "");
        return lines.filter((l) => l.count_id === id);
      }
      if (name === "start_inventory_count") {
        calls.push({ name, body });
        counts.unshift({ id: "c-1", count_number: "INV-000001", store_id: STORE, scope: args.p_scope, blind: args.p_blind,
          status: "in_progress", note: args.p_note, created_at: "2026-12-18T08:00:00Z", completed_at: null,
          adjusted_lines: null, variance_quantity: null, variance_value: null });
        lines.push(
          { count_id: "c-1", product_id: "p-huile", product_name: "Huile 1 L", barcode: "222", unit_cost: 2000, snapshot_quantity: 5, expected_quantity: null, counted_quantity: null, applied_delta: null },
          { count_id: "c-1", product_id: "p-riz", product_name: "Riz parfumé 25 kg", barcode: "111", unit_cost: 1000, snapshot_quantity: 10, expected_quantity: null, counted_quantity: null, applied_delta: null },
        );
        return "c-1";
      }
      if (name === "record_inventory_count") {
        calls.push({ name, body });
        for (const r of args.p_lines as { product_id: string; counted_quantity: string | null }[]) {
          const l = lines.find((x) => x.product_id === r.product_id)!;
          l.counted_quantity = r.counted_quantity === null ? null : Number(r.counted_quantity);
          l.expected_quantity = r.counted_quantity === null ? null : stock[r.product_id];
        }
        return (args.p_lines as unknown[]).length;
      }
      if (name === "complete_inventory_count") {
        calls.push({ name, body });
        let adjusted = 0, qty = 0, value = 0;
        for (const l of lines) {
          if (l.counted_quantity === null) continue;
          const delta = l.counted_quantity - l.expected_quantity!;
          l.applied_delta = delta;
          if (delta !== 0) { adjusted++; qty += delta; value += delta * (l.unit_cost ?? 0); stock[l.product_id] += delta; }
        }
        Object.assign(counts[0], { status: "completed", completed_at: "2026-12-18T09:00:00Z", adjusted_lines: adjusted, variance_quantity: qty, variance_value: value });
        return { counted_lines: 1, zeroed_lines: 0, adjusted_lines: adjusted, variance_quantity: qty, variance_value: value };
      }
      return undefined;
    },
  });

  await page.evaluate(() => { history.pushState({}, "", "/dashboard/inventory-counts"); window.dispatchEvent(new PopStateEvent("popstate")); });
  await expect(page.getByRole("heading", { level: 1, name: "Inventaires" })).toBeVisible();
  await expect(page.getByText("Aucun inventaire")).toBeVisible();

  // Ouverture : complet, à l'aveugle.
  await page.getByTestId("inventory-new").click();
  const dialog = page.getByTestId("inventory-new-dialog");
  await dialog.getByLabel("Boutique", { exact: true }).click();
  await page.getByRole("option", { name: "Madina" }).click();
  await dialog.getByLabel("Comptage à l'aveugle").click();
  await dialog.getByTestId("inventory-start").click();
  await expect(dialog).toBeHidden();
  expect(calls[0]).toEqual({ name: "start_inventory_count", body: {
    p_store_id: STORE, p_scope: "full", p_product_ids: null, p_blind: true, p_note: null,
  } });

  const workspace = page.getByTestId("inventory-workspace");
  await expect(workspace).toContainText("INV-000001");
  await expect(workspace).toContainText("0 compté(s) sur 2");
  // À l'aveugle : le stock attendu n'est pas affiché pendant la saisie.
  await expect(workspace.getByTestId("inventory-lines")).not.toContainText("Attendu");

  // Scanner trois fois le riz (+1 par lecture), un code inconnu est signalé.
  const scan = workspace.getByTestId("inventory-scan");
  for (let i = 0; i < 3; i++) { await scan.fill("111"); await scan.press("Enter"); }
  await expect(workspace.getByLabel("Quantité comptée pour Riz parfumé 25 kg")).toHaveValue("3");
  await scan.fill("999"); await scan.press("Enter");
  await expect(workspace.getByRole("status").filter({ hasText: "absent de cet inventaire" })).toBeVisible();

  // Correction manuelle, saisie invalide bloquée sans appel serveur.
  await workspace.getByLabel("Quantité comptée pour Riz parfumé 25 kg").fill("8,5");
  await expect(workspace.getByRole("alert")).toContainText("Quantité invalide");
  await expect(workspace.getByTestId("inventory-save")).toBeDisabled();
  await workspace.getByLabel("Quantité comptée pour Riz parfumé 25 kg").fill("8");
  await expect(workspace.getByTestId("inventory-review")).toBeDisabled();
  await workspace.getByTestId("inventory-save").click();
  await expect(workspace).toContainText("1 compté(s) sur 2");
  expect(calls.at(-1)).toEqual({ name: "record_inventory_count", body: { p_count_id: "c-1", p_lines: [{ product_id: "p-riz", counted_quantity: "8" }] } });

  // Filtre : il reste l'huile à compter.
  await workspace.getByRole("button", { name: "Non comptés" }).click();
  await expect(workspace.getByTestId("inventory-line")).toHaveCount(1);
  await expect(workspace.getByTestId("inventory-line")).toContainText("Huile 1 L");

  // Revue : écart -2 riz valorisé, l'huile non comptée est conservée par défaut.
  await workspace.getByTestId("inventory-review").click();
  const review = page.getByTestId("inventory-review-dialog");
  await expect(review).toContainText("1 / 2");
  await expect(review).toContainText("-2");
  await expect(review.getByTestId("inventory-variance-value")).toContainText("2");
  await expect(review).toContainText("1 produit(s) non compté(s)");
  await review.getByTestId("inventory-complete").click();
  await expect(review).toBeHidden();
  expect(calls.at(-1)).toEqual({ name: "complete_inventory_count", body: { p_count_id: "c-1", p_uncounted: "keep" } });
  expect(stock).toEqual({ "p-riz": 8, "p-huile": 5 });

  const card = page.getByTestId("inventory-card").first();
  await expect(card).toContainText("Clôturé");
  await card.click();
  await expect(page.getByTestId("inventory-result")).toContainText("1 produit(s) ajusté(s) · écart -2 unité(s)");
});
