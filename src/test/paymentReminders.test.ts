import { describe, expect, it, vi } from "vitest";
import fs from "fs";
import path from "path";
import frReminders from "@/i18n/locales/fr/reminders.json";
import enReminders from "@/i18n/locales/en/reminders.json";
import {
  dispatchExternalMessage,
  emptyReminderLedger,
  grantMessageConsent,
  preparePaymentReminder,
  renderReminderTemplate,
  saveMessageTemplate,
  unsubscribeByToken,
  type PrepareReminderInput,
  type ReminderLedger,
} from "@/lib/paymentReminders";

const TOKEN = "a".repeat(64);
const OTHER_TOKEN = "b".repeat(64);
const EMOJI = /\p{Extended_Pictographic}/u;

function flatten(obj: Record<string, unknown>, prefix = ""): string[] {
  return Object.entries(obj).flatMap(([key, value]) => {
    const full = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object" && !Array.isArray(value)) return flatten(value as Record<string, unknown>, full);
    return [full];
  });
}

function readKey(obj: Record<string, unknown>, keyPath: string): unknown {
  return keyPath.split(".").reduce<unknown>((acc, part) => {
    if (acc && typeof acc === "object") return (acc as Record<string, unknown>)[part];
    return undefined;
  }, obj);
}

function stringsOf(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (value && typeof value === "object") return Object.values(value).flatMap(stringsOf);
  return [];
}

function consentedLedger(): ReminderLedger {
  const withTemplate = saveMessageTemplate(emptyReminderLedger(), {
    id: "tpl-sms",
    channel: "sms",
    locale: "fr",
    body: "Bonjour {{customer_name}}, montant {{amount_minor}}, echeance {{due_date}}",
  });
  return grantMessageConsent(withTemplate, {
    customerId: "cust-1",
    channel: "sms",
    consentSource: "oral au comptoir",
    consentedAt: "2026-12-01T00:00:00.000Z",
    unsubscribeToken: TOKEN,
  });
}

const input: PrepareReminderInput = {
  customerId: "cust-1",
  channel: "sms",
  templateId: "tpl-sms",
  amountMinor: 15000,
  dueDate: "2026-12-20",
  createdAt: "2026-12-11T00:00:00.000Z",
  historyId: "hist-1",
};

describe("payment reminders — consent, dedup, unsubscribe", () => {
  it("refuses the reminder and keeps history empty when consent is missing", () => {
    const ledger = saveMessageTemplate(emptyReminderLedger(), {
      id: "tpl-sms",
      channel: "sms",
      locale: "fr",
      body: "Montant {{amount_minor}}",
    });
    const result = preparePaymentReminder(ledger, input);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("missing_consent");
    expect(result.ledger.history).toHaveLength(0);
  });

  it("queues one local reminder and rejects the same customer, template, due date, and amount", () => {
    const first = preparePaymentReminder(consentedLedger(), input);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.entry.status).toBe("queued_local");
    expect(first.entry.externalDispatch).toBe("disabled");
    expect(first.ledger.history).toHaveLength(1);

    const second = preparePaymentReminder(first.ledger, { ...input, historyId: "hist-2" });
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.reason).toBe("duplicate");
    expect(second.ledger.history).toHaveLength(1);
  });

  it("allows a different amount for the same customer and due date", () => {
    const first = preparePaymentReminder(consentedLedger(), input);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const second = preparePaymentReminder(first.ledger, { ...input, amountMinor: 16000, historyId: "hist-2" });
    expect(second.ok).toBe(true);
    if (second.ok) expect(second.ledger.history).toHaveLength(2);
  });

  it("stops further reminders after the unsubscribe token is used", () => {
    const ledger = consentedLedger();
    const stopped = unsubscribeByToken(ledger, TOKEN, "2026-12-11T12:00:00.000Z");
    expect(stopped.changed).toBe(true);
    expect(stopped.ledger.consents[0]?.unsubscribedAt).toBe("2026-12-11T12:00:00.000Z");

    const result = preparePaymentReminder(stopped.ledger, input);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("unsubscribed");
    expect(result.ledger.history).toHaveLength(0);
  });

  it("does not change consent for an unknown or short token", () => {
    const ledger = consentedLedger();
    expect(unsubscribeByToken(ledger, OTHER_TOKEN, "2026-12-11T12:00:00.000Z").changed).toBe(false);
    expect(unsubscribeByToken(ledger, "short", "2026-12-11T12:00:00.000Z").changed).toBe(false);
    expect(unsubscribeByToken(ledger, OTHER_TOKEN, "2026-12-11T12:00:00.000Z").ledger).toBe(ledger);
  });

  it("lets a new consent replace an unsubscribe", () => {
    const stopped = unsubscribeByToken(consentedLedger(), TOKEN, "2026-12-11T12:00:00.000Z").ledger;
    const renewed = grantMessageConsent(stopped, {
      customerId: "cust-1",
      channel: "sms",
      consentSource: "ecrit",
      consentedAt: "2026-12-12T00:00:00.000Z",
      unsubscribeToken: OTHER_TOKEN,
    });
    expect(renewed.consents).toHaveLength(1);
    expect(renewed.consents[0]?.unsubscribedAt).toBeNull();
    const result = preparePaymentReminder(renewed, input);
    expect(result.ok).toBe(true);
  });

  it.each([1.5, 0, -1, Number.NaN, Number.POSITIVE_INFINITY])("rejects non-integer amount %s", (amountMinor) => {
    const result = preparePaymentReminder(consentedLedger(), { ...input, amountMinor });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("invalid_amount");
    expect(result.ledger.history).toHaveLength(0);
  });

  it("rejects an emoji template", () => {
    expect(() =>
      saveMessageTemplate(emptyReminderLedger(), {
        id: "tpl-sms",
        channel: "sms",
        locale: "fr",
        body: "Bonjour 😀",
      }),
    ).toThrow(/invalid_template/);
  });

  it("renders integer amounts without calling a provider", () => {
    expect(renderReminderTemplate("Du {{amount_minor}}", { amount_minor: "15000" })).toBe("Du 15000");
  });
});

describe("external connectors stay closed", () => {
  const payload = { channel: "sms" as const, to: "+224600000000", body: "Montant 15000" };

  it("does not call the transport when the connector is missing, unauthorized, or only configured", () => {
    const transport = vi.fn();
    expect(dispatchExternalMessage({ config: undefined, payload, transport })).toEqual({
      dispatched: false,
      reason: "not_configured",
    });
    expect(
      dispatchExternalMessage({
        config: { channel: "sms", configured: true, explicitlyAuthorized: false },
        payload,
        transport,
      }),
    ).toEqual({ dispatched: false, reason: "not_authorized" });
    expect(
      dispatchExternalMessage({
        config: { channel: "sms", configured: false, explicitlyAuthorized: true },
        payload,
        transport,
      }),
    ).toEqual({ dispatched: false, reason: "not_configured" });
    expect(transport).not.toHaveBeenCalled();
  });

  it("does not send when authorized if no provider transport exists", () => {
    expect(
      dispatchExternalMessage({
        config: { channel: "sms", configured: true, explicitlyAuthorized: true },
        payload,
      }),
    ).toEqual({ dispatched: false, reason: "provider_not_wired" });
  });

  it("calls the transport only after both gates are open", () => {
    const transport = vi.fn();
    expect(
      dispatchExternalMessage({
        config: { channel: "sms", configured: true, explicitlyAuthorized: true },
        payload,
        transport,
      }),
    ).toEqual({ dispatched: true });
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport).toHaveBeenCalledWith(payload);
  });
});

describe("reminder copy", () => {
  it("keeps French and English keys aligned, filled, and without emoji", () => {
    expect(flatten(enReminders).sort()).toEqual(flatten(frReminders).sort());
    for (const value of [...stringsOf(frReminders), ...stringsOf(enReminders)]) {
      expect(value.length).toBeGreaterThan(0);
      expect(value).not.toMatch(EMOJI);
    }
  });

  it("resolves the reminder screen keys in both languages", () => {
    const files = ["src/pages/PaymentReminders.tsx", "src/pages/Unsubscribe.tsx", "src/components/dashboard/DashboardLayout.tsx", "src/components/dashboard/MobileBottomNav.tsx"];
    const keys = files.flatMap((file) => {
      const source = fs.readFileSync(path.join(process.cwd(), file), "utf8");
      if (!source.includes('useTranslation("reminders")')) return [];
      return Array.from(source.matchAll(/\bt\(\s*["']([a-zA-Z0-9_.]+)["']/g), (match) => match[1]);
    });
    expect(keys.length).toBeGreaterThan(10);
    for (const key of new Set(keys)) {
      expect(readKey(frReminders, key), key).toEqual(expect.any(String));
      expect(readKey(enReminders, key), key).toEqual(expect.any(String));
    }
  });
});
