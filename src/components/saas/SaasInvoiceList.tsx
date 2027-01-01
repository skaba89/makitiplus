import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { invoiceBalance, type SaasInvoice } from "@/hooks/useSaasBilling";
import { formatCalendarDate } from "@/lib/creditSchedule";
import { formatContractPrice, planDisplayName } from "@/lib/plans";

const VARIANT = { paid: "secondary", unpaid: "destructive", overpaid: "outline" } as const;

export function SaasInvoiceList({ invoices, actions }: { invoices: SaasInvoice[]; actions?: (invoice: SaasInvoice) => ReactNode }) {
  const { t } = useTranslation("billing");
  const money = (value: number) => formatContractPrice(value, "GNF");
  if (invoices.length === 0) return <p className="text-sm text-muted-foreground">{t("saas.noInvoice")}</p>;
  return (
    <ul className="divide-y">
      {invoices.map((invoice) => {
        const { due, paid, status } = invoiceBalance(invoice);
        return (
          <li key={invoice.id} className="space-y-2 py-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">
                {planDisplayName(invoice.plan_id)} · {t(`saas.kind.${invoice.kind}`)}
              </span>
              <Badge variant={VARIANT[status]}>{t(`saas.status.${status}`)}</Badge>
            </div>
            <p className="text-muted-foreground">
              {t("saas.period", { start: formatCalendarDate(invoice.period_start), end: formatCalendarDate(invoice.period_end) })}
              {" · "}
              {t("saas.dueOn", { date: formatCalendarDate(invoice.due_date) })}
            </p>
            <p>{t("saas.amounts", { due: money(due), paid: money(paid) })}</p>
            {actions?.(invoice)}
          </li>
        );
      })}
    </ul>
  );
}
