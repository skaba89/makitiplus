import { useCallback, useEffect, useRef, useState } from "react";
import { DashboardLayout } from "@/components/dashboard/DashboardLayout";
import { useAuth } from "@/contexts/AuthContext";
import { useOrgSelector } from "@/hooks/useOrgSelector";
import { supabase } from "@/integrations/supabase/client";
import type { DynamicSupabaseQuery } from "@/lib/supabaseDynamicQuery";
import { logger } from "@/lib/logger";
import { MANAGEMENT_ROLES } from "@/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { AlertTriangle, Download, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";

const VIEW = "offline_queue_supervision";
// Same 24 h threshold as the publication heartbeat window: a device that has
// not reported within it is considered silent, and an oldest pending mutation
// older than it is overdue.
const STALE_MS = 86_400_000;

interface SupervisionRow {
  store_id: string | null;
  store_name: string | null;
  devices_known: number;
  devices_reporting_24h: number;
  pending_mutations_total: number;
  oldest_pending_mutation_at: string | null;
  last_report_at: string | null;
}

/**
 * MKP-004: consolidated multi-device offline queue supervision. Reads the
 * tenant-scoped server view (security_invoker + table RLS), so the caller
 * never sees another organization: no organization_id is sent for scoping
 * beyond the org selector used by every dashboard page. This screen is
 * read-only — the local per-device queue stays in OfflineSalesQueue.
 */
export default function OfflineQueueSupervision() {
  const { user, profile, userRole } = useAuth();
  const { effectiveOrgId } = useOrgSelector();
  const { i18n } = useTranslation();
  const en = i18n.language.toLowerCase().startsWith("en");
  const orgId = effectiveOrgId || profile?.organization_id;
  if (!user?.id || !orgId || !userRole || !MANAGEMENT_ROLES.includes(userRole)) {
    return <DashboardLayout><p role="alert">{en ? "Access restricted." : "Accès restreint."}</p></DashboardLayout>;
  }

  // Remount before painting a different account. Rows and CSV must always
  // belong to the same selection, even while its first query is pending.
  return <ScopedSupervision key={JSON.stringify([user.id, orgId, userRole])} orgId={orgId} en={en} />;
}

function ScopedSupervision({ orgId, en }: { orgId: string; en: boolean }) {
  const request = useRef(0);
  const [rows, setRows] = useState<SupervisionRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    const current = ++request.current;
    setLoading(true);
    try {
      // The view is not in the generated types yet (fresh migration), so the
      // query goes through the dynamic-query adapter used everywhere else.
      const { data, error: queryError } = await (
        supabase.from(VIEW as never) as unknown as DynamicSupabaseQuery
      )
        .select("store_id,store_name,devices_known,devices_reporting_24h,pending_mutations_total,oldest_pending_mutation_at,last_report_at")
        .eq("organization_id", orgId)
        .order("pending_mutations_total", { ascending: false });
      if (current !== request.current) return;
      if (queryError) throw queryError;
      setRows((data as unknown as SupervisionRow[]) ?? []);
      setError(null);
    } catch (err) {
      if (current !== request.current) return;
      setRows([]);
      const message = (err as { message?: string })?.message ?? "";
      logger.debug(`[Supervision] consolidated view read failed: ${message}`);
      setError(en
        ? "Unable to read the consolidated supervision view. Devices only publish while signed in."
        : "Lecture de la vue de supervision consolidée impossible. Les appareils ne publient que lorsqu'ils sont connectés.");
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, [orgId, en]);

  useEffect(() => {
    void refresh();
    // Same cadence as the device publication heartbeat (30 s): the view
    // reflects what each device sees locally at those moments.
    const interval = window.setInterval(() => { void refresh(); }, 30_000);
    return () => {
      request.current++;
      window.clearInterval(interval);
    };
  }, [refresh]);

  const isSilent = (row: SupervisionRow) =>
    row.devices_known > 0 && (!row.last_report_at || Date.now() - new Date(row.last_report_at).getTime() > STALE_MS);
  const isOverdue = (row: SupervisionRow) =>
    !!row.oldest_pending_mutation_at && Date.now() - new Date(row.oldest_pending_mutation_at).getTime() > STALE_MS;
  const totalPending = rows.reduce((sum, r) => sum + (r.pending_mutations_total || 0), 0);
  const silentStores = rows.filter(isSilent);
  const overdueStores = rows.filter(isOverdue);

  const exportCsv = () => {
    const header = "store,pending_total,devices_reporting_24h,devices_known,oldest_pending_mutation_at,last_report_at";
    const lines = rows.map((r) => [
      `"${(r.store_name ?? "").replace(/"/g, '""')}"`,
      String(r.pending_mutations_total ?? 0),
      String(r.devices_reporting_24h ?? 0),
      String(r.devices_known ?? 0),
      r.oldest_pending_mutation_at ?? "",
      r.last_report_at ?? "",
    ].join(","));
    const csv = [header, ...lines].join("\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "makitiplus-offline-supervision.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <DashboardLayout>
      <div className="space-y-6 min-w-0">
        <div>
          <h1 className="page-title">{en ? "Offline sales — all devices" : "Ventes hors ligne — tous les appareils"}</h1>
          <p className="text-sm text-muted-foreground">{en
            ? "Consolidated server view, per store. Devices publish a snapshot of their local queue every 30 seconds while signed in."
            : "Vue serveur consolidée, par magasin. Chaque appareil publie un instantané de sa file locale toutes les 30 secondes lorsqu'il est connecté."}</p>
        </div>
        {silentStores.length > 0 && <div role="alert" className="border border-warning rounded p-3">
          <AlertTriangle className="inline h-4 w-4 mr-2" />
          {en
            ? `${silentStores.length} store(s) have not received any device report for more than 24 hours.`
            : `${silentStores.length} magasin(s) n'ont reçu aucun rapport d'appareil depuis plus de 24 h.`}
        </div>}
        {overdueStores.length > 0 && <div role="alert" className="rounded border border-warning p-3">
          <p className="font-semibold">{en
            ? `${overdueStores.length} store(s) have mutations pending for more than 24 hours`
            : `${overdueStores.length} magasin(s) ont des opérations en attente depuis plus de 24 h`}</p>
        </div>}
        {error && <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-destructive">{error}</div>}
        <Card>
          <CardHeader>
            <CardTitle>{en ? "Consolidated view" : "Vue consolidée"} ({rows.length})</CardTitle>
            <CardDescription>{en
              ? `Total pending across reporting devices: ${totalPending}. Read-only: retry and conflict review stay on each device's own screen.`
              : `Total en attente sur les appareils vivants : ${totalPending}. Lecture seule : la relance et l'arbitrage restent sur l'écran de chaque appareil.`}</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2 mb-4">
              <Button variant="outline" onClick={() => void refresh()} disabled={loading}>
                <RefreshCw className="h-4 w-4 mr-2" />{en ? "Refresh" : "Actualiser"}
              </Button>
              <Button variant="outline" onClick={exportCsv} disabled={rows.length === 0}><Download className="h-4 w-4 mr-2" />CSV</Button>
            </div>
            <div className="overflow-x-auto rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" tabIndex={0}>
              <table className="min-w-full text-sm">
                <thead><tr className="border-b text-left">
                  <th className="p-2">{en ? "Store" : "Magasin"}</th>
                  <th className="p-2">{en ? "Pending" : "En attente"}</th>
                  <th className="p-2">{en ? "Oldest pending" : "Plus ancienne"}</th>
                  <th className="p-2">{en ? "Devices (24 h)" : "Appareils (24 h)"}</th>
                  <th className="p-2">{en ? "Last report" : "Dernier rapport"}</th>
                  <th className="p-2">{en ? "Status" : "Statut"}</th>
                </tr></thead>
                <tbody>{rows.map(row => <tr className="border-b" key={row.store_id ?? "none"}>
                  <td className="p-2 [overflow-wrap:anywhere]">{row.store_name ?? (en ? "(no store)" : "(sans magasin)")}</td>
                  <td className="p-2 tabular-nums">{row.pending_mutations_total ?? 0}</td>
                  <td className="p-2 whitespace-nowrap">{row.oldest_pending_mutation_at ? new Date(row.oldest_pending_mutation_at).toLocaleString(en ? "en-GB" : "fr-FR") : "—"}</td>
                  <td className="p-2">{row.devices_reporting_24h ?? 0} / {row.devices_known ?? 0}</td>
                  <td className="p-2 whitespace-nowrap">{row.last_report_at ? new Date(row.last_report_at).toLocaleString(en ? "en-GB" : "fr-FR") : "—"}</td>
                  <td className="p-2">{isSilent(row)
                    ? (en ? "Silent > 24 h" : "Muet > 24 h")
                    : isOverdue(row)
                      ? (en ? "Overdue > 24 h" : "Retard > 24 h")
                      : (en ? "OK" : "OK")}</td>
                </tr>)}</tbody>
              </table>
              {!loading && !error && rows.length === 0 && <p className="text-muted-foreground p-4">{en
                ? "No device has reported yet for this organization."
                : "Aucun appareil n'a encore publié pour cette organisation."}</p>}
            </div>
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
}
