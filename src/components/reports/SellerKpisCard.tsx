import { useState } from "react";
import { useTranslation } from "react-i18next";
import { PeriodSegmented } from "@/components/shared/PeriodSegmented";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useOrgSelector } from "@/hooks/useOrgSelector";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TrendingUp, Package } from "lucide-react";

type Period = "day" | "week" | "month" | "quarter" | "year";

const PERIODS: Period[] = ["day", "week", "month", "quarter", "year"];

interface SellerKpi {
  seller_id: string;
  seller_name: string;
  seller_role: string;
  org_name: string;
  total_sales: number;
  total_amount: number;
  total_products_sold: number;
  avg_basket: number;
  avg_products_per_sale: number;
  top_product_name: string;
  top_category_name: string;
  last_sale_at: string | null;
  is_active: boolean;
}

export function SellerKpisCard() {
  const { user } = useAuth();
  const { effectiveOrgId } = useOrgSelector();
  const [period, setPeriod] = useState<Period>("month");
  const { t, i18n } = useTranslation("kpis");
  const locale = i18n.language.startsWith("en") ? "en-US" : "fr-FR";
  const periodLabels = Object.fromEntries(PERIODS.map((p) => [p, t(`periods.${p}`)])) as Record<Period, string>;

  const { data: sellers = [], isLoading } = useQuery({
    queryKey: ["seller-kpis-detailed", period, effectiveOrgId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_seller_kpis_detailed", {
        p_period: period,
        p_organization_id: effectiveOrgId || undefined,
      });
      if (error) {
        console.warn("[SellerKpis] RPC failed:", error.message);
        return [];
      }
      return (data || []) as SellerKpi[];
    },
    enabled: !!user,
  });

  const fmt = (n: number) => new Intl.NumberFormat(locale).format(Math.round(n));

  return (
    <Card className="shadow-none">
      <CardHeader>
        <div className="flex items-center justify-between flex-wrap gap-2">
          <CardTitle className="flex items-center gap-2 text-base font-bold leading-6">
            <TrendingUp className="h-5 w-5" aria-hidden="true" />
            {t("sellers.title", { period: periodLabels[period] })}
          </CardTitle>
          <PeriodSegmented value={period} options={periodLabels} onChange={setPeriod} label={t("period")} />
        </div>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <p role="status" className="text-muted-foreground text-center py-4">{t("loading")}</p>
        ) : sellers.length === 0 ? (
          <p className="text-muted-foreground text-center py-4">{t("noSalesPeriod")}</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("sellers.seller")}</TableHead>
                  <TableHead>{t("sellers.role")}</TableHead>
                  <TableHead className="text-center">{t("sellers.sales")}</TableHead>
                  <TableHead className="text-center">{t("sellers.productsSold")}</TableHead>
                  <TableHead className="text-right">{t("sellers.totalAmount")}</TableHead>
                  <TableHead className="text-right">{t("sellers.avgBasket")}</TableHead>
                  <TableHead className="text-right">{t("sellers.productsPerSale")}</TableHead>
                  <TableHead className="hidden md:table-cell">{t("sellers.topProduct")}</TableHead>
                  <TableHead className="hidden lg:table-cell">{t("sellers.topCategory")}</TableHead>
                  <TableHead className="hidden sm:table-cell">{t("sellers.lastSale")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sellers.map((s) => (
                  <TableRow key={s.seller_id}>
                    <TableCell className="font-medium">{s.seller_name}</TableCell>
                    <TableCell><Badge variant="outline" className="capitalize">{s.seller_role}</Badge></TableCell>
                    <TableCell className="text-center font-bold">{s.total_sales}</TableCell>
                    <TableCell className="text-center">
                      <span className="flex items-center justify-center gap-1">
                        <Package className="h-3 w-3 text-info" aria-hidden="true" />
                        {s.total_products_sold}
                      </span>
                    </TableCell>
                    <TableCell className="text-right font-semibold text-success">{fmt(s.total_amount)}</TableCell>
                    <TableCell className="text-right">{fmt(s.avg_basket)}</TableCell>
                    <TableCell className="text-right">{s.avg_products_per_sale.toFixed(1)}</TableCell>
                    <TableCell className="hidden md:table-cell text-xs text-muted-foreground">{s.top_product_name}</TableCell>
                    <TableCell className="hidden lg:table-cell"><Badge variant="secondary" className="text-xs">{s.top_category_name}</Badge></TableCell>
                    <TableCell className="hidden sm:table-cell text-xs text-muted-foreground">
                      {s.last_sale_at ? new Date(s.last_sale_at).toLocaleDateString(locale) : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
