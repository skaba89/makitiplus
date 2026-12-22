import { useCallback, useEffect, useRef, useState } from "react";
import { DashboardLayout } from "@/components/dashboard/DashboardLayout";
import { useAuth } from "@/contexts/AuthContext";
import { useOrgSelector } from "@/hooks/useOrgSelector";
import { useOnlineStatus } from "@/contexts/OfflineContext";
import { getPendingMutations, rearmOneFailedMutation, isStockConflict, type QueuedMutation } from "@/lib/offlineQueue";
import { formatQueuedAmount, getQueuedSaleNumber, makeQueueCsv } from "@/lib/offlineQueueView";
import { MANAGEMENT_ROLES } from "@/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { AlertTriangle, Download, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";

export default function OfflineSalesQueue() {
  const { user, profile, userRole } = useAuth();
  const { effectiveOrgId } = useOrgSelector();
  const { i18n } = useTranslation();
  const en = i18n.language.toLowerCase().startsWith("en");
  const orgId = effectiveOrgId || profile?.organization_id;
  if (!userRole || !MANAGEMENT_ROLES.includes(userRole)) {
    return <DashboardLayout><p role="alert">{en ? "Access restricted." : "Accès restreint."}</p></DashboardLayout>;
  }

  return (
    <DashboardLayout>
      {user?.id && orgId ? (
        <LocalQueue key={JSON.stringify([user.id, orgId])} userId={user.id} orgId={orgId} en={en} />
      ) : (
        <p role="status">{en ? "Account or organization unavailable." : "Compte ou organisation indisponible."}</p>
      )}
    </DashboardLayout>
  );
}

// Remount on account or organization change so even an in-flight read from
// the previous scope cannot populate the new screen or its CSV export.
function LocalQueue({ userId, orgId, en }: { userId: string; orgId: string; en: boolean }) {
  const { isOnline, isSyncing, triggerSync } = useOnlineStatus();
  const latestRead = useRef(0);
  const [snapshot, setSnapshot] = useState<QueuedMutation[] | null>(null);
  const rows = snapshot ?? [];
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const request = ++latestRead.current;
    try {
      const all = await getPendingMutations();
      if (request !== latestRead.current) return;
      // IndexedDB belongs to the physical browser. Never display another
      // account's local entries after sign-out or organization switching.
      setSnapshot(all.filter((m) =>
        m.operation === "RPC" &&
        (m.rpcName === "create_sale_with_limit" || m.rpcName === "create_credit_sale_atomic" || m.rpcName === "create_sale_redeeming_loyalty" || m.rpcName === "increment_customer_credit_by_phone") &&
        m.userId === userId && m.organizationId === orgId
      ));
      setError(null);
    } catch {
      if (request !== latestRead.current) return;
      setSnapshot(null);
      setError(en ? "Unable to read local storage. Do not clear browser data." : "Lecture du stockage local impossible. Ne videz pas les données du navigateur.");
    }
  }, [userId, orgId, en]);

  useEffect(() => {
    void refresh();
    const interval = window.setInterval(() => { void refresh(); }, 10_000);
    return () => window.clearInterval(interval);
  }, [refresh]);

  const retryOne = async (row: QueuedMutation) => {
    if (!isOnline || busy || isSyncing) return;
    const stockReview = isStockConflict(row);
    if (stockReview && !window.confirm(en
      ? "Stock conflict: confirm you have checked the physical inventory and corrected the stock. Retrying never permits negative stock. Continue?"
      : "Conflit de stock : confirmez avoir vérifié l'inventaire physique et corrigé le stock. La relance n'autorise pas le stock négatif. Continuer ?"
    )) return;
    setBusy(true);
    try {
      // Identity and organization checked again in IndexedDB. Only a manager
      // who explicitly confirms review may retry a stock-conflicted sale.
      const rearmed = await rearmOneFailedMutation(row.id, userId, orgId, stockReview);
      if (!rearmed) throw new Error("Unable to rearm local entry");
      await triggerSync();
      await refresh();
    } catch {
      setError(en ? "Unable to retry this entry." : "Impossible de relancer cette opération.");
    } finally { setBusy(false); }
  };

  const exportCsv = () => {
    const csv = makeQueueCsv(rows);
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "makitiplus-offline-queue.csv";
    a.click();
    URL.revokeObjectURL(url);
  };
  const overdue = rows.filter(m => Date.now() - new Date(m.createdAt).getTime() > 86_400_000);
  const stockConflicts = rows.filter(isStockConflict);
  const overdueStockConflicts = stockConflicts.filter(m =>
    Date.now() - new Date(m.createdAt).getTime() > 86_400_000
  );
  return (
      <div className="space-y-6">
        <div>
          <h1 className="page-title">{en ? "Offline sales on this device" : "Ventes hors ligne de cet appareil"}</h1>
          <p className="text-sm text-muted-foreground">{en
            ? "Local pending sales and credits only. This is not a consolidated store-wide list."
            : "Ventes et crédits stockés localement uniquement. Ce n'est pas une liste consolidée des autres appareils."}</p>
        </div>
        {overdue.length > 0 && <div role="alert" className="border border-warning rounded p-3">
          <AlertTriangle className="inline h-4 w-4 mr-2" />
          {en ? `${overdue.length} entries are older than 24 hours.` : `${overdue.length} opération(s) en attente depuis plus de 24 h.`}
        </div>}
        {stockConflicts.length > 0 && <div role="alert" className="rounded border border-warning p-3 space-y-1">
          <p className="font-semibold">{en
            ? `${stockConflicts.length} offline stock conflict(s) require manager review`
            : `${stockConflicts.length} conflit(s) de stock à arbitrer par le responsable`}</p>
          <p className="text-sm">{en
            ? "These sales are preserved on this device, but have NOT been confirmed on the server. Check physical inventory, reconcile stock through the normal inventory workflow, then retry individually. Do not clear browser data."
            : "Ces ventes sont conservées sur cet appareil, mais NON confirmées sur le serveur. Vérifiez l'inventaire physique, régularisez le stock via la procédure habituelle, puis relancez individuellement. Ne videz pas les données du navigateur."}</p>
          {overdueStockConflicts.length > 0 && <p className="font-medium text-destructive">{en
            ? `${overdueStockConflicts.length} unresolved for more than 24 hours on this device`
            : `${overdueStockConflicts.length} conflit(s) non résolus depuis plus de 24 h sur cet appareil`}</p>}
        </div>}
        {error && <div role="alert" className="text-destructive">{error}</div>}
        <Card>
          <CardHeader>
            <CardTitle>{en ? "Local queue" : "File locale"}{snapshot !== null && ` (${rows.length})`}</CardTitle>
            <CardDescription>{en
              ? "Never clear site data while a sale is pending. Retrying may also synchronize other pending items."
              : "Ne supprimez jamais les données du navigateur pendant une vente en attente. Réessayer peut aussi synchroniser d'autres opérations en attente."}</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2 mb-4">
              <Button variant="outline" onClick={() => void refresh()}><RefreshCw className="h-4 w-4 mr-2" />{en ? "Refresh" : "Actualiser"}</Button>
              <Button variant="outline" onClick={exportCsv} disabled={rows.length === 0}><Download className="h-4 w-4 mr-2" />CSV</Button>
              <Button disabled={!isOnline || isSyncing || busy || rows.length === 0} onClick={() => void triggerSync()}>{en ? "Synchronize all" : "Tout synchroniser"}</Button>
            </div>
            <div className="overflow-x-auto rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" tabIndex={0}>
              <table className="min-w-full text-sm">
                <thead><tr className="border-b text-left">
                  <th className="p-2">{en ? "Sale / transaction" : "Vente / opération"}</th>
                  <th className="p-2">{en ? "Amount" : "Montant"}</th>
                  <th className="p-2">{en ? "Date" : "Date"}</th>
                  <th className="p-2">{en ? "Status" : "Statut"}</th>
                  <th className="p-2">{en ? "Attempts" : "Essais"}</th>
                  <th className="p-2">{en ? "Error" : "Erreur"}</th>
                  <th className="p-2">{en ? "Action" : "Action"}</th>
                </tr></thead>
                <tbody>{rows.map(row => <tr className="border-b" key={row.id}>
                  <td className="p-2">{getQueuedSaleNumber(row) || row.rpcName}</td>
                  <td className="p-2">{formatQueuedAmount(row)}</td>
                  <td className="p-2 whitespace-nowrap">{new Date(row.createdAt).toLocaleString(en ? "en-GB" : "fr-FR")}</td>
                  <td className="p-2">{isStockConflict(row)
                    ? (en ? "Stock conflict — review required" : "Conflit stock — arbitrage requis")
                    : row.status}</td>
                  <td className="p-2">{row.totalRetryCount ?? row.retryCount}</td>
                  <td className="p-2 max-w-xs break-words">{row.error || "—"}</td>
                  <td className="p-2">
                    <Button variant="outline" size="sm" onClick={() => void retryOne(row)}
                      disabled={row.status !== "failed" || !isOnline || busy || isSyncing}>
                      {isStockConflict(row)
                        ? (en ? "Review and retry" : "Vérifier et relancer")
                        : (en ? "Retry" : "Réessayer")}
                    </Button>
                  </td>
                </tr>)}</tbody>
              </table>
              {snapshot === null && !error && <p role="status">{en ? "Reading local queue…" : "Lecture de la file locale…"}</p>}
              {snapshot?.length === 0 && <p className="text-muted-foreground p-4">{en ? "No pending sales on this device." : "Aucune vente en attente sur cet appareil."}</p>}
            </div>
          </CardContent>
        </Card>
      </div>
  );
}
