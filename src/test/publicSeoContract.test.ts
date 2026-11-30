import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8");

describe("public pages: accessibility and indexing", () => {
  it("never blocks pinch zoom (WCAG 1.4.4)", () => {
    expect(read("index.html")).not.toMatch(/user-scalable\s*=\s*no|maximum-scale/);
  });

  it("lists only public routes that exist", () => {
    const app = read("src/App.tsx");
    const urls = read("public/sitemap.xml").match(/https:\/\/makitiplus[^<]*/g) ?? [];
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) {
      const route = new URL(url).pathname;
      expect(app).toContain(`path="${route}"`);
      expect(route).not.toMatch(/^\/(dashboard|diagnostic|onboarding)/);
    }
  });

  it("declares the sitemap and disallows private areas for every robot", () => {
    const robots = read("public/robots.txt");
    expect(robots).toMatch(/^Sitemap: https:/m);
    const agents = robots.match(/^User-agent:/gm)?.length;
    expect(robots.match(/^Disallow: \/dashboard$/gm)?.length).toBe(agents);
  });
});
