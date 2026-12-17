import { expect, test } from "@playwright/test";
import { openAdminPage } from "./fixtures/admin-ui";

// The PWA service worker routes Supabase REST GETs (NetworkFirst) once it
// controls the page, and requests it issues escape page.route(). This spec
// qualifies the transfer screen, not the PWA (see offline-cycle.spec.ts).
test.use({ serviceWorkers: "block" });

// R90-11 — parcours UI des transferts entre boutiques. Toutes les requêtes
// Supabase sont interceptées (fixture) : un petit serveur en mémoire applique
// les mêmes transitions que les RPC G10. Le comportement SQL lui-même est
// qualifié sur PostgreSQL réel par scripts/test-stock-transfer-gate.mjs (CI).

const STORE_A = "30000000-0000-4000-8000-00000000000a";
const STORE_B = "30000000-0000-4000-8000-00000000000b";
const store = (id: string, name: string, hq: boolean) => ({
  id, name, slug: name.toLowerCase().replace(/\s+/g, "-"), address: null, city: "Conakry", country: "GN", currency: "GNF",
  phone: null, is_active: true, is_headquarters: hq, category: null, metadata: {}, product_count: 2, sales_this_month: 0,
  created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z",
});

type Line = { product_id: string; product_name: string; quantity: number; quantity_received: number };
type Transfer = { id: string; transfer_number: string; status: string; from_store_id: string; to_store_id: string; notes: string | null; created_at: string; stock_transfer_items: Line[] };

test("créer, expédier puis réceptionner partiellement un transfert", async ({ page }) => {
  const transfers: Transfer[] = [];
  const calls: { name: string; body: unknown }[] = [];
  const catalog = [{ id: "p-riz", name: "Riz parfumé 25 kg", stock_quantity: 40, barcode: "6111000000011" }];

  await openAdminPage(page, "/dashboard", false, [], {
    rest: ({ name, method, body }) => {
      const args = (body ?? {}) as Record<string, unknown>;
      if (name === "get_organization_stores") return [store(STORE_A, "Madina", true), store(STORE_B, "Kaloum", false)];
      if (name === "stock_transfers" && method === "GET") return transfers;
      if (name === "products" && method === "GET") return catalog;
      if (name === "create_stock_transfer") {
        calls.push({ name, body });
        const items = args.p_items as { product_id: string; quantity: string }[];
        const id = `t-${transfers.length + 1}`;
        transfers.unshift({
          id, transfer_number: `TRF-2026-000${transfers.length + 1}`, status: "draft",
          from_store_id: String(args.p_from_store_id), to_store_id: String(args.p_to_store_id), notes: (args.p_notes as string) ?? null,
          created_at: "2026-12-17T09:00:00Z",
          stock_transfer_items: items.map((i) => ({ product_id: i.product_id, product_name: catalog.find((p) => p.id === i.product_id)!.name, quantity: Number(i.quantity), quantity_received: 0 })),
        });
        return id;
      }
      const t = transfers.find((x) => x.id === args.p_transfer_id);
      if (name === "send_stock_transfer" && t) { calls.push({ name, body }); t.status = "shipped"; return null; }
      if (name === "receive_stock_transfer" && t) {
        calls.push({ name, body });
        for (const r of args.p_received_items as { product_id: string; quantity_received: string }[]) {
          t.stock_transfer_items.find((l) => l.product_id === r.product_id)!.quantity_received = Number(r.quantity_received);
        }
        t.status = t.stock_transfer_items.every((l) => l.quantity_received >= l.quantity) ? "complete_receipt" : "partial_receipt";
        return null;
      }
      return undefined;
    },
  });

  await page.evaluate(() => { history.pushState({}, "", "/dashboard/transfers"); window.dispatchEvent(new PopStateEvent("popstate")); });
  await expect(page.getByRole("heading", { level: 1, name: "Transferts entre boutiques" })).toBeVisible();
  await expect(page.getByText("Aucun transfert")).toBeVisible();

  // Création : départ Madina → arrivée Kaloum, 12 sacs.
  await page.getByTestId("transfer-new").click();
  const dialog = page.getByTestId("transfer-create-dialog");
  await dialog.getByLabel("Boutique de départ").click();
  await page.getByRole("option", { name: "Madina" }).click();
  await dialog.getByLabel("Boutique d'arrivée").click();
  await page.getByRole("option", { name: "Kaloum" }).click();
  await dialog.getByLabel("Ajouter un produit").fill("riz");
  await dialog.getByRole("button", { name: /Riz parfumé 25 kg/ }).click();
  // Garde client : plus que le stock de départ → message, aucun appel serveur.
  await dialog.getByLabel("Quantité de Riz parfumé 25 kg").fill("41");
  await dialog.getByTestId("transfer-create-submit").click();
  await expect(dialog.getByRole("alert")).toContainText("seulement 40 en stock");
  expect(calls).toHaveLength(0);
  await dialog.getByLabel("Quantité de Riz parfumé 25 kg").fill("12");
  await dialog.getByTestId("transfer-create-submit").click();
  await expect(dialog).toBeHidden();
  expect(calls[0]).toEqual({ name: "create_stock_transfer", body: {
    p_from_store_id: STORE_A, p_to_store_id: STORE_B, p_items: [{ product_id: "p-riz", quantity: "12" }], p_notes: null,
  } });

  const card = page.getByTestId("transfer-card").first();
  await expect(card).toContainText("Brouillon");
  await expect(card).toContainText("Madina");
  await expect(card).toContainText("Kaloum");

  // Expédition (confirmation explicite).
  await card.getByRole("button", { name: "Expédier" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Expédier" }).click();
  await expect(card).toContainText("Expédié");

  // Réception partielle : 8 sur 12 (total cumulé).
  await card.getByRole("button", { name: "Réceptionner" }).click();
  const receive = page.getByTestId("transfer-receive-dialog");
  await receive.getByLabel("Total reçu pour Riz parfumé 25 kg").fill("8");
  await receive.getByTestId("transfer-receive-submit").click();
  await expect(receive).toBeHidden();
  expect(calls.at(-1)).toEqual({ name: "receive_stock_transfer", body: { p_transfer_id: "t-1", p_received_items: [{ product_id: "p-riz", quantity_received: "8" }] } });
  await expect(card).toContainText("Réception partielle");
  await expect(card).toContainText("8 / 12");
  await expect(card).toContainText("4 en attente");

  // Reprise : renvoyer 8 ne fait aucun appel (le serveur refuserait 23505).
  await card.getByRole("button", { name: "Réceptionner" }).click();
  await receive.getByLabel("Total reçu pour Riz parfumé 25 kg").fill("8");
  await receive.getByTestId("transfer-receive-submit").click();
  await expect(receive.getByRole("alert")).toContainText("Aucune quantité nouvelle");
  expect(calls.filter((c) => c.name === "receive_stock_transfer")).toHaveLength(1);
});
