import { DataErrorNotice } from "@/components/shared/DataErrorNotice";
import {
  PAYMENT_METHODS, PaymentMethodMark, SectionCard, StatCard, StatusBadge, isPaymentMethodKey, sortPaymentMethods,
} from "@/components/shared";
import { useAuth } from "@/contexts/AuthContext";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { DashboardLayout } from "@/components/dashboard/DashboardLayout";
import { Button } from "@/components/ui/button";
import { useCurrency } from "@/hooks/useCurrency";
import { useDisplayCurrency } from "@/hooks/useDisplayCurrency";
import { useOrgSelector } from "@/hooks/useOrgSelector";
import { CurrencyDisplaySelector } from "@/components/ui/currency-display-selector";
import { OrgSelector } from "@/components/ui/org-selector";
import {
  TrendingUp,
  ShoppingCart,
  Package,
  Wallet,
  ArrowRight,
  AlertTriangle,
  Truck,
  BarChart3,
  MessageCircle,
} from "lucide-react";
import { CategoryIcon } from "@/components/ui/category-icon";
import { ProductKpisCard } from "@/components/products/ProductKpisCard";
import { EnhancedDashboardStats } from "@/components/reports/EnhancedDashboardStats";
import { SellerKpisCard } from "@/components/reports/SellerKpisCard";
import { startOfDay, endOfDay, startOfMonth, endOfMonth } from "date-fns";
import { format } from "date-fns";
import { cn, formatDateTime } from "@/lib/utils";
import { useNavigate } from "react-router-dom";
import { INVENTORY_ROLES, POS_ROLES, MANAGEMENT_ROLES, FINANCIAL_ROLES } from "@/types";
import { logger } from "@/lib/logger";
import { fetchAllRows } from "@/lib/batchedFetch";
import { buildOperatingStatementFromTotals } from "@/lib/dashboardOperatingStatement";
import { loadDashboardOperatingInputs } from "@/lib/loadDashboardOperatingInputs";
import { OperatingStatementCard } from "@/components/dashboard/OperatingStatementCard";

/** Product with optional category icon + supplier name for stock alerts */
interface DashboardProduct {
  id: string;
  name: string;
  stock_quantity: number;
  min_stock_alert: number | null;
  expiry_date: string | null;
  categories: { icon: string | null } | null;
  suppliers: { name: string } | null;
}

const EXPIRY_WARNING_DAYS = 7;

const Dashboard = () => {
  const { t } = useTranslation("dashboard");
  const { user, profile, userRole } = useAuth();
  const { formatPrice, currency } = useCurrency();
  const {
    formatDisplayPrice,
    displayCurrencyCode,
    orgCurrencyCode,
    setDisplayCurrency,
    ratesLoading,
    refreshRates,
    isConverted,
  } = useDisplayCurrency();
  const { isSuperAdmin, effectiveOrgId } = useOrgSelector();
  const navigate = useNavigate();

  const today = new Date();
  const dayStart = startOfDay(today).toISOString();
  const dayEnd = endOfDay(today).toISOString();
  const monthStart = startOfMonth(today).toISOString();
  const monthEnd = endOfMonth(today).toISOString();
  const expenseStart = format(startOfMonth(today), "yyyy-MM-dd");
  const expenseEnd = format(endOfMonth(today), "yyyy-MM-dd");

  // Formes attendues des RPC — typées `Json` côté Supabase (retour composite),
  // TypeScript ne connaît donc pas leur forme réelle sans annotation explicite.
  interface DashboardStats {
    todaySales: number;
    todayTransactions: number;
    monthCreditCount: number;
    totalCredits: number;
    creditsCount: number;
  }
  interface TopProduct {
    product_name: string;
    total_quantity: number;
    total_revenue: number;
  }

  // ⚡ Stats du Dashboard via RPC — une seule requête au lieu de 5+ fetchAllRows
  // L'agrégation (SUM, COUNT) se fait côté serveur, réduisant drastiquement le transfert de données
  const { data: dashboardStats, isError: dashboardStatsError, refetch: refetchDashboardStats } = useQuery({
    queryKey: ["dashboard-stats", user?.id, effectiveOrgId],
    queryFn: async (): Promise<DashboardStats | null> => {
      // Pour super_admin : ne pas appeler le RPC (il utilise le profil du user,
      // pas l'org sélectionnée). Les queries client-side sont utilisées à la place.
      if (isSuperAdmin) return null;
      const { data, error } = await supabase.rpc("get_dashboard_stats", {
        p_day_start: dayStart,
        p_day_end: dayEnd,
        p_month_start: monthStart,
        p_month_end: monthEnd,
      });
      if (error) {
        logger.warn("[Dashboard] get_dashboard_stats RPC failed:", error.message);
        throw error;
      }
      // RPC returns an array with one object. Missing aggregate data is a load
      // failure, never an empty business result.
      const stats = Array.isArray(data) ? data[0] : data;
      if (!stats || typeof stats !== "object") {
        throw new Error("Dashboard statistics are unavailable");
      }
      return stats as unknown as DashboardStats;
    },
    enabled: !!user && !isSuperAdmin,
    retry: 1,
  });

  // Produits les plus vendus (30 derniers jours) — RPC avec agrégation serveur
  // Pour super_admin : ne pas appeler le RPC (utilise le profil du user)
  const { data: topProducts, isError: topProductsError, refetch: refetchTopProducts } = useQuery({
    queryKey: ["dashboard-top-products", user?.id, effectiveOrgId],
    queryFn: async (): Promise<TopProduct[]> => {
      if (isSuperAdmin) return [];
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
      const { data, error } = await supabase.rpc("get_top_products", {
        p_since: thirtyDaysAgo.toISOString(),
        p_limit: 5,
      });
      if (error) {
        logger.warn("[Dashboard] get_top_products RPC failed:", error.message);
        throw error;
      }
      if (data == null) throw new Error("Product ranking unavailable");
      // Handle both array (TABLE) and JSONB responses
      const rows = Array.isArray(data) ? data : data && typeof data === "object" ? [data] : [];
      return rows as unknown as TopProduct[];
    },
    enabled: !!user && !isSuperAdmin,
    retry: 1,
  });

  const { data: operatingLoad, isError: operatingError, refetch: refetchOperating } = useQuery({
    queryKey: ["dashboard-operating-statement", user?.id, effectiveOrgId, monthStart, monthEnd, expenseStart, expenseEnd, currency.code, isSuperAdmin],
    queryFn: async () => {
      const loaded = await loadDashboardOperatingInputs({
        monthStart,
        monthEnd,
        expenseStart,
        expenseEnd,
        organizationId: effectiveOrgId ?? null,
        useCallerOrganization: !isSuperAdmin,
      });
      if (loaded.status === "withheld") return loaded;
      return {
        status: "ok" as const,
        expenseCount: loaded.expenseCount,
        statement: buildOperatingStatementFromTotals({
          currency: currency.code,
          ...loaded.totals,
        }),
      };
    },
    enabled: !!user && (!isSuperAdmin || !!effectiveOrgId),
  });

  // Products count & stock alerts (with supplier info for restock)
  const { data: products, isError: productsError, refetch: refetchProducts } = useQuery({
    queryKey: ["dashboard-products", user?.id, effectiveOrgId],
    queryFn: async () => {
      const filters: Array<{ column: string; operator: "eq"; value: unknown }> = [
        { column: "is_active", operator: "eq", value: true },
      ];
      if (effectiveOrgId) {
        filters.push({ column: "organization_id", operator: "eq", value: effectiveOrgId });
      }
      const data = await fetchAllRows<DashboardProduct>(
        "products",
        "id, name, stock_quantity, min_stock_alert, expiry_date, categories(icon), suppliers(name)",
        { filters, orderBy: { column: "id", ascending: true } },
      );
      return data;
    },
    enabled: !!user,
  });

  // Active suppliers count
  const { data: suppliersCount, isError: suppliersError, refetch: refetchSuppliers } = useQuery({
    queryKey: ["dashboard-suppliers-count", user?.id, effectiveOrgId],
    queryFn: async () => {
      let query = supabase
        .from("suppliers")
        .select("*", { count: "exact", head: true })
        .eq("is_active", true);
      if (effectiveOrgId) {
        query = query.eq("organization_id", effectiveOrgId);
      }
      const { count, error } = await query;
      if (error) throw error;
      return count || 0;
    },
    enabled: !!user,
  });

  // Ventes du jour par moyen de paiement — pour la vue patron (P1.2)
  const { data: todayPaymentBreakdown, isError: paymentsError, refetch: refetchPayments } = useQuery({
    queryKey: ["dashboard-today-payment-breakdown", user?.id, effectiveOrgId, dayStart, dayEnd],
    queryFn: async (): Promise<{ payment_method: string; total: number; count: number }[]> => {
      if (isSuperAdmin) return [];
      const filters: Array<{ column: string; operator: "eq" | "gte" | "lte"; value: unknown }> = [
        { column: "created_at", operator: "gte", value: dayStart },
        { column: "created_at", operator: "lte", value: dayEnd },
      ];
      if (effectiveOrgId) {
        filters.push({ column: "organization_id", operator: "eq", value: effectiveOrgId });
      }
      const data = await fetchAllRows<{ payment_method: string; total_amount: number }>(
        "sales",
        "id, payment_method, total_amount",
        { filters, orderBy: { column: "id", ascending: true } },
      );
      const byMethod = new Map<string, { total: number; count: number }>();
      for (const sale of data) {
        const entry = byMethod.get(sale.payment_method) ?? { total: 0, count: 0 };
        entry.total += sale.total_amount;
        entry.count += 1;
        byMethod.set(sale.payment_method, entry);
      }
      return Array.from(byMethod.entries())
        .map(([payment_method, v]) => ({ payment_method, ...v }))
        .sort((a, b) => b.total - a.total);
    },
    enabled: !!user && !isSuperAdmin,
  });

  // Recent sales
  const { data: recentSales, isError: recentSalesError, refetch: refetchRecentSales } = useQuery({
    queryKey: ["dashboard-recent-sales", user?.id, effectiveOrgId],
    queryFn: async () => {
      let query = supabase
        .from("sales")
        .select("id, sale_number, total_amount, payment_method, created_at, customer_name")
        .order("created_at", { ascending: false })
        .limit(5);
      // Filtrer par organisation si disponible (évite de voir les ventes d'autres orgs)
      if (effectiveOrgId) {
        query = query.eq("organization_id", effectiveOrgId);
      }
      const { data, error } = await query;
      if (error) throw error;
      return data;
    },
    enabled: !!user,
  });

  const loadErrors: [boolean, () => unknown][] = [
    [dashboardStatsError, refetchDashboardStats],
    [operatingError, refetchOperating],
    [productsError, refetchProducts],
    [suppliersError, refetchSuppliers],
    [paymentsError, refetchPayments],
    [recentSalesError, refetchRecentSales],
    [topProductsError, refetchTopProducts],
  ];
  const hasLoadError = loadErrors.some(([failed]) => failed);
  const retryFailed = () => loadErrors.forEach(([failed, refetch]) => { if (failed) void refetch(); });

  const statement = operatingLoad?.status === "ok" ? operatingLoad.statement : null;
  const operatingWithheld = operatingLoad?.status === "withheld";
  const expenseCount = operatingLoad?.status === "ok" ? operatingLoad.expenseCount : 0;
  // Today's sales stay on the server aggregate. A missing RPC must not fall back to a capped page.
  const usableDashboardStats = dashboardStatsError ? null : dashboardStats ?? null;
  const totalSalesToday = usableDashboardStats?.todaySales ?? null;
  const transactionsToday = usableDashboardStats?.todayTransactions ?? null;
  const totalSalesMonth = statement?.revenue ?? null;
  const totalExpensesMonth = statement?.operatingExpenses ?? null;
  const totalProducts = products?.length || 0;
  const lowStockProducts = products?.filter(
    (p) => p.stock_quantity <= (p.min_stock_alert || 5)
  ) || [];

  // Alertes péremption : produits périmés ou expirant dans les 7 prochains jours
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const expiryAlertProducts = (products || [])
    .filter((p) => p.expiry_date)
    .map((p) => {
      const expiry = new Date(p.expiry_date!);
      expiry.setHours(0, 0, 0, 0);
      const diffDays = Math.floor((expiry.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
      return { ...p, expiryDays: diffDays };
    })
    .filter((p) => p.expiryDays <= EXPIRY_WARNING_DAYS)
    .sort((a, b) => a.expiryDays - b.expiryDays);

  const roleLabels: Record<string, string> = {
    admin: t("roles.admin"),
    manager: t("roles.manager"),
    vendeur: t("roles.vendeur"),
    comptable: t("roles.comptable"),
  };

  const paymentLabels: Record<string, string> = {
    cash: t("payments.cash"),
    wave: t("payments.wave"),
    orange_money: t("payments.orange_money"),
    mtn_money: t("payments.mtn_money"),
    card: t("payments.card"),
    credit: t("payments.credit"),
  };

  const stats = [
    {
      title: t("stats.salesToday.title"),
      value: totalSalesToday === null
        ? "—"
        : formatDisplayPrice(totalSalesToday, { showOriginal: isConverted }),
      change: transactionsToday === null
        ? "—"
        : t("stats.salesToday.change", { count: transactionsToday }),
      tone: "text-muted-foreground",
      icon: ShoppingCart,
    },
    {
      title: t("stats.salesMonth.title"),
      value: totalSalesMonth === null ? "—" : formatPrice(totalSalesMonth),
      change: usableDashboardStats === null
        ? "—"
        : usableDashboardStats.monthCreditCount > 0
          ? t("stats.salesMonth.changeWithCredit", { count: usableDashboardStats.monthCreditCount })
          : t("stats.salesMonth.changeSeeReports"),
      tone: "text-muted-foreground",
      icon: BarChart3,
    },
    {
      title: t("stats.productsInStock.title"),
      value: String(totalProducts),
      change: lowStockProducts.length > 0
        ? t("stats.productsInStock.alert", { count: lowStockProducts.length })
        : t("stats.productsInStock.ok"),
      tone: lowStockProducts.length > 0 ? "font-semibold text-warning" : "text-success",
      icon: Package,
    },
    {
      title: t("stats.expensesMonth.title"),
      value: totalExpensesMonth === null ? "—" : formatPrice(totalExpensesMonth),
      change: statement ? t("stats.expensesMonth.change", { count: expenseCount }) : "—",
      tone: "text-muted-foreground",
      icon: Wallet,
    },
  ];

  // Présentation uniquement : proportions calculées à partir des données déjà chargées.
  const sortedBreakdown = todayPaymentBreakdown
    ? sortPaymentMethods(todayPaymentBreakdown.map((e) => e.payment_method)).map(
        (method) => todayPaymentBreakdown.find((e) => e.payment_method === method)!,
      )
    : [];
  const paymentsTotal = sortedBreakdown.reduce((sum, e) => sum + (Number(e.total) || 0), 0);
  const paymentBarClass = (method: string) =>
    isPaymentMethodKey(method) ? PAYMENT_METHODS[method].solid : "bg-chart-muted";
  const topRevenueMax = Math.max(0, ...(topProducts ?? []).map((p) => Number(p.total_revenue) || 0));

  const quickActions = [
    userRole && POS_ROLES.includes(userRole) && {
      href: "/dashboard/pos", label: t("quickActions.newSale"), icon: ShoppingCart, primary: true, iconClass: "",
    },
    userRole && INVENTORY_ROLES.includes(userRole) && {
      href: "/dashboard/products", label: t("quickActions.addProduct"), icon: Package, iconClass: "bg-success-soft text-success",
    },
    userRole && FINANCIAL_ROLES.includes(userRole) && {
      href: "/dashboard/expenses", label: t("quickActions.recordExpense"), icon: Wallet, iconClass: "bg-warning-soft text-warning",
    },
    userRole && MANAGEMENT_ROLES.includes(userRole) && {
      href: "/dashboard/suppliers", label: t("quickActions.suppliers"), icon: Truck, iconClass: "bg-info-soft text-info",
    },
    {
      href: "/dashboard/reports", label: t("quickActions.seeReports"), icon: TrendingUp, iconClass: "bg-muted text-muted-foreground",
    },
    userRole === "super_admin" && {
      href: "/dashboard/admin-analytics", label: t("quickActions.multiStoreAnalytics"), icon: BarChart3, iconClass: "bg-highlight-soft text-highlight",
    },
  ].filter(Boolean) as Array<{ href: string; label: string; icon: typeof Package; primary?: boolean; iconClass: string }>;

  return (
    <DashboardLayout>
      <div className="space-y-6 lg:space-y-8 min-w-0">
        {hasLoadError && <DataErrorNotice onRetry={retryFailed} />}
        <div className="flex items-start justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold text-foreground">
              {t("greeting", { name: profile?.owner_name?.split(" ")[0] || t("greetingFallbackName") })}
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              {t("overviewSubtitle", { role: userRole ? roleLabels[userRole] : "" })}
            </p>
          </div>
          {/* Bouton envoyer résumé par WhatsApp */}
          <div className="flex items-center gap-2 flex-wrap">
            <OrgSelector />
            <CurrencyDisplaySelector
              orgCurrencyCode={orgCurrencyCode}
              displayCurrencyCode={displayCurrencyCode}
              onDisplayCurrencyChange={setDisplayCurrency}
              ratesLoading={ratesLoading}
              onRefreshRates={refreshRates}
            />
          {userRole && FINANCIAL_ROLES.includes(userRole) && (
            <Button
              variant="outline"
              size="sm"
              className="gap-2"
              onClick={() => {
                const phone = prompt(t("whatsapp.promptPhone"));
                if (!phone) return;
                const cleanPhone = phone.replace(/[\s+\-()]/g, "");
                const today = format(new Date(), "dd/MM/yyyy");
                const stockAlertsBlock = lowStockProducts.length > 0
                  ? `${t("whatsapp.stockAlertsTitle")}\n${lowStockProducts.slice(0, 5).map(p => `• ${p.name} (${p.stock_quantity})`).join("\n")}`
                  : t("whatsapp.noStockAlerts");
                const msg = `${t("whatsapp.title", { date: today })}

${totalSalesToday === null || transactionsToday === null
  ? t("whatsapp.salesUnavailable")
  : `${t("whatsapp.salesToday", { amount: formatPrice(totalSalesToday) })}
${t("whatsapp.transactions", { count: transactionsToday })}`}
${(todayPaymentBreakdown ?? []).map((e) => `   • ${paymentLabels[e.payment_method] || e.payment_method} : ${formatPrice(e.total)}`).join("\n")}
${t("whatsapp.stockCount", { count: totalProducts })}
${t("whatsapp.lowStock", { count: lowStockProducts.length })}
${statement
  ? t("whatsapp.receivables", { amount: formatPrice(statement.customerReceivables) })
  : usableDashboardStats
    ? t("whatsapp.credits", { amount: formatPrice(usableDashboardStats.totalCredits), count: usableDashboardStats.creditsCount })
    : t("whatsapp.creditsUnavailable")}
${statement ? [
  t("whatsapp.revenue", { amount: formatPrice(statement.revenue) }),
  statement.costOfGoodsSold === null
    ? t("whatsapp.costIncomplete")
    : t("whatsapp.costOfGoodsSold", { amount: formatPrice(statement.costOfGoodsSold) }),
  statement.grossMargin === null
    ? t("whatsapp.costIncomplete")
    : t("whatsapp.grossMargin", { amount: formatPrice(statement.grossMargin) }),
  t("whatsapp.expenses", { amount: formatPrice(statement.operatingExpenses) }),
  statement.operatingResult === null
    ? t("whatsapp.operatingResultUnavailable")
    : t("whatsapp.operatingResult", { amount: formatPrice(statement.operatingResult) }),
  t("whatsapp.cashIn", { amount: formatPrice(statement.cashIn) }),
  statement.cashOut === null
    ? t("whatsapp.cashIncomplete")
    : t("whatsapp.cashOut", { amount: formatPrice(statement.cashOut) }),
  t("whatsapp.receivables", { amount: formatPrice(statement.customerReceivables) }),
].join("\n") : t("whatsapp.operatingUnavailable")}

${stockAlertsBlock}

${t("whatsapp.footer")}`;
                window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`, "_blank");
              }}
            >
              <MessageCircle className="h-4 w-4" />
              {t("whatsapp.button")}
            </Button>
          )}
          </div>
        </div>

        {/* Indicateurs clés */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4" data-testid="dashboard-kpis">
          {stats.map((stat) => (
            <StatCard
              key={stat.title}
              label={stat.title}
              value={<span className="block text-xl sm:text-[1.75rem] [overflow-wrap:anywhere]">{stat.value}</span>}
              icon={<stat.icon className="h-4 w-4" />}
              hint={<span className={stat.tone}>{stat.change}</span>}
              className="min-w-0"
            />
          ))}
        </div>

        {/* Encaissements du jour + créances / fournisseurs */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <SectionCard
            className="lg:col-span-2 min-w-0"
            title={t("paymentBreakdown.title")}
            icon={<Wallet className="h-4 w-4" />}
            action={paymentsTotal > 0 ? (
              <div className="text-right">
                <p className="text-xs text-muted-foreground">{t("sahel.collectedToday")}</p>
                <p className="text-lg font-extrabold tabular-nums">{formatDisplayPrice(paymentsTotal, { showOriginal: isConverted })}</p>
              </div>
            ) : undefined}
          >
            {todayPaymentBreakdown && todayPaymentBreakdown.length > 0 ? (
              <div className="space-y-4">
                <div
                  className="flex h-3 w-full overflow-hidden rounded-full bg-muted"
                  role="img"
                  aria-label={t("sahel.paymentsChartLabel")}
                >
                  {sortedBreakdown.map((entry) => (
                    <span
                      key={entry.payment_method}
                      className={cn("h-full", paymentBarClass(entry.payment_method))}
                      style={{ width: `${paymentsTotal > 0 ? (entry.total / paymentsTotal) * 100 : 0}%` }}
                    />
                  ))}
                </div>
                <ul className="divide-y divide-border">
                  {sortedBreakdown.map((entry) => {
                    const share = paymentsTotal > 0 ? Math.round((entry.total / paymentsTotal) * 100) : 0;
                    return (
                      <li key={entry.payment_method} className="flex items-center gap-3 py-2.5 text-sm">
                        <PaymentMethodMark method={entry.payment_method} size="md" />
                        <span className="min-w-0 flex-1">
                          <span className="font-medium">{paymentLabels[entry.payment_method] || entry.payment_method}</span>
                          <span className="ml-1.5 text-muted-foreground">({entry.count})</span>
                        </span>
                        <span className="w-10 text-right text-xs text-muted-foreground tabular-nums">{share} %</span>
                        <span className="font-semibold tabular-nums">
                          {formatDisplayPrice(entry.total, { showOriginal: isConverted })}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center gap-2 py-8 text-center text-muted-foreground">
                <Wallet className="h-8 w-8 opacity-40" aria-hidden="true" />
                <p className="text-sm">{t("paymentBreakdown.empty")}</p>
              </div>
            )}
          </SectionCard>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-1">
            <StatCard
              label={t("customerCredits.title")}
              value={<span className="block text-xl sm:text-2xl [overflow-wrap:anywhere]">{formatPrice(statement?.customerReceivables ?? dashboardStats?.totalCredits ?? 0)}</span>}
              icon={<Wallet className="h-4 w-4 text-warning" />}
              hint={t("customerCredits.balance", { count: dashboardStats?.creditsCount ?? 0 })}
              onClick={() => navigate("/dashboard/customers")}
            />
            <StatCard
              label={t("suppliers.title")}
              value={<span className="block text-xl sm:text-2xl">{suppliersCount || 0}</span>}
              icon={<Truck className="h-4 w-4 text-info" />}
              hint={<span className="inline-flex items-center gap-1 text-info">{t("suppliers.seeSuppliers")}<ArrowRight className="h-3 w-3" aria-hidden="true" /></span>}
              onClick={() => navigate("/dashboard/suppliers")}
            />
          </div>
        </div>

        {/* À traiter : stock bas et péremptions */}
        {(lowStockProducts.length > 0 || expiryAlertProducts.length > 0) && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {lowStockProducts.length > 0 && (
              <SectionCard
                className={cn("min-w-0", expiryAlertProducts.length === 0 && "lg:col-span-2")}
                title={t("stockAlerts.title", { count: lowStockProducts.length })}
                icon={<AlertTriangle className="h-4 w-4 text-destructive" />}
                action={
                  <Button variant="ghost" size="sm" className="gap-1" onClick={() => navigate("/dashboard/products")}>
                    {t("sahel.viewAll")}
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Button>
                }
                padding="flush"
              >
                <ul className="divide-y divide-border">
                  {lowStockProducts.slice(0, 6).map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => navigate("/dashboard/products")}
                        className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors duration-fast hover:bg-accent/50 sm:px-5"
                      >
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-muted">
                          <CategoryIcon iconName={p.categories?.icon} className="h-4 w-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{p.name}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {t("stockAlerts.stockLabel", { stock: p.stock_quantity, threshold: p.min_stock_alert || 5 })}
                            {p.suppliers?.name ? ` · ${p.suppliers.name}` : ""}
                          </span>
                        </span>
                        <StatusBadge tone={p.stock_quantity <= 0 ? "danger" : "warning"}>
                          <span className="tabular-nums">{p.stock_quantity}</span>
                        </StatusBadge>
                      </button>
                    </li>
                  ))}
                </ul>
              </SectionCard>
            )}

            {expiryAlertProducts.length > 0 && (
              <SectionCard
                className={cn("min-w-0", lowStockProducts.length === 0 && "lg:col-span-2")}
                title={t("expiryAlerts.title", { count: expiryAlertProducts.length })}
                description={t("expiryAlerts.description", { days: EXPIRY_WARNING_DAYS })}
                icon={<AlertTriangle className="h-4 w-4 text-warning" />}
                action={
                  <Button variant="ghost" size="sm" className="gap-1" onClick={() => navigate("/dashboard/products")}>
                    {t("sahel.viewAll")}
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Button>
                }
                padding="flush"
              >
                <ul className="divide-y divide-border">
                  {expiryAlertProducts.slice(0, 6).map((p) => {
                    const isExpired = p.expiryDays < 0;
                    const isToday = p.expiryDays === 0;
                    return (
                      <li key={p.id}>
                        <button
                          type="button"
                          onClick={() => navigate("/dashboard/products")}
                          className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors duration-fast hover:bg-accent/50 sm:px-5"
                        >
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-muted">
                            <CategoryIcon iconName={p.categories?.icon} className="h-4 w-4" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{p.name}</span>
                            <span className={cn("block text-xs", isExpired ? "text-destructive" : "text-warning")}>
                              {isExpired
                                ? t("expiryAlerts.expiredSince", { days: Math.abs(p.expiryDays) })
                                : isToday
                                ? t("expiryAlerts.expiresToday")
                                : t("expiryAlerts.expiresIn", { days: p.expiryDays })}
                            </span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {t("expiryAlerts.stockLabel", { stock: p.stock_quantity })} {p.suppliers?.name ? `· ${p.suppliers.name}` : ""}
                            </span>
                          </span>
                          <StatusBadge tone={isExpired ? "danger" : "warning"}>
                            {new Date(p.expiry_date!).toLocaleDateString("fr-FR")}
                          </StatusBadge>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </SectionCard>
            )}
          </div>
        )}

        {/* Actions rapides */}
        <section aria-labelledby="dashboard-quick-actions">
          <h2 id="dashboard-quick-actions" className="mb-3 text-base font-bold">{t("quickActions.title")}</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {quickActions.map((action) => (
              <button
                key={action.href}
                type="button"
                aria-label={action.label}
                onClick={() => navigate(action.href)}
                className={cn(
                  "group flex min-h-[3.5rem] items-center gap-3 rounded-lg border px-3 py-3 text-left text-sm font-semibold transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                  action.primary
                    ? "border-primary bg-primary text-primary-foreground hover:bg-primary/90"
                    : "border-border bg-card hover:border-primary/40 hover:bg-accent/40",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-md",
                    action.primary ? "bg-primary-foreground/15" : action.iconClass,
                  )}
                >
                  <action.icon className="h-5 w-5" />
                </span>
                <span className="min-w-0 leading-tight">{action.label}</span>
              </button>
            ))}
          </div>
        </section>

        {/* Ventes récentes, top produits, compte d'exploitation */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <SectionCard
            className="min-w-0"
            title={t("recentSales.title")}
            icon={<ShoppingCart className="h-4 w-4" />}
            action={
              <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={t("quickActions.seeReports")} onClick={() => navigate("/dashboard/reports")}>
                <ArrowRight className="h-4 w-4" />
              </Button>
            }
            padding="flush"
          >
            {recentSales && recentSales.length > 0 ? (
              <ul className="divide-y divide-border">
                {recentSales.map((sale) => (
                  <li key={sale.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                    <PaymentMethodMark method={sale.payment_method} size="md" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{sale.sale_number}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {formatDateTime(sale.created_at)}
                        {sale.customer_name && ` - ${sale.customer_name}`}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-bold tabular-nums">{formatDisplayPrice(sale.total_amount, { showOriginal: isConverted })}</p>
                      <p className="text-xs text-muted-foreground">{paymentLabels[sale.payment_method] || sale.payment_method}</p>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center text-muted-foreground">
                <ShoppingCart className="h-8 w-8 opacity-40" aria-hidden="true" />
                <p className="text-sm">{t("recentSales.empty")}</p>
              </div>
            )}
          </SectionCard>

          <SectionCard
            className="min-w-0"
            title={t("topProducts.title")}
            icon={<TrendingUp className="h-4 w-4" />}
          >
            {topProducts && topProducts.length > 0 ? (
              <ol className="space-y-3">
                {topProducts.map((item, i) => (
                  <li key={i} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={cn(
                            "flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-xs font-bold tabular-nums",
                            i === 0 ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                          )}
                        >
                          {i + 1}
                        </span>
                        <span className="font-medium [overflow-wrap:anywhere]">{item.product_name}</span>
                      </div>
                      <span className="shrink-0 font-semibold tabular-nums">{formatDisplayPrice(item.total_revenue, { showOriginal: isConverted })}</span>
                    </div>
                    <div className="flex items-center gap-2 pl-8">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                        <div
                          className={cn("h-full rounded-full", i === 0 ? "bg-chart-1" : "bg-chart-1/60")}
                          style={{ width: `${topRevenueMax > 0 ? (item.total_revenue / topRevenueMax) * 100 : 0}%` }}
                        />
                      </div>
                      <span className="text-xs text-muted-foreground tabular-nums">x{item.total_quantity}</span>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <div className="flex flex-col items-center justify-center gap-2 py-8 text-center text-muted-foreground">
                <Package className="h-8 w-8 opacity-40" aria-hidden="true" />
                <p className="text-sm">{t("sahel.noTopProducts")}</p>
              </div>
            )}
          </SectionCard>

          <OperatingStatementCard
            statement={statement}
            withheld={operatingWithheld}
            formatAmount={formatPrice}
            labels={{
              title: t("operatingStatement.title"),
              currencyNote: t("operatingStatement.currencyNote", { currency: statement?.currency ?? currency.code }),
              revenue: t("operatingStatement.revenue"),
              costOfGoodsSold: t("operatingStatement.costOfGoodsSold"),
              grossMargin: t("operatingStatement.grossMargin"),
              operatingExpenses: t("operatingStatement.operatingExpenses"),
              operatingResult: t("operatingStatement.operatingResult"),
              cashIn: t("operatingStatement.cashIn"),
              cashOut: t("operatingStatement.cashOut"),
              customerReceivables: t("operatingStatement.customerReceivables"),
              unavailable: t("operatingStatement.unavailable"),
              costIncomplete: t("operatingStatement.costIncomplete", { count: statement?.linesMissingCost ?? 0 }),
              cashIncomplete: t("operatingStatement.cashIncomplete", { count: statement?.expensesMissingPaymentMethod ?? 0 }),
              withheld: t("operatingStatement.withheld"),
              formula: t("operatingStatement.formula"),
            }}
          />
        </div>

        <EnhancedDashboardStats />
        <ProductKpisCard />
        <SellerKpisCard />
      </div>
    </DashboardLayout>
  );
};

export default Dashboard;
