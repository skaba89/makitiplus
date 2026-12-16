import { useState } from "react";
import { useTranslation } from "react-i18next";
import { PeriodSegmented } from "@/components/shared/PeriodSegmented";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useOrgSelector } from "@/hooks/useOrgSelector";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Trophy, ThumbsDown, Package } from "lucide-react";

type Period = "day" | "week" | "month" | "quarter" | "year";

const PERIODS: Period[] = ["day", "week", "month", "quarter", "year"];

interface ProductKpi {
  product_id: string;
  product_name: string;
  category_name: string;
  quantity_sold: number;
  revenue: number;
  cost: number;
  margin: number;
  margin_pct: number;
  stock_quantity: number;
  revenue_pct_of_total: number;
  rank_type: string;
  org_name: string;
}

export function ProductKpisCard() {
  const { user } = useAuth();
  const { effectiveOrgId } = useOrgSelector();
  const [period, setPeriod] = useState<Period>("month");
  const { t } = useTranslation("kpis");
  const periodLabels = Object.fromEntries(PERIODS.map((p) => [p, t(`periods.${p}`)])) as Record<Period, string>;

  const { data: productKpis = [], isLoading } = useQuery({
    queryKey: ["product-kpis", period, effectiveOrgId],
    queryFn: async () => {
      // Essayer le RPC d'abord (SECURITY DEFINER → bypass RLS)
      const { data, error } = await supabase.rpc("get_product_kpis_by_period", {
        p_period: period,
        p_organization_id: effectiveOrgId || undefined,
      });
      if (error) {
        console.warn("[ProductKpis] RPC failed:", error.message);
        // Fallback client-side uniquement si effectiveOrgId est défini
        // (pour super_admin sans org sélectionnée, le fallback ne peut pas
        // fonctionner car il faudrait fetcher TOUTES les orgs)
        if (effectiveOrgId) {
          return fetchProductKpisClientSide(period, effectiveOrgId);
        }
        return [];
      }
      const result = (data || []) as ProductKpi[];
      // Si le RPC retourne des données mais toutes avec quantity_sold = 0,
      // essayer le fallback client-side
      const hasNonZero = result.some((p) => p.quantity_sold > 0);
      if (!hasNonZero && effectiveOrgId) {
        console.warn("[ProductKpis] RPC returned all zeros, trying client-side fallback");
        const fallback = await fetchProductKpisClientSide(period, effectiveOrgId);
        if (fallback.some((p) => p.quantity_sold > 0)) {
          return fallback;
        }
      }
      return result;
    },
    enabled: !!user,
  });

  const topProducts = productKpis.filter((p) => p.rank_type === "top");
  const badProducts = productKpis.filter((p) => p.rank_type === "bad");

  return (
    <Card className="shadow-none">
      <CardHeader>
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base font-bold leading-6">
              <Package className="h-5 w-5" aria-hidden="true" />
              {t("products.title")}
            </CardTitle>
            <CardDescription className="mt-1">
              {t("products.description")}
            </CardDescription>
          </div>
          <PeriodSegmented value={period} options={periodLabels} onChange={setPeriod} label={t("period")} />
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading ? (
          <p role="status" className="text-muted-foreground text-center py-8">{t("loading")}</p>
        ) : productKpis.length === 0 ? (
          <p className="text-muted-foreground text-center py-8">{t("noSalesPeriod")}</p>
        ) : (
          <>
            {topProducts.length > 0 && (
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <Trophy className="h-4 w-4 text-warning" aria-hidden="true" />
                  <h4 className="text-sm font-semibold text-warning">{t("products.top", { period: periodLabels[period] })}</h4>
                </div>
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-8">#</TableHead>
                        <TableHead>{t("products.product")}</TableHead>
                        <TableHead className="hidden sm:table-cell">{t("products.category")}</TableHead>
                        <TableHead className="text-center">{t("products.qty")}</TableHead>
                        <TableHead className="text-right">{t("products.revenueShare")}</TableHead>
                        <TableHead className="text-right hidden md:table-cell">{t("products.marginPct")}</TableHead>
                        <TableHead className="text-center hidden lg:table-cell">{t("products.stock")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {topProducts.map((p, idx) => (
                        <TableRow key={p.product_id}>
                          <TableCell className="font-bold text-warning">{idx + 1}</TableCell>
                          <TableCell className="font-medium">{p.product_name}</TableCell>
                          <TableCell className="hidden sm:table-cell text-xs text-muted-foreground">{p.category_name}</TableCell>
                          <TableCell className="text-center font-bold">{p.quantity_sold}</TableCell>
                          <TableCell className="text-right"><Badge variant="secondary" className="text-xs">{p.revenue_pct_of_total.toFixed(1)}%</Badge></TableCell>
                          <TableCell className="text-right hidden md:table-cell"><Badge variant={p.margin_pct >= 30 ? "default" : p.margin_pct >= 10 ? "secondary" : "outline"} className="text-xs">{p.margin_pct.toFixed(0)}%</Badge></TableCell>
                          <TableCell className="text-center hidden lg:table-cell"><Badge variant={p.stock_quantity <= 0 ? "destructive" : p.stock_quantity <= 5 ? "secondary" : "outline"} className="text-xs">{p.stock_quantity}</Badge></TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            )}
            {badProducts.length > 0 && (
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <ThumbsDown className="h-4 w-4 text-destructive" aria-hidden="true" />
                  <h4 className="text-sm font-semibold text-destructive">{t("products.bottom", { period: periodLabels[period] })}</h4>
                </div>
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-8">#</TableHead>
                        <TableHead>{t("products.product")}</TableHead>
                        <TableHead className="hidden sm:table-cell">{t("products.category")}</TableHead>
                        <TableHead className="text-center">{t("products.qty")}</TableHead>
                        <TableHead className="text-right hidden md:table-cell">{t("products.revenue")}</TableHead>
                        <TableHead className="text-center hidden lg:table-cell">{t("products.stock")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {badProducts.map((p, idx) => (
                        <TableRow key={p.product_id}>
                          <TableCell className="font-bold text-destructive">{idx + 1}</TableCell>
                          <TableCell className="font-medium">{p.product_name}</TableCell>
                          <TableCell className="hidden sm:table-cell text-xs text-muted-foreground">{p.category_name}</TableCell>
                          <TableCell className="text-center">{p.quantity_sold > 0 ? <span className="font-bold">{p.quantity_sold}</span> : <Badge variant="destructive" className="text-xs">{t("products.noSale")}</Badge>}</TableCell>
                          <TableCell className="text-right hidden md:table-cell text-xs">{p.revenue > 0 ? `${p.revenue_pct_of_total.toFixed(1)}%` : "—"}</TableCell>
                          <TableCell className="text-center hidden lg:table-cell"><Badge variant={p.stock_quantity <= 0 ? "destructive" : p.stock_quantity <= 5 ? "secondary" : "outline"} className="text-xs">{p.stock_quantity}</Badge></TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

async function fetchProductKpisClientSide(period: Period, effectiveOrgId: string | undefined): Promise<ProductKpi[]> {
  if (!effectiveOrgId) return [];
  const now = new Date();
  const startDate = new Date();
  switch (period) {
    case "day": startDate.setHours(0, 0, 0, 0); break;
    case "week": startDate.setDate(now.getDate() - 7); break;
    case "month": startDate.setMonth(now.getMonth(), 1); startDate.setHours(0, 0, 0, 0); break;
    case "quarter": { const q = Math.floor(now.getMonth() / 3) * 3; startDate.setMonth(q, 1); startDate.setHours(0, 0, 0, 0); break; }
    case "year": startDate.setMonth(0, 1); startDate.setHours(0, 0, 0, 0); break;
  }

  const { data: products } = await supabase.from("products").select("id, name, stock_quantity, is_active, categories(name)").eq("organization_id", effectiveOrgId).eq("is_active", true);
  if (!products) return [];

  const { data: sales } = await supabase.from("sales").select("id, sale_items(product_id, quantity, unit_price, cost_price)").eq("organization_id", effectiveOrgId).gte("created_at", startDate.toISOString()).lte("created_at", now.toISOString());

  const stats = new Map<string, { quantity: number; revenue: number; cost: number }>();
  let totalRevenue = 0;
  for (const sale of sales || []) {
    const items = (sale as { sale_items?: Array<{ product_id: string; quantity: number; unit_price: number; cost_price: number }> }).sale_items;
    if (items) for (const si of items) {
      const pid = si.product_id, qty = Number(si.quantity) || 0, rev = qty * Number(si.unit_price || 0), cost = qty * Number(si.cost_price || 0);
      const ex = stats.get(pid) || { quantity: 0, revenue: 0, cost: 0 };
      ex.quantity += qty; ex.revenue += rev; ex.cost += cost; stats.set(pid, ex); totalRevenue += rev;
    }
  }

  const kpis: ProductKpi[] = (products || []).map((p) => {
    const s = stats.get(p.id) || { quantity: 0, revenue: 0, cost: 0 };
    const margin = s.revenue - s.cost;
    return { product_id: p.id, product_name: p.name, category_name: (p.categories as { name: string } | null)?.name || "—", quantity_sold: s.quantity, revenue: s.revenue, cost: s.cost, margin, margin_pct: s.revenue > 0 ? (margin / s.revenue) * 100 : 0, stock_quantity: Number(p.stock_quantity) || 0, revenue_pct_of_total: totalRevenue > 0 ? (s.revenue / totalRevenue) * 100 : 0, rank_type: "", org_name: "" };
  });

  const sorted = [...kpis].sort((a, b) => b.quantity_sold - a.quantity_sold || b.revenue - a.revenue);
  const top = sorted.slice(0, 5).map((p) => ({ ...p, rank_type: "top" }));
  const bottom = [...sorted].reverse().slice(0, 5).map((p) => ({ ...p, rank_type: "bad" }));
  const seen = new Set<string>(); const result: ProductKpi[] = [];
  for (const p of [...top, ...bottom]) { if (!seen.has(p.product_id)) { seen.add(p.product_id); result.push(p); } }
  return result;
}
