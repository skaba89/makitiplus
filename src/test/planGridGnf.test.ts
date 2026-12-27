import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { formatContractPrice, planAmountDue, planDisplayName, upgradePlansFor } from "@/lib/plans";

/** MKP-017 (#97) : une seule source de prix, la table `plans`, en GNF. */
const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf-8");
const digits = (s: string) => s.replace(/\D/g, "");

const essentiel = { id: "essentiel", sort_order: 2, price_monthly: 195000, price_yearly: 1950000, currency: "GNF" };
const croissance = { id: "croissance", sort_order: 3, price_monthly: 390000, price_yearly: 3900000, currency: "GNF" };
const enterprise = { id: "enterprise", sort_order: 4, price_monthly: 665000, price_yearly: 6650000, currency: "GNF" };
const grid = [essentiel, croissance, enterprise];

describe("Grille GNF — montants à encaisser", () => {
  it("calcule le montant dû selon la durée", () => {
    expect(planAmountDue(essentiel, "1_month")).toBe(195000);
    expect(planAmountDue(essentiel, "3_months")).toBe(585000);
    expect(planAmountDue(croissance, "6_months")).toBe(2340000);
    expect(planAmountDue(enterprise, "1_year")).toBe(6650000);
    expect(planAmountDue({ ...enterprise, price_yearly: null }, "1_year")).toBe(7980000);
    expect(planAmountDue(essentiel, "2_weeks")).toBeNull();
  });

  it("affiche le montant du contrat sans conversion", () => {
    expect(digits(formatContractPrice(195000, "GNF"))).toBe("195000");
    expect(formatContractPrice(5, "ZZZ")).toBe("5 ZZZ");
  });

  it("nomme tous les forfaits, et garde l'identifiant inconnu", () => {
    expect(planDisplayName("essentiel")).toBe("Essentiel");
    expect(planDisplayName("pilot_national")).toBe("Pilote National");
    expect(planDisplayName("autre")).toBe("autre");
  });
});

describe("Forfaits supérieurs proposés au paiement en ligne", () => {
  const ids = (planId: string | null) => upgradePlansFor(grid, planId).map((p) => p.id);
  it("propose tout à un essai, le reste à un abonné, rien au pilote ni à Enterprise", () => {
    expect(ids("starter")).toEqual(["essentiel", "croissance", "enterprise"]);
    expect(ids("essentiel")).toEqual(["croissance", "enterprise"]);
    expect(ids("croissance")).toEqual(["enterprise"]);
    expect(ids("enterprise")).toEqual([]);
    expect(ids("pilot_national")).toEqual([]);
    expect(upgradePlansFor(undefined, "starter")).toEqual([]);
  });
});

describe("Aucun prix d'abonnement en dur dans l'interface", () => {
  const files = execFileSync("git", ["ls-files", "src"], { encoding: "utf8" })
    .trim().split("\n").filter((f) => /\.(tsx?|json)$/.test(f) && !f.startsWith("src/test/") && fs.existsSync(f));
  it("anciens prix en euros et montants GNF absents de src/", () => {
    const euros = /39[.,]90|99[.,]90|399[.,]00|999[.,]00|EUR\/(mois|an)/;
    const gnf = /\b(195|390|665)[\s_.]?000\b/;
    // Diagnostic.tsx cite la migration « 195000 » (heure 19:50:00), pas un prix.
    const notAPrice = ["src/pages/Diagnostic.tsx"];
    expect(files.length).toBeGreaterThan(100);
    expect(files.filter((f) => euros.test(read(f)) || (gnf.test(read(f)) && !notAPrice.includes(f)))).toEqual([]);
  });
});

describe("CGU, migration et guide Stripe annoncent la même grille", () => {
  const cgu = read("docs/legal/CGU.md");
  const guide = read("scripts/STRIPE_DEPLOYMENT_GUIDE.sh");
  const sql = read("supabase/migrations/20261227100100_mkp017_grille_gnf.sql");
  it.each(grid)("$id", ({ price_monthly, price_yearly }) => {
    for (const amount of [price_monthly, price_yearly]) {
      const spaced = String(amount).replace(/\B(?=(\d{3})+$)/g, " ");
      expect(cgu).toContain(`${spaced} GNF`);
      expect(guide).toContain(`${spaced} GNF`);
      expect(sql).toMatch(new RegExp(`\\b${amount}\\b`));
    }
  });
});

describe("Stripe — un price ID donne un forfait de la table plans", () => {
  const src = read("supabase/functions/_shared/stripeApi.ts");
  it("retire le suffixe de période avant d'écrire subscriptions.plan_id", () => {
    expect(src).toContain("return plan.replace(/_(monthly|yearly)$/, '')");
  });
  it.each(["ESSENTIEL", "CROISSANCE", "ENTERPRISE"])("%s : prix mensuel et annuel, mêmes noms de secrets que le guide", (plan) => {
    const guide = read("scripts/STRIPE_DEPLOYMENT_GUIDE.sh");
    for (const period of ["MONTHLY", "YEARLY"]) {
      expect(src).toContain(`STRIPE_PRICE_ID_${plan}_${period}`);
      expect(guide).toContain(`STRIPE_PRICE_ID_${plan}_${period}=`);
    }
  });
});
