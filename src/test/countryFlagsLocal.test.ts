import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { COUNTRIES } from "@/utils/currencies";

const root = resolve(__dirname, "../..");

describe("country flags are self-hosted", () => {
  it("CountryFlag no longer points at an external host", () => {
    const src = readFileSync(resolve(root, "src/components/ui/country-flag.tsx"), "utf-8");
    expect(src).not.toMatch(/https?:\/\//);
    expect(src).toContain("/flags/${code}.png");
  });

  it.each(COUNTRIES.map((c) => c.code.toLowerCase()))("has a small local flag for %s", (code) => {
    const file = resolve(root, "public/flags", `${code}.png`);
    expect(existsSync(file)).toBe(true);
    expect(statSync(file).size).toBeLessThan(4 * 1024);
  });
});
