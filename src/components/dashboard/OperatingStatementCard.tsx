import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { OperatingStatement } from "@/lib/dashboardOperatingStatement";

export interface OperatingStatementLabels {
  title: string;
  currencyNote: string;
  revenue: string;
  costOfGoodsSold: string;
  grossMargin: string;
  operatingExpenses: string;
  operatingResult: string;
  cashIn: string;
  cashOut: string;
  customerReceivables: string;
  unavailable: string;
  costIncomplete: string;
  cashIncomplete: string;
  withheld: string;
  formula: string;
}

interface OperatingStatementCardProps {
  statement: OperatingStatement | null;
  withheld: boolean;
  formatAmount: (amount: number) => string;
  labels: OperatingStatementLabels;
}

function AmountLine({
  testId,
  label,
  amount,
  unavailable,
  formatAmount,
  emphasize,
}: {
  testId: string;
  label: string;
  amount: number | null;
  unavailable: string;
  formatAmount: (amount: number) => string;
  emphasize?: boolean;
}) {
  const shown = amount === null ? unavailable : formatAmount(amount);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <dt>{label}</dt>
      <dd
        data-testid={testId}
        className={`tabular-nums font-medium ${emphasize ? "text-base" : ""} ${
          amount !== null && amount < 0 ? "text-destructive" : ""
        }`}
      >
        {shown}
      </dd>
    </div>
  );
}

export function OperatingStatementCard({
  statement,
  withheld,
  formatAmount,
  labels,
}: OperatingStatementCardProps) {
  return (
    <Card className="card-elevated">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{labels.title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {withheld ? (
          <p className="text-sm text-muted-foreground">{labels.withheld}</p>
        ) : !statement ? (
          <p className="text-sm text-muted-foreground" data-testid="operating-pending">{labels.unavailable}</p>
        ) : (
          <>
            <p className="text-xs text-muted-foreground" data-testid="operating-currency">
              {labels.currencyNote}
            </p>
            <dl className="space-y-2">
              <AmountLine testId="operating-revenue" label={labels.revenue} amount={statement.revenue} unavailable={labels.unavailable} formatAmount={formatAmount} />
              <AmountLine testId="operating-cogs" label={labels.costOfGoodsSold} amount={statement.costOfGoodsSold} unavailable={labels.unavailable} formatAmount={formatAmount} />
              <AmountLine testId="operating-gross-margin" label={labels.grossMargin} amount={statement.grossMargin} unavailable={labels.unavailable} formatAmount={formatAmount} />
              <AmountLine testId="operating-expenses" label={labels.operatingExpenses} amount={statement.operatingExpenses} unavailable={labels.unavailable} formatAmount={formatAmount} />
              <AmountLine testId="operating-result" label={labels.operatingResult} amount={statement.operatingResult} unavailable={labels.unavailable} formatAmount={formatAmount} emphasize />
              <AmountLine testId="operating-cash-in" label={labels.cashIn} amount={statement.cashIn} unavailable={labels.unavailable} formatAmount={formatAmount} />
              <AmountLine testId="operating-cash-out" label={labels.cashOut} amount={statement.cashOut} unavailable={labels.unavailable} formatAmount={formatAmount} />
              <AmountLine testId="operating-receivables" label={labels.customerReceivables} amount={statement.customerReceivables} unavailable={labels.unavailable} formatAmount={formatAmount} />
            </dl>
            {statement.linesMissingCost > 0 && (
              <p className="text-xs text-muted-foreground">{labels.costIncomplete}</p>
            )}
            {statement.expensesMissingPaymentMethod > 0 && (
              <p className="text-xs text-muted-foreground">{labels.cashIncomplete}</p>
            )}
          </>
        )}
        <p className="text-xs text-muted-foreground">{labels.formula}</p>
      </CardContent>
    </Card>
  );
}
