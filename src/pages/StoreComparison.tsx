import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useOrgSelector } from "@/hooks/useOrgSelector";
import { OrgSelector } from "@/components/ui/org-selector";
import { FINANCIAL_ROLES } from "@/types";
import { logger } from "@/lib/logger";
import {
  comparisonPeriodRange,
  loadStoreComparison,
  type ComparisonPeriod,
} from "@/lib/loadStoreComparison";
import { DashboardLayout } from "@/components/dashboard/DashboardLayout";
import { StoreComparisonView, type StoreComparisonScreen } from "@/components/stores/StoreComparisonView";

/**
 * G16 display slice. Reads sales and expenses the signed-in user can already
 * read, for one organization, then groups them by the boutiques returned for
 * that organization. No RLS, role, or cross-organization change.
 */
export default function StoreComparison() {
  const { user, userRole } = useAuth();
  const { effectiveOrgId } = useOrgSelector();
  const [period, setPeriod] = useState<ComparisonPeriod>("month");
  const allowed = userRole !== null && FINANCIAL_ROLES.includes(userRole);

  const query = useQuery({
    queryKey: ["store-comparison", effectiveOrgId, period],
    enabled: allowed && !!user && !!effectiveOrgId,
    retry: 1,
    queryFn: async () => {
      if (!effectiveOrgId) throw new Error("organization required");
      const range = comparisonPeriodRange(period, new Date());
      try {
        return await loadStoreComparison({ organizationId: effectiveOrgId, ...range });
      } catch (error) {
        logger.warn("[StoreComparison] load failed", error);
        throw error;
      }
    },
  });

  let screen: StoreComparisonScreen;
  if (!allowed) screen = { status: "denied" };
  else if (!effectiveOrgId) screen = { status: "needs-org" };
  else if (query.isError) screen = { status: "error" };
  else if (!query.data) screen = { status: "loading" };
  else screen = { status: "ready", comparison: query.data };

  return (
    <DashboardLayout>
      <StoreComparisonView
        screen={screen}
        period={period}
        onPeriodChange={setPeriod}
        onRefresh={() => { void query.refetch(); }}
        orgSelector={<OrgSelector />}
      />
    </DashboardLayout>
  );
}
