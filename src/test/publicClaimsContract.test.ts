import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const dir = path.join(process.cwd(), "src/components/landing");
const sources = fs.readdirSync(dir).map((f) => [f, fs.readFileSync(path.join(dir, f), "utf8")] as const);

describe("public pages never carry invented or dead content", () => {
  it.each(sources)("%s has no dead link, invented figure, testimonial or placeholder contact", (_f, src) => {
    expect(src).not.toMatch(/href(=|: )"#"/);
    expect(src).not.toMatch(/2[ ,.]?500|99[.,]9|rating|Ils font confiance|24\/7/);
    expect(src).not.toMatch(/\+221|123 45 67|Flutterwave|jamais perdues|100% hors/);
  });

  it.each(sources)("%s has no button without an action", (_f, src) => {
    for (const tag of src.match(/<Button\b[^>]*>/g) ?? []) {
      expect(tag).toMatch(/asChild|onClick/);
    }
  });

  it("keeps text tokens at WCAG AA contrast on the page background", () => {
    const css = fs.readFileSync(path.join(process.cwd(), "src/index.css"), "utf8").split(".dark {")[0];
    const token = (name: string) => css.match(new RegExp("--" + name + ": (\\d+) (\\d+)% (\\d+)%"))!.slice(1).map(Number);
    const luminance = ([h, s, l]: number[]) => {
      const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
      const [r, g, b] = [0, 8, 4].map((n) => {
        const k = (n + h / 30) % 12;
        const c = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const background = luminance(token("background"));
    for (const name of ["primary", "success", "muted-foreground", "destructive", "foreground"]) {
      const ratio = (background + 0.05) / (luminance(token(name)) + 0.05);
      expect(ratio, name).toBeGreaterThanOrEqual(4.5);
    }
  });
});
