/** Payment reminders: consent, dedup, and a connector gate. No provider I/O. */

export const REMINDER_CHANNELS = ["sms", "whatsapp", "email"] as const;
export type ReminderChannel = (typeof REMINDER_CHANNELS)[number];
export type ReminderLocale = "fr" | "en";

export type ReminderRefusal =
  | "missing_consent"
  | "unsubscribed"
  | "duplicate"
  | "invalid_amount"
  | "invalid_template"
  | "invalid_channel"
  | "channel_mismatch"
  | "invalid_due_date";

const EMOJI = /\p{Extended_Pictographic}/u;

export function assertPositiveMinorAmount(amount: number): void {
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new RangeError("invalid_amount");
  }
}

export function assertDueDate(dueDate: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) throw new RangeError("invalid_due_date");
  const time = Date.parse(`${dueDate}T00:00:00.000Z`);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== dueDate) {
    throw new RangeError("invalid_due_date");
  }
}

export function reminderDedupKey(input: {
  customerId: string;
  channel: ReminderChannel;
  templateId: string;
  dueDate: string;
  amountMinor: number;
}): string {
  assertPositiveMinorAmount(input.amountMinor);
  assertDueDate(input.dueDate);
  if (!input.customerId.trim() || !input.templateId.trim()) throw new RangeError("invalid_template");
  return [input.customerId, input.channel, input.templateId, input.dueDate, String(input.amountMinor)].join("|");
}

export interface MessageConsent {
  customerId: string;
  channel: ReminderChannel;
  consentSource: string;
  consentedAt: string;
  unsubscribedAt: string | null;
  unsubscribeToken: string;
}

export interface ReminderTemplate {
  id: string;
  channel: ReminderChannel;
  locale: ReminderLocale;
  body: string;
}

export interface ReminderHistoryEntry {
  id: string;
  customerId: string;
  channel: ReminderChannel;
  templateId: string;
  amountMinor: number;
  dueDate: string;
  dedupKey: string;
  status: "queued_local";
  externalDispatch: "disabled" | "ready";
  createdAt: string;
}

export interface ConnectorConfig {
  channel: ReminderChannel;
  configured: boolean;
  explicitlyAuthorized: boolean;
}

export interface ReminderLedger {
  consents: MessageConsent[];
  templates: ReminderTemplate[];
  history: ReminderHistoryEntry[];
  connectors: ConnectorConfig[];
}

export function emptyReminderLedger(): ReminderLedger {
  return { consents: [], templates: [], history: [], connectors: [] };
}

export function isReminderChannel(value: string): value is ReminderChannel {
  return (REMINDER_CHANNELS as readonly string[]).includes(value);
}

export function grantMessageConsent(
  ledger: ReminderLedger,
  input: {
    customerId: string;
    channel: ReminderChannel;
    consentSource: string;
    consentedAt: string;
    unsubscribeToken: string;
  },
): ReminderLedger {
  const source = input.consentSource.trim();
  if (!input.customerId.trim() || !source || input.unsubscribeToken.length < 32) {
    throw new RangeError("invalid_consent");
  }
  if (EMOJI.test(source) || EMOJI.test(input.unsubscribeToken)) throw new RangeError("invalid_consent");
  const next: MessageConsent = {
    customerId: input.customerId,
    channel: input.channel,
    consentSource: source,
    consentedAt: input.consentedAt,
    unsubscribedAt: null,
    unsubscribeToken: input.unsubscribeToken,
  };
  return {
    ...ledger,
    consents: [
      ...ledger.consents.filter((row) => !(row.customerId === input.customerId && row.channel === input.channel)),
      next,
    ],
  };
}

/** Real unsubscribe: a matching token stamps unsubscribedAt. Unknown tokens change nothing. */
export function unsubscribeByToken(
  ledger: ReminderLedger,
  token: string,
  unsubscribedAt: string,
): { ledger: ReminderLedger; changed: boolean } {
  if (!token || token.length < 32) return { ledger, changed: false };
  let changed = false;
  const consents = ledger.consents.map((row) => {
    if (row.unsubscribeToken !== token || row.unsubscribedAt) return row;
    changed = true;
    return { ...row, unsubscribedAt };
  });
  return { ledger: changed ? { ...ledger, consents } : ledger, changed };
}

export function saveMessageTemplate(ledger: ReminderLedger, template: ReminderTemplate): ReminderLedger {
  const body = template.body.trim();
  if (!template.id.trim() || !body || body.length > 480 || EMOJI.test(body)) {
    throw new RangeError("invalid_template");
  }
  return {
    ...ledger,
    templates: [
      ...ledger.templates.filter((row) => !(row.channel === template.channel && row.locale === template.locale)),
      { ...template, body },
    ],
  };
}

export function renderReminderTemplate(body: string, vars: Record<string, string>): string {
  if (EMOJI.test(body)) throw new RangeError("invalid_template");
  const rendered = body.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_match, key: string) => {
    if (!Object.prototype.hasOwnProperty.call(vars, key)) throw new RangeError("invalid_template");
    if (EMOJI.test(vars[key])) throw new RangeError("invalid_template");
    return vars[key];
  });
  if (/\{\{/.test(rendered)) throw new RangeError("invalid_template");
  return rendered;
}

export function connectorDispatchDecision(
  config: ConnectorConfig | undefined,
): { enabled: false; reason: "not_configured" | "not_authorized" } | { enabled: true } {
  if (!config?.configured) return { enabled: false, reason: "not_configured" };
  if (!config.explicitlyAuthorized) return { enabled: false, reason: "not_authorized" };
  return { enabled: true };
}

export interface PrepareReminderInput {
  customerId: string;
  channel: ReminderChannel;
  templateId: string;
  amountMinor: number;
  dueDate: string;
  createdAt: string;
  historyId: string;
}

export type PrepareReminderResult =
  | { ok: true; ledger: ReminderLedger; entry: ReminderHistoryEntry }
  | { ok: false; reason: ReminderRefusal; ledger: ReminderLedger };

export function preparePaymentReminder(ledger: ReminderLedger, input: PrepareReminderInput): PrepareReminderResult {
  if (!isReminderChannel(input.channel)) return { ok: false, reason: "invalid_channel", ledger };
  try {
    assertPositiveMinorAmount(input.amountMinor);
  } catch {
    return { ok: false, reason: "invalid_amount", ledger };
  }
  try {
    assertDueDate(input.dueDate);
  } catch {
    return { ok: false, reason: "invalid_due_date", ledger };
  }

  const consent = ledger.consents.find((row) => row.customerId === input.customerId && row.channel === input.channel);
  if (!consent) return { ok: false, reason: "missing_consent", ledger };
  if (consent.unsubscribedAt) return { ok: false, reason: "unsubscribed", ledger };

  const template = ledger.templates.find((row) => row.id === input.templateId);
  if (!template || EMOJI.test(template.body)) return { ok: false, reason: "invalid_template", ledger };
  if (template.channel !== input.channel) return { ok: false, reason: "channel_mismatch", ledger };

  const dedupKey = reminderDedupKey({
    customerId: input.customerId,
    channel: input.channel,
    templateId: input.templateId,
    dueDate: input.dueDate,
    amountMinor: input.amountMinor,
  });
  if (ledger.history.some((row) => row.dedupKey === dedupKey)) {
    return { ok: false, reason: "duplicate", ledger };
  }

  const decision = connectorDispatchDecision(ledger.connectors.find((row) => row.channel === input.channel));
  const entry: ReminderHistoryEntry = {
    id: input.historyId,
    customerId: input.customerId,
    channel: input.channel,
    templateId: input.templateId,
    amountMinor: input.amountMinor,
    dueDate: input.dueDate,
    dedupKey,
    status: "queued_local",
    externalDispatch: decision.enabled ? "ready" : "disabled",
    createdAt: input.createdAt,
  };
  return { ok: true, entry, ledger: { ...ledger, history: [...ledger.history, entry] } };
}

export interface OutboundPayload {
  channel: ReminderChannel;
  to: string;
  body: string;
}

/**
 * External providers stay closed until the connector is both configured and
 * explicitly authorized. With no injected transport, even an open gate does
 * not send: this build has no SMS, WhatsApp, or email adapter.
 */
export function dispatchExternalMessage(input: {
  config: ConnectorConfig | undefined;
  payload: OutboundPayload;
  transport?: (payload: OutboundPayload) => void;
}): { dispatched: true } | { dispatched: false; reason: "not_configured" | "not_authorized" | "provider_not_wired" } {
  const decision = connectorDispatchDecision(input.config);
  if (!decision.enabled) return { dispatched: false, reason: decision.reason };
  if (!input.transport) return { dispatched: false, reason: "provider_not_wired" };
  input.transport(input.payload);
  return { dispatched: true };
}
