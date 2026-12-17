import { describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";
import { PAYMENT_LOGOS } from "@/components/shared/payment-methods";

/** Logos des opérateurs : fichiers locaux (CSP, hors connexion), documentés. */
describe("logos des moyens de paiement", () => {
  const entries = Object.entries(PAYMENT_LOGOS);

  it("couvre les opérateurs Mobile Money", () => {
    expect(Object.keys(PAYMENT_LOGOS).sort()).toEqual(["moov_money", "mpesa", "mtn_money", "orange_money", "wave"]);
  });

  it.each(entries)("%s : fichier local présent dans public/, jamais une URL externe", (_key, src) => {
    expect(src).toMatch(/^\/payment-logos\/[a-z_]+\.png$/);
    const file = path.join(process.cwd(), "public", src!);
    expect(fs.existsSync(file)).toBe(true);
    expect(fs.statSync(file).size).toBeLessThan(20_000);
  });

  it("chaque logo a sa source documentée", () => {
    const sources = fs.readFileSync(path.join(process.cwd(), "public/payment-logos/SOURCES.md"), "utf-8");
    for (const [, src] of entries) expect(sources).toContain(path.basename(src!));
  });
});
