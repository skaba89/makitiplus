import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { DashboardLayout } from "@/components/dashboard/DashboardLayout";
import { CommercialAlertsPanel } from "@/components/commercial-alerts/CommercialAlertsPanel";
import { OrgSelector } from "@/components/ui/org-selector";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useOrgSelector } from "@/hooks/useOrgSelector";
import { useStore } from "@/contexts/StoreContext";
import { fetchAllRows } from "@/lib/batchedFetch";
import { commercialAlertAiGatewayFromEnv, requestCommercialAlertNarrative } from "@/lib/commercialAlertAi";
import { commercialAlertWindow, DEFAULT_LEAD_DAYS, DEFAULT_PERIOD_DAYS, evaluateCommercialAlerts } from "@/lib/commercialAlerts";
import { buildCommercialAlertInput } from "@/lib/commercialAlertSnapshot";
import { extractErrorMessage } from "@/lib/extractErrorMessage";

const OPEN_STATUSES = ["draft", "sent", "confirmed", "partial"] as const;

export default function CommercialAlerts() {
  const { user } = useAuth();
  const { effectiveOrgId, isSuperAdmin } = useOrgSelector();
  const { currentStore } = useStore();
  const asOf = new Date().toISOString().slice(0, 10);
  const gateway = useMemo(() => commercialAlertAiGatewayFromEnv(import.meta.env), []);
  const storeId = currentStore?.id;

  const snapshotQuery = useQuery({
    queryKey: ["commercial-alerts", effectiveOrgId, storeId, asOf],
    enabled: !!user && !!effectiveOrgId,
    queryFn: async () => {
      const window = commercialAlertWindow(asOf, DEFAULT_PERIOD_DAYS);
      const orgFilter = { column: "organization_id", operator: "eq" as const, value: effectiveOrgId };
      const storeFilter = storeId ? [{ column: "store_id", operator: "eq" as const, value: storeId }] : [];
      const [products, sales, purchaseOrders] = await Promise.all([
        fetchAllRows("products", "id, name, stock_quantity, min_stock_alert, price, cost_price, is_active", {
          filters: [orgFilter, { column: "is_active", operator: "eq", value: true }, ...storeFilter],
          orderBy: { column: "id", ascending: true },
        }),
        fetchAllRows("sales", "id, created_at, sale_items(product_id, quantity, unit_price, cost_price)", {
          filters: [orgFilter, { column: "created_at", operator: "gte", value: `${window.previousStart}T00:00:00.000Z` }, ...storeFilter],
          orderBy: { column: "id", ascending: true },
        }),
        Promise.all(OPEN_STATUSES.map((status) => fetchAllRows(
          "purchase_orders",
          "id, status, purchase_order_items(product_id, quantity_ordered, quantity_received)",
          {
            filters: [orgFilter, { column: "status", operator: "eq", value: status }, ...storeFilter],
            orderBy: { column: "id", ascending: true },
          },
        ))).then((groups) => groups.flat()),
      ]);
      const snapshot = buildCommercialAlertInput({
        asOf,
        periodDays: DEFAULT_PERIOD_DAYS,
        leadDays: DEFAULT_LEAD_DAYS,
        products,
        sales,
        purchaseOrders,
      });
      return { report: evaluateCommercialAlerts(snapshot.input), rejectedCount: snapshot.rejected.length };
    },
  });

  const aiQuery = useQuery({
    queryKey: ["commercial-alert-ai", effectiveOrgId, storeId, asOf, snapshotQuery.dataUpdatedAt],
    enabled: Boolean(gateway && snapshotQuery.data),
    retry: false,
    queryFn: () => {
      const report = snapshotQuery.data?.report;
      if (!report || !gateway) throw new Error("AI gateway is off");
      return requestCommercialAlertNarrative(report, gateway);
    },
  });

  const ai = !gateway
    ? { enabled: false as const }
    : {
        enabled: true as const,
        narrative: aiQuery.data && "narrative" in aiQuery.data ? aiQuery.data.narrative : null,
        error: aiQuery.isError,
      };

  return (
    <DashboardLayout>
      <div className="space-y-4">
        {isSuperAdmin && <OrgSelector />}
        {!effectiveOrgId ? (
          <div className="space-y-2"><h1 className="page-title">Alertes commerciales</h1><p className="text-sm text-muted-foreground">Sélectionnez une organisation pour calculer les alertes.</p></div>
        ) : snapshotQuery.isLoading ? (
          <div className="space-y-2"><h1 className="page-title">Alertes commerciales</h1><p className="text-sm text-muted-foreground" role="status">Calcul des alertes…</p></div>
        ) : snapshotQuery.isError ? (
          <div className="space-y-3">
            <h1 className="page-title">Alertes commerciales</h1>
            <div className="space-y-3" role="alert">
              <p className="text-sm">{extractErrorMessage(snapshotQuery.error)}</p>
              <Button type="button" variant="outline" onClick={() => snapshotQuery.refetch()}>Réessayer</Button>
            </div>
          </div>
        ) : snapshotQuery.data ? (
          <CommercialAlertsPanel report={snapshotQuery.data.report} rejectedCount={snapshotQuery.data.rejectedCount} ai={ai} />
        ) : null}
        {storeId && <p className="text-xs text-muted-foreground">Périmètre limité au magasin sélectionné.</p>}
      </div>
    </DashboardLayout>
  );
}
