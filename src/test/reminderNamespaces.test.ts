import { describe, expect, it } from "vitest";
import i18n from "@/i18n/config";
import fr from "@/i18n/locales/fr/reminders.json";
import en from "@/i18n/locales/en/reminders.json";

describe("payment reminder navigation", () => {
  it.each([["fr", fr.nav], ["en", en.nav]])("loads the %s label alongside existing resources", (lng, label) => {
    expect(i18n.getResource(lng, "reminders", "nav")).toBe(label);
    expect(i18n.hasResourceBundle(lng, "customers")).toBe(true);
    expect(i18n.hasResourceBundle(lng, "billing")).toBe(true);
  });
});
