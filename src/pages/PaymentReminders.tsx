import { FormEvent, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { DashboardLayout } from "@/components/dashboard/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { useDemo } from "@/contexts/DemoContext";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { reportError } from "@/lib/sentry";
import i18n from "@/i18n/config";
import {
  REMINDER_CHANNELS,
  emptyReminderLedger,
  isReminderChannel,
  renderReminderTemplate,
  saveMessageTemplate,
  type ReminderChannel,
  type ReminderLocale,
} from "@/lib/paymentReminders";
import { assertMinorUnitsPerPoint } from "@/lib/loyaltyEarn";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ERROR_CODES = [
  "missing_consent",
  "unsubscribed",
  "duplicate",
  "invalid_amount",
  "invalid_template",
  "invalid_channel",
  "channel_mismatch",
  "invalid_due_date",
  "customer_unresolved",
  "forbidden",
  "not_configured",
  "not_authorized",
  "provider_not_wired",
  "invalid_consent",
] as const;

interface DeskConsent {
  id: string;
  customer_id: string;
  customer_name: string;
  channel: ReminderChannel;
  consent_source: string;
  unsubscribed_at: string | null;
  unsubscribe_path: string;
}

interface DeskTemplate {
  id: string;
  channel: ReminderChannel;
  locale: ReminderLocale;
  body: string;
}

interface DeskHistory {
  id: string;
  channel: ReminderChannel;
  amount_minor: number;
  due_date: string;
  external_dispatch: string;
  created_at: string;
}

interface DeskConnector {
  channel: ReminderChannel;
  configured: boolean;
  explicitly_authorized: boolean;
}

interface ReminderDesk {
  consents: DeskConsent[];
  templates: DeskTemplate[];
  history: DeskHistory[];
  connectors: DeskConnector[];
  loyalty: { enabled: boolean; minor_units_per_point: number };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function asLocale(value: unknown): ReminderLocale | null {
  return value === "fr" || value === "en" ? value : null;
}

function parseDesk(data: unknown): ReminderDesk {
  const root = asRecord(data);
  if (!root) throw new Error("invalid_template");
  const consents = Array.isArray(root.consents)
    ? root.consents.flatMap((row) => {
        const record = asRecord(row);
        if (!record || typeof record.id !== "string" || typeof record.channel !== "string" || !isReminderChannel(record.channel)) return [];
        return [{
          id: record.id,
          customer_id: String(record.customer_id ?? ""),
          customer_name: String(record.customer_name ?? ""),
          channel: record.channel,
          consent_source: String(record.consent_source ?? ""),
          unsubscribed_at: typeof record.unsubscribed_at === "string" ? record.unsubscribed_at : null,
          unsubscribe_path: typeof record.unsubscribe_path === "string" ? record.unsubscribe_path : "",
        }];
      })
    : [];
  const templates = Array.isArray(root.templates)
    ? root.templates.flatMap((row) => {
        const record = asRecord(row);
        if (!record || typeof record.id !== "string" || typeof record.channel !== "string" || !isReminderChannel(record.channel)) return [];
        const locale = asLocale(record.locale);
        if (!locale) return [];
        return [{ id: record.id, channel: record.channel, locale, body: String(record.body ?? "") }];
      })
    : [];
  const history = Array.isArray(root.history)
    ? root.history.flatMap((row) => {
        const record = asRecord(row);
        const amount = typeof record?.amount_minor === "number" ? record.amount_minor : Number(record?.amount_minor);
        if (!record || typeof record.id !== "string" || typeof record.channel !== "string" || !isReminderChannel(record.channel)) return [];
        if (!Number.isSafeInteger(amount)) return [];
        return [{
          id: record.id,
          channel: record.channel,
          amount_minor: amount,
          due_date: String(record.due_date ?? ""),
          external_dispatch: String(record.external_dispatch ?? "disabled"),
          created_at: String(record.created_at ?? ""),
        }];
      })
    : [];
  const connectors = REMINDER_CHANNELS.map((channel) => {
    const found = Array.isArray(root.connectors)
      ? root.connectors.map(asRecord).find((row) => row?.channel === channel)
      : undefined;
    return {
      channel,
      configured: found?.configured === true,
      explicitly_authorized: found?.explicitly_authorized === true,
    };
  });
  const loyalty = asRecord(root.loyalty);
  const rate = typeof loyalty?.minor_units_per_point === "number" ? loyalty.minor_units_per_point : 1000;
  return {
    consents,
    templates,
    history,
    connectors,
    loyalty: {
      enabled: loyalty?.enabled === true,
      minor_units_per_point: Number.isSafeInteger(rate) && rate >= 1 ? rate : 1000,
    },
  };
}

function parseMinor(raw: string): number {
  const trimmed = raw.trim();
  if (!/^[1-9]\d*$/.test(trimmed)) throw new RangeError("invalid_amount");
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value <= 0) throw new RangeError("invalid_amount");
  return value;
}

function optionalUuid(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (!UUID_RE.test(trimmed)) throw new RangeError("customer_unresolved");
  return trimmed;
}

export default function PaymentReminders() {
  const { t } = useTranslation("reminders");
  const { toast } = useToast();
  const { blockMutation } = useDemo();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [consentChannel, setConsentChannel] = useState<ReminderChannel>("sms");
  const [consentPhone, setConsentPhone] = useState("");
  const [consentId, setConsentId] = useState("");
  const [consentSource, setConsentSource] = useState("");
  const [templateChannel, setTemplateChannel] = useState<ReminderChannel>("sms");
  const [templateLocale, setTemplateLocale] = useState<ReminderLocale>("fr");
  const [templateBody, setTemplateBody] = useState("");
  const [queueChannel, setQueueChannel] = useState<ReminderChannel>("sms");
  const [queueTemplateId, setQueueTemplateId] = useState("");
  const [queueAmount, setQueueAmount] = useState("");
  const [queueDue, setQueueDue] = useState("");
  const [queuePhone, setQueuePhone] = useState("");
  const [queueCustomerId, setQueueCustomerId] = useState("");
  const [loyaltyEnabled, setLoyaltyEnabled] = useState(false);
  const [loyaltyRate, setLoyaltyRate] = useState("1000");
  const [connectorDraft, setConnectorDraft] = useState<Record<ReminderChannel, { configured: boolean; explicitly_authorized: boolean }>>({
    sms: { configured: false, explicitly_authorized: false },
    whatsapp: { configured: false, explicitly_authorized: false },
    email: { configured: false, explicitly_authorized: false },
  });

  const desk = useQuery({
    queryKey: ["payment-reminder-desk", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("list_payment_reminder_desk");
      if (error) throw error;
      return parseDesk(data);
    },
  });

  useEffect(() => {
    if (!desk.data) return;
    setLoyaltyEnabled(desk.data.loyalty.enabled);
    setLoyaltyRate(String(desk.data.loyalty.minor_units_per_point));
    setConnectorDraft({
      sms: desk.data.connectors.find((row) => row.channel === "sms") ?? { configured: false, explicitly_authorized: false },
      whatsapp: desk.data.connectors.find((row) => row.channel === "whatsapp") ?? { configured: false, explicitly_authorized: false },
      email: desk.data.connectors.find((row) => row.channel === "email") ?? { configured: false, explicitly_authorized: false },
    });
    setQueueTemplateId((current) => current || desk.data.templates.find((row) => row.channel === "sms")?.id || "");
  }, [desk.data]);

  const explain = (error: unknown) => {
    const raw = error instanceof Error ? error.message : String(error);
    const code = ERROR_CODES.find((item) => raw.includes(item));
    return code ? t(`errors.${code}`) : t("errors.generic");
  };

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["payment-reminder-desk"] });

  const fail = (error: unknown) => {
    toast({ variant: "destructive", title: t("title"), description: explain(error) });
    reportError(error instanceof Error ? error : new Error(String(error)));
  };

  const consentMutation = useMutation({
    mutationFn: async () => {
      const customerId = optionalUuid(consentId);
      const phone = consentPhone.trim();
      if (!customerId && !phone) throw new RangeError("customer_unresolved");
      const { error } = await supabase.rpc("grant_message_consent", {
        p_channel: consentChannel,
        p_consent_source: consentSource.trim(),
        p_customer_id: customerId,
        p_customer_phone: phone || undefined,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast({ title: t("states.saved") });
      invalidate();
    },
    onError: fail,
  });

  const templateMutation = useMutation({
    mutationFn: async () => {
      saveMessageTemplate(emptyReminderLedger(), {
        id: "draft",
        channel: templateChannel,
        locale: templateLocale,
        body: templateBody,
      });
      const { error } = await supabase.rpc("save_message_template", {
        p_channel: templateChannel,
        p_locale: templateLocale,
        p_body: templateBody,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast({ title: t("states.saved") });
      invalidate();
    },
    onError: fail,
  });

  const queueMutation = useMutation({
    mutationFn: async () => {
      const amount = parseMinor(queueAmount);
      const customerId = optionalUuid(queueCustomerId);
      const phone = queuePhone.trim();
      if (!customerId && !phone) throw new RangeError("customer_unresolved");
      if (!queueTemplateId) throw new RangeError("invalid_template");
      const { error } = await supabase.rpc("queue_payment_reminder", {
        p_channel: queueChannel,
        p_template_id: queueTemplateId,
        p_amount_minor: amount,
        p_due_date: queueDue,
        p_customer_id: customerId,
        p_customer_phone: phone || undefined,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast({ title: t("states.saved") });
      invalidate();
    },
    onError: fail,
  });

  const connectorMutation = useMutation({
    mutationFn: async (channel: ReminderChannel) => {
      const draft = connectorDraft[channel];
      const { error } = await supabase.rpc("set_message_connector_settings", {
        p_channel: channel,
        p_configured: draft.configured,
        p_explicitly_authorized: draft.explicitly_authorized,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast({ title: t("states.saved") });
      invalidate();
    },
    onError: fail,
  });

  // MKP-011 : valeur d'un point utilisé en remise à la caisse (vide = désactivé).
  const [pointValue, setPointValue] = useState("");
  const pointValueQuery = useQuery({
    queryKey: ["loyalty-point-value"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("loyalty_program_settings" as never)
        .select("point_value_minor")
        .maybeSingle();
      if (error) throw error;
      const value = (data as { point_value_minor?: unknown } | null)?.point_value_minor;
      return typeof value === "number" && Number.isSafeInteger(value) ? value : null;
    },
  });
  useEffect(() => {
    if (pointValueQuery.isSuccess) setPointValue(pointValueQuery.data === null ? "" : String(pointValueQuery.data));
  }, [pointValueQuery.isSuccess, pointValueQuery.data]);
  const pointValueMutation = useMutation({
    mutationFn: async () => {
      const value = pointValue.trim() === "" ? null : parseMinor(pointValue);
      if (value !== null && value > 1_000_000) throw new RangeError("invalid_amount");
      const { error } = await supabase.rpc("set_loyalty_point_value" as never, { p_point_value_minor: value } as never);
      if (error) throw error;
    },
    onSuccess: () => {
      toast({ title: t("states.saved") });
      void queryClient.invalidateQueries({ queryKey: ["loyalty-point-value"] });
    },
    onError: fail,
  });

  const loyaltyMutation = useMutation({
    mutationFn: async () => {
      const rate = parseMinor(loyaltyRate);
      assertMinorUnitsPerPoint(rate);
      const { error } = await supabase.rpc("set_loyalty_program", {
        p_enabled: loyaltyEnabled,
        p_minor_units_per_point: rate,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast({ title: t("states.saved") });
      invalidate();
    },
    onError: fail,
  });

  const dispatchMutation = useMutation({
    mutationFn: async (historyId: string) => {
      const { data, error } = await supabase.rpc("dispatch_payment_reminder", { p_history_id: historyId });
      if (error) throw error;
      const record = asRecord(data);
      const reason = typeof record?.reason === "string" ? record.reason : "provider_not_wired";
      return reason;
    },
    onSuccess: (reason) => {
      const known = ERROR_CODES.find((item) => item === reason);
      toast({ title: t("history.check"), description: known ? t(`errors.${known}`) : t("errors.provider_not_wired") });
    },
    onError: fail,
  });

  const submit = (event: FormEvent, action: () => void) => {
    event.preventDefault();
    if (blockMutation(t("title"))) return;
    action();
  };

  const locale = i18n.language.startsWith("en") ? "en-GB" : "fr-FR";
  const formatAmount = (amount: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(amount);
  let preview = "";
  try {
    preview = templateBody.trim()
      ? renderReminderTemplate(templateBody, { customer_name: "Awa Camara", amount_minor: "15000", due_date: "2026-12-20" })
      : "";
  } catch {
    preview = t("errors.invalid_template");
  }

  const channelOptions = REMINDER_CHANNELS.map((channel) => (
    <option key={channel} value={channel}>{t(`connectors.${channel}`)}</option>
  ));

  return (
    <DashboardLayout>
      <div className="space-y-4 sm:space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="page-title">{t("title")}</h1>
            <p className="text-muted-foreground">{t("intro")}</p>
          </div>
          <div className="flex gap-2">
            <Button type="button" variant={i18n.language.startsWith("en") ? "outline" : "default"} onClick={() => void i18n.changeLanguage("fr")}>{t("states.languageFr")}</Button>
            <Button type="button" variant={i18n.language.startsWith("en") ? "default" : "outline"} onClick={() => void i18n.changeLanguage("en")}>{t("states.languageEn")}</Button>
          </div>
        </div>

        {desk.isLoading && <p>{t("states.loading")}</p>}
        {desk.isError && <p className="text-destructive">{explain(desk.error)}</p>}

        <Card>
          <CardHeader><CardTitle>{t("connectors.title")}</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">{t("connectors.note")}</p>
            {REMINDER_CHANNELS.map((channel) => {
              const draft = connectorDraft[channel];
              const status = !draft.configured ? t("connectors.disabled") : !draft.explicitly_authorized ? t("connectors.notAuthorized") : t("connectors.ready");
              return (
                <form key={channel} className="grid gap-3 border-b pb-4 last:border-b-0 md:grid-cols-[1fr_auto]" onSubmit={(event) => submit(event, () => connectorMutation.mutate(channel))}>
                  <div>
                    <p className="font-medium">{t(`connectors.${channel}`)}</p>
                    <p className="text-sm text-muted-foreground">{status}</p>
                    <div className="mt-2 flex flex-wrap gap-4">
                      <div className="flex items-center gap-2">
                        <Switch id={`${channel}-configured`} checked={draft.configured} onCheckedChange={(checked) => setConnectorDraft((current) => ({ ...current, [channel]: { ...current[channel], configured: checked } }))} />
                        <Label htmlFor={`${channel}-configured`}>{t("connectors.configured")}</Label>
                      </div>
                      <div className="flex items-center gap-2">
                        <Switch id={`${channel}-authorized`} checked={draft.explicitly_authorized} onCheckedChange={(checked) => setConnectorDraft((current) => ({ ...current, [channel]: { ...current[channel], explicitly_authorized: checked } }))} />
                        <Label htmlFor={`${channel}-authorized`}>{t("connectors.authorized")}</Label>
                      </div>
                    </div>
                  </div>
                  <Button type="submit" variant="outline" disabled={connectorMutation.isPending}>{t("connectors.save")}</Button>
                </form>
              );
            })}
          </CardContent>
        </Card>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader><CardTitle>{t("templates.title")}</CardTitle></CardHeader>
            <CardContent>
              <form className="space-y-3" onSubmit={(event) => submit(event, () => templateMutation.mutate())}>
                <div className="space-y-2">
                  <Label htmlFor="template-channel">{t("templates.channel")}</Label>
                  <select id="template-channel" className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={templateChannel} onChange={(event) => setTemplateChannel(event.target.value as ReminderChannel)}>
                    {channelOptions}
                  </select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="template-locale">{t("templates.locale")}</Label>
                  <select id="template-locale" className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={templateLocale} onChange={(event) => setTemplateLocale(event.target.value as ReminderLocale)}>
                    <option value="fr">{t("states.languageFr")}</option>
                    <option value="en">{t("states.languageEn")}</option>
                  </select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="template-body">{t("templates.body")}</Label>
                  <Textarea id="template-body" value={templateBody} onChange={(event) => setTemplateBody(event.target.value)} placeholder={t("templates.placeholder")} />
                </div>
                <p className="text-sm text-muted-foreground">{t("templates.preview")}: {preview}</p>
                <Button type="submit" disabled={templateMutation.isPending}>{t("templates.save")}</Button>
              </form>
              <ul className="mt-4 space-y-2 text-sm">
                {desk.data?.templates.length ? desk.data.templates.map((template) => (
                  <li key={template.id}>{t(`connectors.${template.channel}`)} / {template.locale} — {template.body}</li>
                )) : <li>{t("templates.empty")}</li>}
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>{t("consent.title")}</CardTitle></CardHeader>
            <CardContent>
              <form className="space-y-3" onSubmit={(event) => submit(event, () => consentMutation.mutate())}>
                <p className="text-sm text-muted-foreground">{t("consent.either")}</p>
                <div className="space-y-2">
                  <Label htmlFor="consent-phone">{t("consent.phone")}</Label>
                  <Input id="consent-phone" value={consentPhone} onChange={(event) => setConsentPhone(event.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="consent-id">{t("consent.customerId")}</Label>
                  <Input id="consent-id" value={consentId} onChange={(event) => setConsentId(event.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="consent-channel">{t("templates.channel")}</Label>
                  <select id="consent-channel" className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={consentChannel} onChange={(event) => setConsentChannel(event.target.value as ReminderChannel)}>
                    {channelOptions}
                  </select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="consent-source">{t("consent.source")}</Label>
                  <Input id="consent-source" value={consentSource} onChange={(event) => setConsentSource(event.target.value)} />
                </div>
                <Button type="submit" disabled={consentMutation.isPending}>{t("consent.save")}</Button>
              </form>
              <ul className="mt-4 space-y-2 text-sm">
                {desk.data?.consents.length ? desk.data.consents.map((consent) => (
                  <li key={consent.id}>
                    {consent.customer_name} / {t(`connectors.${consent.channel}`)} / {consent.unsubscribed_at ? t("consent.stopped") : t("consent.active")}
                    {consent.unsubscribe_path ? <span className="block text-muted-foreground">{t("consent.link")}: {consent.unsubscribe_path}</span> : null}
                  </li>
                )) : <li>{t("consent.empty")}</li>}
              </ul>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader><CardTitle>{t("queue.title")}</CardTitle></CardHeader>
          <CardContent>
            <p className="mb-3 text-sm text-muted-foreground">{t("queue.hint")}</p>
            <form className="grid gap-3 md:grid-cols-2" onSubmit={(event) => submit(event, () => queueMutation.mutate())}>
              <div className="space-y-2">
                <Label htmlFor="queue-phone">{t("consent.phone")}</Label>
                <Input id="queue-phone" value={queuePhone} onChange={(event) => setQueuePhone(event.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="queue-customer">{t("consent.customerId")}</Label>
                <Input id="queue-customer" value={queueCustomerId} onChange={(event) => setQueueCustomerId(event.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="queue-channel">{t("templates.channel")}</Label>
                <select id="queue-channel" className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={queueChannel} onChange={(event) => setQueueChannel(event.target.value as ReminderChannel)}>
                  {channelOptions}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="queue-template">{t("queue.template")}</Label>
                <select id="queue-template" className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={queueTemplateId} onChange={(event) => setQueueTemplateId(event.target.value)}>
                  <option value="">{t("templates.empty")}</option>
                  {desk.data?.templates.filter((template) => template.channel === queueChannel).map((template) => (
                    <option key={template.id} value={template.id}>{template.locale}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="queue-amount">{t("queue.amount")}</Label>
                <Input id="queue-amount" inputMode="numeric" value={queueAmount} onChange={(event) => setQueueAmount(event.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="queue-due">{t("queue.due")}</Label>
                <Input id="queue-due" type="date" value={queueDue} onChange={(event) => setQueueDue(event.target.value)} />
              </div>
              <Button type="submit" disabled={queueMutation.isPending}>{t("queue.submit")}</Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>{t("history.title")}</CardTitle></CardHeader>
          <CardContent>
            {desk.data?.history.length ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("history.when")}</TableHead>
                    <TableHead>{t("history.channel")}</TableHead>
                    <TableHead>{t("history.amount")}</TableHead>
                    <TableHead>{t("history.due")}</TableHead>
                    <TableHead>{t("history.dispatch")}</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {desk.data.history.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell>{row.created_at.slice(0, 16).replace("T", " ")}</TableCell>
                      <TableCell>{t(`connectors.${row.channel}`)}</TableCell>
                      <TableCell>{formatAmount(row.amount_minor)}</TableCell>
                      <TableCell>{row.due_date}</TableCell>
                      <TableCell>{row.external_dispatch === "ready" ? t("connectors.ready") : t("connectors.disabled")}</TableCell>
                      <TableCell>
                        <Button type="button" variant="outline" onClick={() => { if (!blockMutation(t("history.check"))) dispatchMutation.mutate(row.id); }}>
                          {t("history.check")}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : <p>{t("history.empty")}</p>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>{t("loyalty.title")}</CardTitle></CardHeader>
          <CardContent>
            <p className="mb-3 text-sm text-muted-foreground">{t("loyalty.hint")}</p>
            <form className="grid gap-3 md:grid-cols-2" onSubmit={(event) => submit(event, () => loyaltyMutation.mutate())}>
              <div className="flex items-center gap-2">
                <Switch id="loyalty-enabled" checked={loyaltyEnabled} onCheckedChange={setLoyaltyEnabled} />
                <Label htmlFor="loyalty-enabled">{t("loyalty.enabled")}</Label>
              </div>
              <div className="space-y-2">
                <Label htmlFor="loyalty-rate">{t("loyalty.rate")}</Label>
                <Input id="loyalty-rate" inputMode="numeric" value={loyaltyRate} onChange={(event) => setLoyaltyRate(event.target.value)} />
              </div>
              <Button type="submit" disabled={loyaltyMutation.isPending}>{t("loyalty.save")}</Button>
            </form>
            <form
              className="mt-4 grid gap-3 border-t pt-4 md:grid-cols-2"
              onSubmit={(event) => submit(event, () => pointValueMutation.mutate())}
              data-testid="loyalty-point-value-form"
            >
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="loyalty-point-value">{t("loyalty.pointValue")}</Label>
                <Input
                  id="loyalty-point-value"
                  inputMode="numeric"
                  value={pointValue}
                  placeholder="—"
                  onChange={(event) => setPointValue(event.target.value)}
                />
                <p className="text-xs text-muted-foreground">{t("loyalty.pointValueHint")}</p>
              </div>
              <Button type="submit" disabled={pointValueMutation.isPending}>{t("loyalty.savePointValue")}</Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
}
