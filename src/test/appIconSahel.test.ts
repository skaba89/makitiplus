import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");
const pub = (p: string) => resolve(root, "public", p.replace(/^\//, ""));

/** Width and height from a PNG's IHDR chunk. */
const pngSize = (file: string) => {
  const b = readFileSync(file);
  expect(b.subarray(1, 4).toString("ascii")).toBe("PNG");
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
};

describe("app icon (Sahel Pro mark)", () => {
  const manifest = JSON.parse(readFileSync(pub("manifest.webmanifest"), "utf-8")) as {
    theme_color: string;
    icons: { src: string; sizes: string; purpose?: string }[];
  };

  it.each(manifest.icons.map((i) => [i.src, i.sizes] as const))("%s exists at %s", (src, sizes) => {
    const [w, h] = sizes.split("x").map(Number);
    expect(pngSize(pub(src))).toEqual({ w, h });
  });

  it("keeps the brand emerald as theme colour", () => {
    expect(manifest.theme_color.toLowerCase()).toBe("#047857");
  });

  it("serves a full-bleed 180px apple-touch-icon", () => {
    const html = readFileSync(resolve(root, "index.html"), "utf-8");
    expect(html).toContain('<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />');
    expect(pngSize(pub("apple-touch-icon.png"))).toEqual({ w: 180, h: 180 });
  });

  it("ships a multi-size favicon.ico (16, 32, 48)", () => {
    expect(existsSync(pub("favicon.ico"))).toBe(true);
    const b = readFileSync(pub("favicon.ico"));
    expect(b.readUInt16LE(2)).toBe(1);
    const count = b.readUInt16LE(4);
    const sizes = Array.from({ length: count }, (_, i) => b[6 + i * 16]);
    expect(sizes).toEqual([16, 32, 48]);
  });
});
