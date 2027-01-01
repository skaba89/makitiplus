import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CONTACT_PHONES } from "@/lib/contact";

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? (entry.name === "test" ? [] : files(join(dir, entry.name))) : [join(dir, entry.name)]);

describe("coordonnées publiées", () => {
  it("aucune adresse sur makitiplus.com : le domaine appartient à un tiers", () => {
    const found = files("src").filter((file) => /\.(tsx?|json)$/.test(file) && /[\w.]+@makitiplus\.com/.test(readFileSync(file, "utf8")));
    expect(found).toEqual([]);
  });
  it("le lien compose bien le numéro affiché", () => {
    for (const { label, href } of CONTACT_PHONES) expect(href).toBe(`tel:${label.replace(/ /g, "")}`);
  });
});
