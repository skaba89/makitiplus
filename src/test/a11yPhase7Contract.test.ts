import { describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";

/**
 * Phase 7 — corrections issues de l'audit axe-core (WCAG 2.1 AA) sur toutes
 * les pages. Chaque contrôle doit avoir un nom accessible ; une zone qui
 * défile doit être atteignable au clavier.
 */
const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf-8");

describe("a11y phase 7", () => {
  it("le bouton de fermeture des toasts a un nom", () => {
    expect(read("src/components/ui/toast.tsx")).toMatch(/toast-close=""\s*\n\s*aria-label="Fermer"/);
  });

  it("les tableaux qui défilent sont atteignables au clavier", () => {
    expect(read("src/components/ui/table.tsx")).toMatch(/overflow-auto[^"]*" tabIndex=\{0\}/);
    for (const f of ["src/pages/OfflineSalesQueue.tsx", "src/pages/OfflineQueueSupervision.tsx"]) {
      expect(read(f)).toMatch(/overflow-x-auto[^"]*" tabIndex=\{0\}/);
    }
  });

  it("le choix de période des rapports n'est plus un faux jeu d'onglets", () => {
    const src = read("src/pages/Reports.tsx");
    expect(src).not.toMatch(/<TabsTrigger value="day"/);
    expect(src).toMatch(/<PeriodSegmented/);
  });

  it.each([
    ["src/components/ui/currency-display-selector.tsx", /aria-label=\{`Conversion de devise/],
    ["src/components/ui/currency-selector.tsx", /aria-label="Devise"/],
    ["src/pages/PurchaseOrders.tsx", /aria-label="Filtrer par statut"/],
    ["src/pages/Expenses.tsx", /aria-label="Filtrer par catégorie"/],
    ["src/pages/SellerActivity.tsx", /aria-label="Actualiser"/],
    ["src/pages/Billing.tsx", /aria-label="Copier l'adresse e-mail"/],
    ["src/pages/Settings.tsx", /aria-labelledby="nfc-label"/],
    ["src/pages/CashClosing.tsx", /<SelectTrigger id="filter-status">/],
  ])("%s : le contrôle a un nom accessible", (file, pattern) => {
    expect(read(file)).toMatch(pattern);
  });

  it("les barres de progression d'usage sont nommées", () => {
    expect(read("src/pages/Billing.tsx").match(/<Progress[^>]*aria-label=\{label\}|aria-label=\{label\}\s*\n\s*value=/g)?.length).toBe(2);
  });
});
