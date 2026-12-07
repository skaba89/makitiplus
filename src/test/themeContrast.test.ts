import { describe, it, expect } from "vitest";
import { readableThemeForeground } from "@/lib/themeContrast";
describe("readable theme foreground", () => {
  it.each([
    ["0 0% 100%", "0 0% 0%"],
    ["0 0% 0%", "0 0% 100%"],
    ["43 90% 52%", "0 0% 0%"],
    ["160 28% 14%", "0 0% 100%"],
    ["16 82% 69%", "0 0% 0%"],
    ["invalid", "0 0% 100%"],
  ])("selects foreground for %s", (color, expected) => {
    expect(readableThemeForeground(color)).toBe(expected);
  });
});
