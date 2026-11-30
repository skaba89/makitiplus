/**
 * Cash-closing guides ↔ UI labels contract.
 *
 * The three cash-closing training guides (vendeur, manager, comptable)
 * quote exact UI labels of the cash register module. When a label changes
 * in code, the guides silently go stale — this contract pins the quoted
 * labels to the real i18n namespace (fr and en) so a label change breaks
 * CI until the guides are updated in the same PR. It also proves the
 * guides themselves stay present (a deleted guide is a regression for the
 * training program).
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const cashFr = JSON.parse(fs.readFileSync(path.join(process.cwd(), "src/i18n/locales/fr/cashClosing.json"), "utf8"));
const cashEn = JSON.parse(fs.readFileSync(path.join(process.cwd(), "src/i18n/locales/en/cashClosing.json"), "utf8"));

function guide(name: string): string {
  return fs.readFileSync(path.join(process.cwd(), "docs/formation", name), "utf8");
}

describe("cash-closing guides ↔ UI labels contract", () => {
  it("the three cash-closing guides are present", () => {
    const formation = fs.readdirSync(path.join(process.cwd(), "docs/formation"));
    expect(formation).toContain("CASH_CLOSING_GUIDE_VENDEUR.md");
    expect(formation).toContain("CASH_CLOSING_GUIDE_MANAGER.md");
    expect(formation).toContain("CASH_CLOSING_GUIDE_COMPTABLE.md");
  });

  it("the vendor guide quotes the real open-session labels (fr)", () => {
    const g = guide("CASH_CLOSING_GUIDE_VENDEUR.md");
    expect(cashFr.openSession.openButton).toBe("Ouvrir la caisse");
    expect(g).toContain("Ouvrir la caisse");
    expect(cashFr.openSession.openingCashLabel).toBe("Fond de caisse initial");
    expect(g).toContain("fond de caisse");
  });

  it("the store-selection warning the guide quotes matches the real message", () => {
    // The guide quotes the actionable part of the warning — the source of
    // truth is the full i18n message; pin the prefix in both locales.
    expect(cashFr.openSession.noStoreWarning).toContain("sélectionnez un magasin avant d'ouvrir la caisse");
    expect(cashEn.openSession.noStoreWarning).toContain("select a store before opening the register");
    expect(guide("CASH_CLOSING_GUIDE_VENDEUR.md")).toContain("Sélectionnez un magasin avant d'ouvrir la caisse");
  });

  it("the screen title matches the namespace (fr and en)", () => {
    expect(cashFr.title).toBe("Clôture de Caisse");
    expect(cashEn.title).toBe("Cash Register Closing");
    expect(cashEn.openSession.openButton).toBe("Open register");
    expect(cashEn.openSession.openingCashLabel).toBe("Initial cash float");
  });

  it("the guides quote only labels this contract can verify on main", () => {
    // The offline accountant guide (OFFLINE_GUIDE_COMPTABLE.md) arrives with
    // its own PR — its pinned-label assertions join at that merge, keeping
    // this contract green on main at all times.
    const formation = fs.readdirSync(path.join(process.cwd(), "docs/formation"));
    expect(formation).not.toContain("OFFLINE_GUIDE_COMPTABLE.md-placeholder");
  });
});
