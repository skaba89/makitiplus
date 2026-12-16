import { describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";
import frKpis from "@/i18n/locales/fr/kpis.json";
import enKpis from "@/i18n/locales/en/kpis.json";
import frOnboarding from "@/i18n/locales/fr/onboarding.json";
import enOnboarding from "@/i18n/locales/en/onboarding.json";

/** Phase 7 : textes des cartes KPI et de l'onboarding traduits (fr/en). */
const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf-8");
const get = (obj: unknown, key: string) =>
  key.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), obj);
/** Une clé plurielle (« x ») existe si « x_one » / « x_other » existe. */
const has = (obj: unknown, key: string) => get(obj, key) !== undefined || get(obj, `${key}_other`) !== undefined;
const keysOf = (src: string) => [...src.matchAll(/\bt\(\s*["']([a-zA-Z0-9_.]+)["']/g)].map((m) => m[1]);

const cases = [
  { file: "src/components/reports/EnhancedDashboardStats.tsx", fr: frKpis, en: enKpis },
  { file: "src/components/products/ProductKpisCard.tsx", fr: frKpis, en: enKpis },
  { file: "src/components/reports/SellerKpisCard.tsx", fr: frKpis, en: enKpis },
  { file: "src/pages/Onboarding.tsx", fr: frOnboarding, en: enOnboarding },
];

describe("i18n phase 7 — cartes KPI et onboarding", () => {
  it.each(cases)("$file : chaque clé t() existe en fr et en en", ({ file, fr, en }) => {
    const keys = keysOf(read(file));
    expect(keys.length).toBeGreaterThan(5);
    for (const key of keys) {
      expect(has(fr, key), `fr manquante : ${key}`).toBe(true);
      expect(has(en, key), `en manquante : ${key}`).toBe(true);
    }
  });

  it.each(cases)("$file : plus de libellé de période ni de texte français codé en dur", ({ file }) => {
    const src = read(file);
    expect(src).not.toMatch(/PERIOD_LABELS/);
    expect(src).not.toMatch(/>\s*(Chargement\.\.\.|Produit|Vendeur|Choisir mon plan|Retour)\s*</);
    expect(src).not.toMatch(/"Aujourd'hui"|"Cette semaine"/);
  });

  it("les périodes sont traduites dans les deux langues", () => {
    for (const p of ["day", "week", "month", "quarter", "year"]) {
      expect(get(frKpis, `periods.${p}`)).toBeTruthy();
      expect(get(enKpis, `periods.${p}`)).toBeTruthy();
    }
  });

  it("le texte riche de confirmation passe par <Trans>, sans innerHTML", () => {
    const src = read("src/pages/Onboarding.tsx");
    expect(src).toMatch(/<Trans[\s\S]*i18nKey="confirm\.body"/);
    expect(src).not.toMatch(/dangerouslySetInnerHTML/);
  });
});
