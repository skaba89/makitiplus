import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import frStoreComparison from "@/i18n/locales/fr/storeComparison.json";
import enStoreComparison from "@/i18n/locales/en/storeComparison.json";

function flattenKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  return Object.entries(obj).flatMap(([key, value]) => {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return flattenKeys(value as Record<string, unknown>, fullKey);
    }
    return [fullKey];
  });
}

function getByPath(obj: Record<string, unknown>, keyPath: string): unknown {
  return keyPath.split(".").reduce<unknown>((acc, part) => {
    if (acc && typeof acc === "object") return (acc as Record<string, unknown>)[part];
    return undefined;
  }, obj);
}

const viewSrc = fs.readFileSync(
  path.join(process.cwd(), "src/components/stores/StoreComparisonView.tsx"),
  "utf8",
).replace(/\r\n/g, "\n");

const PLURALIZED_KEYS = new Set(["boutiqueCount", "saleCount", "expenseCount", "unreadable", "omitted"]);

describe("i18n store comparison — clés t() résolues en fr et en", () => {
  const usedKeys = Array.from(viewSrc.matchAll(/\bt\(["'`]([a-zA-Z0-9_.]+)["'`]/g))
    .map((match) => match[1])
    .filter((key) => !PLURALIZED_KEYS.has(key));

  it("utilise des libellés traduits", () => {
    expect(usedKeys.length).toBeGreaterThan(15);
  });

  it.each(Array.from(new Set(usedKeys)))("clé '%s' existe en français et en anglais", (key) => {
    expect(getByPath(frStoreComparison, key)).toEqual(expect.any(String));
    expect(getByPath(enStoreComparison, key)).toEqual(expect.any(String));
    expect(getByPath(frStoreComparison, key)).not.toBe("");
    expect(getByPath(enStoreComparison, key)).not.toBe("");
  });

  it("les formes plurielles existent des deux côtés", () => {
    for (const key of PLURALIZED_KEYS) {
      expect(getByPath(frStoreComparison, `${key}_one`)).toEqual(expect.any(String));
      expect(getByPath(frStoreComparison, `${key}_other`)).toEqual(expect.any(String));
      expect(getByPath(enStoreComparison, `${key}_one`)).toEqual(expect.any(String));
      expect(getByPath(enStoreComparison, `${key}_other`)).toEqual(expect.any(String));
    }
  });

  it("les fichiers fr et en ont les mêmes clés", () => {
    expect(flattenKeys(enStoreComparison).sort()).toEqual(flattenKeys(frStoreComparison).sort());
  });
});
