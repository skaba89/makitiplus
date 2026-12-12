import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatStoreAmount, type StoreComparisonResult } from "@/lib/storeComparison";
import type { ComparisonPeriod } from "@/lib/loadStoreComparison";

export type StoreComparisonScreen =
  | { status: "denied" }
  | { status: "needs-org" }
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; comparison: StoreComparisonResult };

interface StoreComparisonViewProps {
  screen: StoreComparisonScreen;
  period: ComparisonPeriod;
  onPeriodChange: (period: ComparisonPeriod) => void;
  onRefresh: () => void;
  orgSelector?: ReactNode;
}

export function StoreComparisonView({
  screen,
  period,
  onPeriodChange,
  onRefresh,
  orgSelector,
}: StoreComparisonViewProps) {
  const { t, i18n } = useTranslation("storeComparison");
  const language = i18n.language;
  const ready = screen.status === "ready" ? screen.comparison : null;
  const hasActivity = !!ready && (
    ready.boutiqueTotals.saleCount > 0
    || ready.boutiqueTotals.expenseCount > 0
    || ready.unassigned.saleCount > 0
    || ready.unassigned.expenseCount > 0
  );

  return (
      <div className="space-y-6 max-w-7xl mx-auto min-w-0">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold">{t("title")}</h1>
            <p className="text-sm text-muted-foreground mt-1">{t("subtitle")}</p>
          </div>
          {screen.status !== "denied" && (
            <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
              {orgSelector}
              <div role="group" aria-label={t("period")} className="flex flex-wrap gap-2">
                <Button variant={period === "today" ? "default" : "outline"} aria-pressed={period === "today"} onClick={() => onPeriodChange("today")}>
                  {t("periods.today")}
                </Button>
                <Button variant={period === "week" ? "default" : "outline"} aria-pressed={period === "week"} onClick={() => onPeriodChange("week")}>
                  {t("periods.week")}
                </Button>
                <Button variant={period === "month" ? "default" : "outline"} aria-pressed={period === "month"} onClick={() => onPeriodChange("month")}>
                  {t("periods.month")}
                </Button>
              </div>
              <Button variant="outline" onClick={onRefresh} disabled={screen.status === "loading"}>
                <RefreshCw className="h-4 w-4 mr-2" />
                {t("refresh")}
              </Button>
            </div>
          )}
        </div>

        {screen.status === "denied" && (
          <div role="alert" className="rounded-xl border p-6">
            <h2 className="text-lg font-semibold">{t("accessDeniedTitle")}</h2>
            <p className="text-muted-foreground mt-2">{t("accessDeniedBody")}</p>
          </div>
        )}

        {screen.status === "needs-org" && (
          <p role="status" className="text-muted-foreground">{t("needsOrg")}</p>
        )}

        {screen.status === "loading" && (
          <p role="status" className="text-muted-foreground">{t("loading")}</p>
        )}

        {screen.status === "error" && (
          <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-destructive">
            {t("error")}
          </p>
        )}

        {ready && ready.rows.length === 0 && (
          <p role="status" className="text-muted-foreground">{t("noStores")}</p>
        )}

        {ready && ready.rows.length > 0 && !hasActivity && (
          <p role="status" className="text-muted-foreground">{t("noActivity")}</p>
        )}

        {ready && ready.rows.length > 0 && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground">{t("totalsLabel")}</CardTitle>
                </CardHeader>
                <CardContent className="text-2xl font-bold tabular-nums">
                  {t("boutiqueCount", { count: ready.rows.length })}
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground">{t("columns.salesCount")}</CardTitle>
                </CardHeader>
                <CardContent className="text-2xl font-bold tabular-nums" data-testid="boutique-sale-count">
                  {t("saleCount", { count: ready.boutiqueTotals.saleCount })}
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground">{t("columns.expenseCount")}</CardTitle>
                </CardHeader>
                <CardContent className="text-2xl font-bold tabular-nums">
                  {t("expenseCount", { count: ready.boutiqueTotals.expenseCount })}
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground">
                    {ready.boutiqueTotals.money
                      ? t("totalsMoney", { currency: ready.boutiqueTotals.money.currency })
                      : t("columns.salesTotal")}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {ready.boutiqueTotals.money ? (
                    <div>
                      <p className="text-2xl font-bold tabular-nums" data-testid="boutique-money-total">
                        {formatStoreAmount(ready.boutiqueTotals.money.salesTotal, ready.boutiqueTotals.money.currency, language)}
                      </p>
                      <p className="text-sm text-muted-foreground tabular-nums mt-1">
                        {t("columns.expenseTotal")} : {formatStoreAmount(ready.boutiqueTotals.money.expenseTotal, ready.boutiqueTotals.money.currency, language)}
                      </p>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      {ready.boutiqueTotals.moneyOmitted === "missing_currency" ? t("missingCurrency") : t("mixedCurrency")}
                    </p>
                  )}
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardContent className="pt-6 overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("columns.store")}</TableHead>
                      <TableHead className="text-right">{t("columns.salesCount")}</TableHead>
                      <TableHead className="text-right">{t("columns.salesTotal")}</TableHead>
                      <TableHead className="text-right">{t("columns.expenseCount")}</TableHead>
                      <TableHead className="text-right">{t("columns.expenseTotal")}</TableHead>
                      <TableHead className="text-right">{t("columns.net")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {ready.rows.map((row) => (
                      <TableRow key={row.storeId} data-testid="store-comparison-row" data-store-id={row.storeId} data-sales-total={row.salesTotal}>
                        <TableCell className="[overflow-wrap:anywhere]">
                          <div className="font-medium">{row.name}</div>
                          <div className="flex flex-wrap gap-1 mt-1">
                            <Badge variant="outline">{row.currency ?? t("currencyMissing")}</Badge>
                            {row.isHeadquarters && <Badge variant="secondary">{t("headquarters")}</Badge>}
                            {row.isActive === true && <Badge>{t("active")}</Badge>}
                            {row.isActive === false && <Badge variant="outline">{t("inactive")}</Badge>}
                          </div>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{row.saleCount}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatStoreAmount(row.salesTotal, row.currency, language)}</TableCell>
                        <TableCell className="text-right tabular-nums">{row.expenseCount}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatStoreAmount(row.expenseTotal, row.currency, language)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatStoreAmount(row.net, row.currency, language)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </>
        )}

        {ready && (ready.unassigned.saleCount > 0 || ready.unassigned.expenseCount > 0) && (
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">{t("unassignedTitle")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <p className="text-sm text-muted-foreground">{t("unassignedBody")}</p>
              <p className="tabular-nums" data-testid="unassigned-sales">
                {t("unassignedSales")} : {formatStoreAmount(ready.unassigned.salesTotal, null, language)} ({ready.unassigned.saleCount})
              </p>
              <p className="tabular-nums" data-testid="unassigned-expenses">
                {t("unassignedExpenses")} : {formatStoreAmount(ready.unassigned.expenseTotal, null, language)} ({ready.unassigned.expenseCount})
              </p>
            </CardContent>
          </Card>
        )}

        {ready && ready.omittedLineCount > 0 && (
          <p role="status">{t("omitted", { count: ready.omittedLineCount })}</p>
        )}
        {ready && ready.unreadableAmountCount > 0 && (
          <p role="status">{t("unreadable", { count: ready.unreadableAmountCount })}</p>
        )}
      </div>
  );
}
