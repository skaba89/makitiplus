interface BreakdownRow {
  key: string;
  label: string;
  amount: number;
}

/** Aged receivables for one organization. Labels are already translated. */
export function CreditReceivablesBreakdown({
  title,
  asOfLabel,
  totalLabel,
  total,
  rows,
  formatAmount,
}: {
  title: string;
  asOfLabel: string;
  totalLabel: string;
  total: number;
  rows: BreakdownRow[];
  formatAmount: (amount: number) => string;
}) {
  return (
    <section aria-labelledby="credit-receivables-title" className="rounded-xl border bg-card p-4 sm:p-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2 mb-4">
        <div>
          <h2 id="credit-receivables-title" className="text-base sm:text-lg font-semibold">{title}</h2>
          <p className="text-sm text-muted-foreground">{asOfLabel}</p>
        </div>
        <p className="text-lg font-bold tabular-nums">
          <span className="text-sm font-normal text-muted-foreground mr-2">{totalLabel}</span>
          {formatAmount(total)}
        </p>
      </div>
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-3">
        {rows.map((row) => (
          <div key={row.key} className="rounded-lg bg-muted/60 p-3 min-w-0">
            <dt className="text-xs text-muted-foreground">{row.label}</dt>
            <dd className="text-base font-semibold tabular-nums [overflow-wrap:anywhere]">{formatAmount(row.amount)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
