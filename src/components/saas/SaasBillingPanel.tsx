/** Facturation automatique d'une organisation, réservée au super_admin (la base vérifie chaque appel). */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SaasInvoiceList } from "@/components/saas/SaasInvoiceList";
import { useDemo } from "@/contexts/DemoContext";
import { useToast } from "@/hooks/use-toast";
import {
  invoiceBalance, useBillingOverview, useLastBillingRun, useSaasBillingMutations, useSaasInvoices,
  type BillingAction, type InvoiceEntry, type SaasInvoice,
} from "@/hooks/useSaasBilling";
import type { Plan } from "@/hooks/useSubscription";
import { formatCalendarDate } from "@/lib/creditSchedule";
import { formatContractPrice, planDisplayName } from "@/lib/plans";

type Pending =
  | { type: "action"; action: BillingAction }
  | { type: "entry"; id: string; kind: InvoiceEntry["kind"]; invoice: SaasInvoice; reverses?: InvoiceEntry };

interface Props {
  organizationId: string;
  organizationName: string;
  plans: Plan[];
}

export function SaasBillingPanel({ organizationId, organizationName, plans }: Props) {
  const { t } = useTranslation("billing");
  const { toast } = useToast();
  const { blockMutation } = useDemo();
  const overview = useBillingOverview(true);
  const invoices = useSaasInvoices(organizationId);
  const lastRun = useLastBillingRun(true);
  const { action, entry, today } = useSaasBillingMutations();
  const [pending, setPending] = useState<Pending | null>(null);
  // Séparé de `pending` : le contenu reste affiché pendant la fermeture de la fenêtre.
  const [isOpen, setIsOpen] = useState(false);
  const [planId, setPlanId] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState("");
  const [reference, setReference] = useState("");

  // La base n'a pas encore la facturation : le panneau n'apparaît pas.
  if (!overview.data) return null;
  const account = overview.data.find((row) => row.organization_id === organizationId);
  // Sans passage récent, ni facture du mois suivant ni suspension.
  const stopped = !lastRun.data || Date.now() - Date.parse(lastRun.data.ran_at) > 26 * 3_600_000;
  const late = overview.data.filter((row) => row.state !== "ok" || row.overpaid_count > 0 || row.anomaly_count > 0);
  const ended = !!account?.service_end && account.service_end < today();
  const money = (value: number) => formatContractPrice(value, "GNF");
  const payable = plans.filter((plan) => plan.currency === "GNF" && plan.price_monthly > 0);
  const busy = action.isPending || entry.isPending;

  const open = (next: Pending) => {
    setPlanId("");
    setReference("");
    setDate(today());
    const balance = next.type === "entry" ? invoiceBalance(next.invoice) : null;
    setAmount(balance && next.type === "entry" && next.kind === "payment" && balance.due > balance.paid ? String(balance.due - balance.paid) : "");
    setPending(next);
    setIsOpen(true);
  };
  const openEntry = (kind: InvoiceEntry["kind"], invoice: SaasInvoice, reverses?: InvoiceEntry) =>
    open({ type: "entry", id: crypto.randomUUID(), kind, invoice, reverses });

  const needsPlan = pending?.type === "action" && (pending.action === "enroll" || pending.action === "change");
  const needsAmount = pending?.type === "entry" && (pending.kind === "payment" || pending.kind === "credit_note");
  const needsDate = pending?.type === "entry" && (pending.kind === "payment" || pending.kind === "reversal");
  const ready = (!needsPlan || !!planId) && (!needsAmount || /^\d{1,15}$/.test(amount)) && (!needsDate || !!date);

  const submit = async () => {
    if (!isOpen || !pending || !ready || busy || blockMutation(t("saas.title"))) return;
    try {
      let reactivated = false;
      if (pending.type === "action") {
        await action.mutateAsync({ organizationId, action: pending.action, planId: needsPlan ? planId : undefined });
      } else {
        const result = await entry.mutateAsync({
          id: pending.id,
          invoiceId: pending.invoice.id,
          kind: pending.kind,
          amount: needsAmount ? Number(amount) : undefined,
          entryDate: needsDate ? date : undefined,
          reverses: pending.reverses?.id,
          reference: reference.trim(),
        });
        reactivated = result.reactivated;
      }
      toast({ title: t(reactivated ? "saas.reactivated" : "saas.saved"), description: organizationName });
      setIsOpen(false);
    } catch (error) {
      toast({ title: t("saas.failed"), description: (error as { message?: string }).message, variant: "destructive" });
    }
  };

  const entryActions = (invoice: SaasInvoice) => {
    const { status } = invoiceBalance(invoice);
    const undone = new Set(invoice.saas_invoice_entries.map((e) => e.reverses));
    return (
      <div className="space-y-2">
        {invoice.saas_invoice_entries.length > 0 && (
          <ul className="space-y-1 text-xs text-muted-foreground">
            {invoice.saas_invoice_entries.map((line) => (
              <li key={line.id} className="flex flex-wrap items-center gap-2">
                <span>
                  {formatCalendarDate(line.entry_date)} · {t(`saas.entry.${line.kind}`)} · {money(Number(line.amount))}
                  {line.reference ? ` · ${line.reference}` : ""}
                </span>
                {line.kind !== "reversal" && !undone.has(line.id) && (
                  <Button variant="ghost" size="sm" onClick={() => openEntry("reversal", invoice, line)}>
                    {t("saas.entry.reversal")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => openEntry("payment", invoice)}>{t("saas.entry.payment")}</Button>
          <Button size="sm" variant="outline" onClick={() => openEntry("credit_note", invoice)}>{t("saas.entry.credit_note")}</Button>
          {status === "overpaid" && (
            <Button size="sm" variant="outline" onClick={() => openEntry("refund", invoice)}>{t("saas.entry.refund")}</Button>
          )}
        </div>
      </div>
    );
  };

  const pendingKey = pending ? (pending.type === "action" ? `action.${pending.action}` : `entry.${pending.kind}`) : "action.enroll";

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("saas.title")}</CardTitle>
        <CardDescription>{t("saas.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!lastRun.isLoading && (stopped || !!lastRun.data?.errors.length) && (
          <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive-soft p-3 text-sm">
            {stopped ? t("saas.runStopped") : t("saas.runErrors", { count: lastRun.data?.errors.length })}
          </p>
        )}
        {late.length > 0 && (
          <ul className="space-y-1 rounded-lg border p-3 text-sm" aria-label={t("saas.toFollow")}>
            {late.map((row) => (
              <li key={row.organization_id}>
                <span className="font-medium">{row.organization_name}</span>
                {row.state !== "ok" && ` · ${t(`saas.state.${row.state}`)} · ${t("saas.late", { days: row.overdue_days, amount: money(Number(row.unpaid_amount)) })}`}
                {row.overpaid_count > 0 && ` · ${t("saas.status.overpaid")}`}
                {row.anomaly_count > 0 && ` · ${t("saas.anomaly")}`}
              </li>
            ))}
          </ul>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{organizationName}</span>
          <Badge variant={account?.suspended_on ? "destructive" : "outline"}>
            {account ? t(account.suspended_on ? "saas.state.suspended" : ended ? "saas.ended" : "saas.enrolled", { plan: planDisplayName(account.plan_id) }) : t("saas.notEnrolled")}
          </Badge>
          {account?.next_plan_id && <span className="text-sm">{t("saas.nextPlan", { plan: planDisplayName(account.next_plan_id) })}</span>}
          {account?.service_end && <span className="text-sm">{t("saas.serviceEnd", { date: formatCalendarDate(account.service_end) })}</span>}
        </div>
        <div className="flex flex-wrap gap-2">
          {(!account || ended) && <Button disabled={stopped} onClick={() => open({ type: "action", action: "enroll" })}>{t("saas.action.enroll")}</Button>}
          {account && !account.service_end && !account.suspended_on && (
            <Button variant="outline" onClick={() => open({ type: "action", action: "change" })}>{t("saas.action.change")}</Button>
          )}
          {account && !account.service_end && (
            <Button variant="outline" onClick={() => open({ type: "action", action: "cancel" })}>{t("saas.action.cancel")}</Button>
          )}
          {account?.service_end && !ended && (
            <Button variant="outline" onClick={() => open({ type: "action", action: "resume" })}>{t("saas.action.resume")}</Button>
          )}
        </div>

        {invoices.data && (account || invoices.data.length > 0) && <SaasInvoiceList invoices={invoices.data} actions={entryActions} />}

        <Dialog open={isOpen} onOpenChange={(next) => !next && !busy && setIsOpen(false)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t(`saas.${pendingKey}`)}</DialogTitle>
              <DialogDescription>{organizationName} — {t(`saas.help.${pendingKey}`)}</DialogDescription>
            </DialogHeader>
            {needsPlan && (
              <Select value={planId} onValueChange={setPlanId}>
                <SelectTrigger aria-label={t("saas.plan")}><SelectValue placeholder={t("saas.plan")} /></SelectTrigger>
                <SelectContent>
                  {payable.map((plan) => (
                    <SelectItem key={plan.id} value={plan.id}>{planDisplayName(plan.id)} — {money(plan.price_monthly)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {needsAmount && (
              <div className="space-y-1">
                <Label htmlFor="saas-amount">{t(pending.kind === "payment" ? "saas.received" : "saas.rightAmount")}</Label>
                <Input id="saas-amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} />
              </div>
            )}
            {needsDate && (
              <div className="space-y-1">
                <Label htmlFor="saas-date">{t("saas.date")}</Label>
                <Input id="saas-date" type="date" max={today()} value={date} onChange={(e) => setDate(e.target.value)} />
              </div>
            )}
            {pending?.type === "entry" && (
              <div className="space-y-1">
                <Label htmlFor="saas-reference">{t("saas.reference")}</Label>
                <Input id="saas-reference" maxLength={100} value={reference} onChange={(e) => setReference(e.target.value)} />
              </div>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => setIsOpen(false)} disabled={busy}>{t("saas.back")}</Button>
              <Button onClick={submit} disabled={!ready || busy}>{t("saas.confirm")}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}
