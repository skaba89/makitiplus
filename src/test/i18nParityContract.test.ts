/**
 * i18n fr/en parity contract.
 *
 * Every namespace must exist in both locales with the SAME flat key set:
 * a key present in French and missing in English renders a raw key on
 * screen for English users (and vice versa) — that is a seller-facing
 * regression, not a cosmetic issue. This contract also pins: no empty
 * value (an empty string breaks the screen where the label lives), and the
 * interpolation variables ({{count}}, {{amount}}, …) must exist on BOTH
 * sides, otherwise i18next renders the raw key at runtime.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const locales = path.join(process.cwd(), "src/i18n/locales");
const frDir = path.join(locales, "fr");
const enDir = path.join(locales, "en");

type Flat = Record<string, string>;

function flatten(obj: Record<string, unknown>, prefix = "", out: Flat = {}): Flat {
  for (const [key, value] of Object.entries(obj)) {
    const p = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "object" && value !== null) flatten(value as Record<string, unknown>, p, out);
    else out[p] = String(value);
  }
  return out;
}

function variables(s: string): string[] {
  return [...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();
}

const frNs = fs.readdirSync(frDir).filter((f) => f.endsWith(".json")).sort();
const enNs = fs.readdirSync(enDir).filter((f) => f.endsWith(".json")).sort();

describe("i18n fr/en parity contract", () => {
  it("every namespace exists in BOTH locales (same file list)", () => {
    expect(enNs).toEqual(frNs);
    expect(frNs.length).toBeGreaterThan(5);
  });

  it("each namespace has the same flat key set in fr and en", () => {
    for (const file of frNs) {
      const fr = flatten(JSON.parse(fs.readFileSync(path.join(frDir, file), "utf8")));
      const en = flatten(JSON.parse(fs.readFileSync(path.join(enDir, file), "utf8")));
      const frKeys = Object.keys(fr).sort();
      const enKeys = Object.keys(en).sort();
      const missingInEn = frKeys.filter((k) => !enKeys.includes(k));
      const missingInFr = enKeys.filter((k) => !frKeys.includes(k));
      expect(missingInEn, `keys present in fr but missing in en (${file}): ${missingInEn.join(", ")}`).toEqual([]);
      expect(missingInFr, `keys present in en but missing in fr (${file}): ${missingInFr.join(", ")}`).toEqual([]);
    }
  });

  it("no empty value anywhere (an empty label breaks its screen)", () => {
    for (const [dir, ns] of [[frDir, frNs], [enDir, enNs]] as const) {
      for (const file of ns) {
        const flat = flatten(JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")));
        const empty = Object.entries(flat).filter(([, v]) => v.trim() === "").map(([k]) => k);
        expect(empty, `empty values in ${dir}/${file}: ${empty.join(", ")}`).toEqual([]);
      }
    }
  });

  it("interpolation variables match on both sides (raw keys otherwise)", () => {
    for (const file of frNs) {
      const fr = flatten(JSON.parse(fs.readFileSync(path.join(frDir, file), "utf8")));
      const en = flatten(JSON.parse(fs.readFileSync(path.join(enDir, file), "utf8")));
      for (const [key, value] of Object.entries(fr)) {
        expect(variables(value), `fr variables of ${file}#${key}`).toEqual(variables(en[key]));
      }
    }
  });
});
