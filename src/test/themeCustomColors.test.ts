import { describe, expect, it } from "vitest";
import { isCustomThemeColor, readableThemeForeground, sidebarAccentFor } from "@/lib/themeContrast";

describe("store theme colors", () => {
  it("treats database and legacy defaults as not customized", () => {
    expect(isCustomThemeColor("primary", "16 80% 50%")).toBe(false);
    expect(isCustomThemeColor("primary", " 161  94% 24% ")).toBe(false);
    expect(isCustomThemeColor("secondary", "38 60% 92%")).toBe(false);
    expect(isCustomThemeColor("accent", "40 49% 84%")).toBe(false);
    expect(isCustomThemeColor("success", "152 60% 42%")).toBe(false);
    expect(isCustomThemeColor("primary", null)).toBe(false);
    expect(isCustomThemeColor("primary", "")).toBe(false);
  });

  it("keeps real store branding (templates and picked colors) as an override", () => {
    expect(isCustomThemeColor("primary", "16 70% 40%")).toBe(true); // modèle Terracotta
    expect(isCustomThemeColor("primary", "90 40% 40%")).toBe(true);
  });

  it("lightens the brand color on the always-dark sidebar so labels stay readable", () => {
    expect(sidebarAccentFor("161 94% 24%")).toBe("161 70% 64%");
    expect(sidebarAccentFor("200 50% 80%")).toBe("200 50% 80%");
    expect(readableThemeForeground(sidebarAccentFor("16 70% 40%"))).toBe("0 0% 0%");
    expect(sidebarAccentFor("not a color")).toBe("not a color");
  });
});
