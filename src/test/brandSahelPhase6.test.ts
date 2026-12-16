import { describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf-8");

describe("Phase 6 — marque et écrans publics Sahel Pro", () => {
  const mark = read("src/components/shared/BrandMark.tsx");

  it("la marque est un SVG inline aux couleurs des tokens, sans ressource externe", () => {
    expect(mark).toMatch(/<svg/);
    expect(mark).toMatch(/fill-primary/);
    expect(mark).toMatch(/fill-highlight/);
    expect(mark).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
    expect(mark).not.toMatch(/https?:\/\//);
    expect(mark).not.toMatch(/dangerouslySetInnerHTML/);
  });

  it.each([
    "src/components/landing/Header.tsx",
    "src/components/landing/Hero.tsx",
    "src/pages/Auth.tsx",
    "src/components/ProtectedRoute.tsx",
  ])("%s utilise la marque partagée au lieu d'un « M » en dur", (file) => {
    const src = read(file);
    expect(src).toMatch(/Brand(Mark|Logo)/);
    expect(src).not.toMatch(/>M<\/(span|div)>/);
  });

  it("l'onboarding affiche les prix dans la devise locale, pas en euros codés en dur", () => {
    const src = read("src/pages/Onboarding.tsx");
    expect(src).toMatch(/formatConvertedPrice\(plan\.price_monthly,\s*plan\.currency\)/);
    expect(src).not.toMatch(/\}€/);
  });

  it.each(["src/pages/Onboarding.tsx", "src/pages/Unsubscribe.tsx"])("%s expose un titre <h1>", (file) => {
    expect(read(file)).toMatch(/<h1\b/);
  });
});

describe("cn() — tailles de texte Sahel Pro", () => {
  it("garde text-micro quand une couleur de texte suit", async () => {
    const { cn } = await import("@/lib/utils");
    expect(cn("text-micro", "text-muted-foreground")).toBe("text-micro text-muted-foreground");
    expect(cn("text-fine text-primary")).toBe("text-fine text-primary");
    expect(cn("text-sm", "text-micro")).toBe("text-micro");
  });
});
