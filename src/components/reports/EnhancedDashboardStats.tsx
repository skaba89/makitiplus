import { useState } from "react";
import { useTranslation } from "react-i18next";
import { PeriodSegmented } from "@/components/shared/PeriodSegmented";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useOrgSelector } from "@/hooks/useOrgSelector";
import { SectionCard } from "@/components/shared/SectionCard";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ShoppingCart, Package, TrendingUp, DollarSign,
  Banknote, Smartphone, CreditCard, AlertTriangle, Users, Percent
} from "lucide-react";

type Period = "day" | "week" | "month" | "quarter" | "year";

const PERIODS: Period[] = ["day", "week", "month", "quarter", "year"];

interface EnhancedStats {
  total_sales_amount: number;
  total_transactions: number;
  total_products_sold: number;
  avg_basket: number;
  avg_products_per_sale: number;
  cash_amount: number;
  cash_count: number;
  mobile_money_amount: number;
  mobile_money_count: number;
  credit_amount: number;
  credit_count: number;
  total_discounts: number;
  total_tax: number;
  gross_margin: number;
  total_cost: number;
  customers_served: number;
  low_stock_count: number;
  out_of_stock_count: number;
}

export function EnhancedDashboardStats() {
  const { user } = useAuth();
  const { effectiveOrgId } = useOrgSelector();
  const [period, setPeriod] = useState<Period>("month");
  const { t, i18n } = useTranslation("kpis");
  const periodLabels = Object.fromEntries(PERIODS.map((p) => [p, t(`periods.${p}`)])) as Record<Period, string>;

  const { data: stats, isLoading } = useQuery({
    queryKey: ["enhanced-dashboard-stats", period, effectiveOrgId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_enhanced_dashboard_stats", {
        p_period: period,
        p_organization_id: effectiveOrgId || undefined,
      });
      if (error) {
        console.warn("[EnhancedStats] RPC failed:", error.message);
        return null;
      }
      // React Query refuse `undefined` : un RPC vide = données indisponibles.
      return ((Array.isArray(data) ? data[0] : data) ?? null) as EnhancedStats | null;
    },
    enabled: !!user,
  });

  const fmt = (n: number) => new Intl.NumberFormat(i18n.language.startsWith("en") ? "en-US" : "fr-FR").format(Math.round(n));

  const kpis = [
    { label: t("enhanced.salesAmount"), value: stats?.total_sales_amount ?? 0, fmt: "num", icon: ShoppingCart, color: "text-success" },
    { label: t("enhanced.transactions"), value: stats?.total_transactions ?? 0, fmt: "int", icon: TrendingUp, color: "text-primary" },
    { label: t("enhanced.productsSold"), value: stats?.total_products_sold ?? 0, fmt: "int", icon: Package, color: "text-info" },
    { label: t("enhanced.avgBasket"), value: stats?.avg_basket ?? 0, fmt: "num", icon: DollarSign, color: "text-highlight" },
    { label: t("enhanced.productsPerSale"), value: stats?.avg_products_per_sale ?? 0, fmt: "dec", icon: Percent, color: "text-info" },
    { label: t("enhanced.cashSales"), value: stats?.cash_amount ?? 0, fmt: "num", icon: Banknote, color: "text-success", sub: t("enhanced.transactionCount", { count: stats?.cash_count ?? 0 }) },
    { label: t("enhanced.mobileMoney"), value: stats?.mobile_money_amount ?? 0, fmt: "num", icon: Smartphone, color: "text-warning", sub: t("enhanced.transactionCount", { count: stats?.mobile_money_count ?? 0 }) },
    { label: t("enhanced.creditSales"), value: stats?.credit_amount ?? 0, fmt: "num", icon: CreditCard, color: "text-destructive", sub: t("enhanced.saleCount", { count: stats?.credit_count ?? 0 }) },
    { label: t("enhanced.grossMargin"), value: stats?.gross_margin ?? 0, fmt: "num", icon: DollarSign, color: "text-success" },
    { label: t("enhanced.customersServed"), value: stats?.customers_served ?? 0, fmt: "int", icon: Users, color: "text-info" },
    { label: t("enhanced.lowStock"), value: stats?.low_stock_count ?? 0, fmt: "int", icon: AlertTriangle, color: "text-warning" },
    { label: t("enhanced.outOfStock"), value: stats?.out_of_stock_count ?? 0, fmt: "int", icon: AlertTriangle, color: "text-destructive" },
  ];

  return (
    <SectionCard
      title={t("enhanced.title")}
      icon={<TrendingUp className="h-4 w-4" aria-hidden="true" />}
      bodyClassName="pt-3 sm:pt-3 space-y-4"
    >
      <PeriodSegmented value={period} options={periodLabels} onChange={setPeriod} label={t("period")} />
      {isLoading ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" role="status" aria-label={t("loading")}>
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-[4.5rem] rounded-lg" />
          ))}
        </div>
      ) : !stats ? (
        <p className="text-muted-foreground text-center py-4">{t("unavailable")}</p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {kpis.map((kpi) => (
            <div key={kpi.label} className="min-w-0 rounded-lg border border-border p-3">
              <div className="mb-1 flex items-center justify-between gap-2">
                <p className="truncate text-xs font-medium text-muted-foreground">{kpi.label}</p>
                <kpi.icon className={`h-4 w-4 shrink-0 ${kpi.color}`} aria-hidden="true" />
              </div>
              <p className="text-lg font-bold tabular-nums [overflow-wrap:anywhere]">
                {kpi.fmt === "dec" ? kpi.value.toFixed(1) : fmt(kpi.value)}
              </p>
              {kpi.sub && <p className="mt-0.5 text-micro text-muted-foreground">{kpi.sub}</p>}
            </div>
          ))}
        </div>
      )}
    </SectionCard>
  );
}
