import { describe, expect, it } from "vitest";
import fr from "@/i18n/locales/fr/staffLimits.json";
import en from "@/i18n/locales/en/staffLimits.json";
import { parseBasisPoints, parseIntegerAmount, parseSellerPin } from "@/lib/staffLimits";

function keys(value: unknown, prefix = ""): string[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [prefix];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
    keys(child, prefix ? `${prefix}.${key}` : key),
  );
}

describe("staff limit amounts", () => {
  it("accepts only whole amounts", () => {
    expect(parseIntegerAmount("1000")).toBe(1000);
    expect(parseIntegerAmount("0")).toBe(0);
    expect(parseIntegerAmount(" 42 ")).toBe(42);
    expect(parseIntegerAmount("10.5")).toBeNull();
    expect(parseIntegerAmount("10,5")).toBeNull();
    expect(parseIntegerAmount("-1")).toBeNull();
    expect(parseIntegerAmount("1e3")).toBeNull();
    expect(parseIntegerAmount("")).toBeNull();
  });

  it("caps basis points at 10000", () => {
    expect(parseBasisPoints("500")).toBe(500);
    expect(parseBasisPoints("10000")).toBe(10000);
    expect(parseBasisPoints("10001")).toBeNull();
    expect(parseBasisPoints("5.5")).toBeNull();
  });

  it("accepts a 4 to 6 digit PIN and nothing else", () => {
    expect(parseSellerPin("909173")).toBe("909173");
    expect(parseSellerPin("123")).toBeNull();
    expect(parseSellerPin("1234567")).toBeNull();
    expect(parseSellerPin("12a4")).toBeNull();
  });

  it("uses the same French and English keys", () => {
    expect(keys(fr).sort()).toEqual(keys(en).sort());
  });
});
