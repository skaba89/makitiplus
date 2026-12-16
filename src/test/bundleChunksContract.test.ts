import { describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";

/**
 * Régression : avec `manualChunks` en objet, Rollup rangeait clsx dans
 * `charts` (avec recharts) et l'assistant de préchargement de Vite dans `pdf`
 * (avec jspdf). Le point d'entrée importait alors ces deux groupes (~800 ko)
 * dès la page d'accueil, avant même la connexion.
 */
const config = fs.readFileSync(path.join(process.cwd(), "vite.config.ts"), "utf-8");

describe("découpage du bundle", () => {
  it("manualChunks est une fonction qui assigne les assistants internes de Vite au cœur", () => {
    expect(config).toMatch(/manualChunks: \(id: string\) =>/);
    expect(config).toMatch(/id\.startsWith\("\\0vite\/"\)[^\n]*return "vendor"/);
  });

  it("les petits utilitaires partagés ont leur propre groupe", () => {
    expect(config).toMatch(/utils: \["clsx", "tailwind-merge", "class-variance-authority"\]/);
  });

  it("recharts et jspdf restent isolés dans leurs groupes", () => {
    expect(config).toMatch(/charts: \["recharts"/);
    expect(config).toMatch(/pdf: \["jspdf"/);
  });
});
