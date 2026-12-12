import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  LIVE_COMMERCIAL_ALERTS,
  formatIntegerAmount,
  type CommercialAlert,
  type CommercialAlertReport,
} from "@/lib/commercialAlerts";

const DETECTOR_LABELS: Record<(typeof LIVE_COMMERCIAL_ALERTS)[number], string> = {
  sales_trend: "Tendance des ventes",
  negative_margin: "Marge négative",
  stockout_risk: "Risque de rupture",
  stock_rotation: "Rotation de stock",
  reorder_suggestion: "Suggestion de réapprovisionnement",
};

const ROTATION_LABEL = {
  slow: "Rotation lente",
  stable: "Rotation stable",
  fast: "Rotation rapide",
  not_applicable: "Rotation non calculée",
} as const;

function alertTitle(alert: CommercialAlert): string {
  switch (alert.kind) {
    case "sales_trend":
      return alert.direction === "falling" ? "Tendance des ventes en baisse" : "Tendance des ventes en hausse";
    case "negative_margin":
      return alert.source === "catalog" ? "Marge catalogue négative" : "Marge de vente négative";
    case "stockout_risk":
      if (alert.reason === "out_of_stock") return "Rupture de stock";
      if (alert.reason === "below_minimum") return "Stock sous le seuil";
      return "Couverture inférieure au délai fournisseur";
    case "stock_rotation":
      return alert.status === "slow" ? "Rotation lente" : "Rotation rapide";
    case "reorder_suggestion":
      return "Suggestion de réapprovisionnement";
  }
}

function alertDetail(alert: CommercialAlert): string {
  switch (alert.kind) {
    case "sales_trend":
      return `Période actuelle ${formatIntegerAmount(alert.currentMinor)}, précédente ${formatIntegerAmount(alert.previousMinor)}, écart ${formatIntegerAmount(alert.changeMinor)}.`;
    case "negative_margin":
      return `${alert.productName} : marge ${formatIntegerAmount(alert.marginMinor)}.`;
    case "stockout_risk":
      return `${alert.productName} : stock ${formatIntegerAmount(alert.stockQuantity)}, seuil ${formatIntegerAmount(alert.minStock)}.`;
    case "stock_rotation":
      return `${alert.productName} : ${formatIntegerAmount(alert.soldQuantity)} vendus pour ${formatIntegerAmount(alert.stockQuantity)} en stock.`;
    case "reorder_suggestion":
      return `${alert.productName} : quantité suggérée ${formatIntegerAmount(alert.quantity)}. Aucun bon de commande n'est créé.`;
  }
}

interface Props {
  report: CommercialAlertReport;
  rejectedCount: number;
  ai: { enabled: false } | { enabled: true; narrative: string | null; error: boolean };
  onAcknowledgeReorder?: (alert: Extract<CommercialAlert, { kind: "reorder_suggestion" }>) => void;
}

export function CommercialAlertsPanel({ report, rejectedCount, ai, onAcknowledgeReorder }: Props) {
  const [pending, setPending] = useState<Extract<CommercialAlert, { kind: "reorder_suggestion" }> | null>(null);
  const [checked, setChecked] = useState(false);
  const [confirmed, setConfirmed] = useState<ReadonlySet<string>>(new Set());
  const trendLabel = report.salesTrend.direction === "stable"
    ? "Tendance stable"
    : report.salesTrend.direction === "falling"
      ? "Tendance en baisse"
      : "Tendance en hausse";
  const visibleRotations = report.rotations.filter((row) => row.status !== "not_applicable");

  function closeDialog() {
    setPending(null);
    setChecked(false);
  }

  function confirmReorder() {
    if (!pending || !checked || pending.createsPurchaseOrder) return;
    onAcknowledgeReorder?.(pending);
    setConfirmed((current) => new Set(current).add(pending.productId));
    closeDialog();
  }

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold tracking-tight">Alertes commerciales</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          Calculées sur {report.periodDays} jours jusqu'au {report.asOf}, avec un délai fournisseur de {report.leadDays} jours.
          Montants entiers déjà enregistrés pour l'organisation. Aucun prix, stock, paiement ou écriture n'est modifié.
        </p>
        <ul className="flex flex-wrap gap-2" aria-label="Détecteurs actifs">
          {LIVE_COMMERCIAL_ALERTS.map((kind) => (
            <li key={kind}><Badge variant="secondary">{DETECTOR_LABELS[kind]} : actif</Badge></li>
          ))}
        </ul>
      </header>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">{trendLabel}</CardTitle>
        </CardHeader>
        <CardContent className="text-sm">
          <p className="tabular-nums">
            Ventes de la période : {formatIntegerAmount(report.salesTrend.currentMinor)}. Période précédente : {formatIntegerAmount(report.salesTrend.previousMinor)}.
          </p>
        </CardContent>
      </Card>

      {rejectedCount > 0 && (
        <p className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm" role="status">
          {rejectedCount} ligne{rejectedCount > 1 ? "s" : ""} ignorée{rejectedCount > 1 ? "s" : ""} : montant ou quantité non entier.
        </p>
      )}

      <section aria-label="Alertes" className="space-y-3">
        {report.alerts.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucune alerte sur cette période.</p>
        ) : (
          <ul className="space-y-3">
            {report.alerts.map((alert) => {
              const key = alert.kind === "sales_trend" ? alert.kind : `${alert.kind}-${alert.productId}-${"source" in alert ? alert.source : alert.kind}`;
              return (
                <li key={key} className="rounded-lg border p-4">
                  <p className="font-medium">{alertTitle(alert)}</p>
                  <p className="mt-1 text-sm text-muted-foreground [overflow-wrap:anywhere]">{alertDetail(alert)}</p>
                  {alert.kind === "reorder_suggestion" && (
                    confirmed.has(alert.productId) ? (
                      <p className="mt-3 text-sm" role="status">Confirmation enregistrée pour {alert.productName}. Aucun bon de commande n'a été créé.</p>
                    ) : (
                      <Button type="button" className="mt-3" variant="outline" onClick={() => { setChecked(false); setPending(alert); }}>
                        Confirmer la suggestion pour {alert.productName}
                      </Button>
                    )
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-label="Rotation des stocks" className="space-y-2">
        <h2 className="text-lg font-semibold">Rotation des stocks</h2>
        {visibleRotations.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucune rotation calculable.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {visibleRotations.map((row) => (
              <li key={row.productId} className="flex flex-col gap-1 p-3 sm:flex-row sm:items-center sm:justify-between">
                <span className="min-w-0 [overflow-wrap:anywhere]">{row.productName}</span>
                <span className="text-sm tabular-nums">{ROTATION_LABEL[row.status]} · vendus {formatIntegerAmount(row.soldQuantity)} · stock {formatIntegerAmount(row.stockQuantity)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Suggestion IA</CardTitle>
        </CardHeader>
        <CardContent className="text-sm">
          {ai.enabled ? (
            ai.error ? (
              <p>La passerelle n'a pas répondu. Les alertes déterministes restent affichées. Aucune écriture n'a été faite.</p>
            ) : ai.narrative ? (
              <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{ai.narrative}</p>
            ) : (
              <p>Passerelle configurée. La suggestion reste en lecture seule.</p>
            )
          ) : (
            <p>Arrêtée. Aucune passerelle n'est configurée. Cette voie ne modifie ni les prix, ni le stock, ni les paiements, ni les écritures.</p>
          )}
        </CardContent>
      </Card>

      <Dialog open={pending !== null} onOpenChange={(open) => { if (!open) closeDialog(); }}>
        <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Confirmation humaine requise</DialogTitle>
            <DialogDescription>
              Aucun bon de commande n'est créé sans cette confirmation explicite. Confirmer ici n'écrit ni prix, ni stock, ni paiement, ni bon de commande.
            </DialogDescription>
          </DialogHeader>
          {pending && (
            <div className="space-y-4">
              <p className="text-sm">{pending.productName} · quantité {formatIntegerAmount(pending.quantity)}</p>
              <div className="flex items-start gap-2">
                <Checkbox id="confirm-reorder" checked={checked} onCheckedChange={(value) => setChecked(value === true)} />
                <Label htmlFor="confirm-reorder">Je confirme explicitement cette suggestion de quantité.</Label>
              </div>
              <Button type="button" disabled={!checked} onClick={confirmReorder}>Enregistrer la confirmation</Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
