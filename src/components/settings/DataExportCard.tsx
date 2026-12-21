import { useState } from "react";
import { Download, Loader2, ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { useToast } from "@/hooks/use-toast";
import { isAdminRole } from "@/types";
import { reportError } from "@/lib/sentry";
import {
  DataExportError,
  exportOrganizationData,
  type ExportClient,
  type ExportProgress,
} from "@/lib/dataExport";

/** MKP-019 — export complet des données de l'organisation (administrateurs). */
export function DataExportCard() {
  const { user, profile, userRole } = useAuth();
  const { toast } = useToast();
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [running, setRunning] = useState(false);

  if (!isAdminRole(userRole) || !profile?.organization_id || !user) return null;
  const organizationId = profile.organization_id;
  const organizationName = profile.business_name ?? "";

  const client: ExportClient = {
    from: (table) =>
      supabase.from(table as never) as unknown as ReturnType<ExportClient["from"]>,
    insertAudit: ({ action, details }) =>
      supabase.from("user_audit_log").insert({
        action,
        details: details as never,
        actor_id: user.id,
        actor_name: profile.owner_name ?? user.email ?? null,
      }),
  };

  const run = async () => {
    setRunning(true);
    setProgress(null);
    try {
      const result = await exportOrganizationData(
        client,
        { id: organizationId, name: organizationName },
        setProgress,
      );
      const blob = new Blob([result.archive], { type: "application/zip" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = result.fileName;
      link.click();
      URL.revokeObjectURL(url);
      if (!result.completionLogged) {
        reportError(new Error("[MKP-019] Fin d'export non journalisée"));
      }
      const total = Object.values(result.counts).reduce((a, b) => a + b, 0);
      toast({
        title: "Export terminé",
        description: `${total.toLocaleString("fr-FR")} lignes exportées dans ${result.fileName}.`,
      });
    } catch (error) {
      const message =
        error instanceof DataExportError ? error.message : "Export impossible. Réessayez plus tard.";
      if (!(error instanceof DataExportError)) {
        reportError(error instanceof Error ? error : new Error(String(error)));
      }
      toast({ variant: "destructive", title: "Export interrompu", description: message });
    } finally {
      setRunning(false);
    }
  };

  const percent = progress ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <Card data-testid="data-export-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-primary" />
          Mes données
        </CardTitle>
        <CardDescription>
          Téléchargez toutes les données de votre organisation (produits, clients, dettes, ventes,
          dépenses, fournisseurs…) dans une archive ZIP de fichiers CSV, lisibles dans Excel ou
          LibreOffice. Vos données vous appartiennent : vous pouvez les récupérer à tout moment.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {running && progress && (
          <div className="space-y-2" aria-live="polite">
            <Progress value={percent} aria-label="Progression de l'export" />
            <p className="text-sm text-muted-foreground">
              {progress.label} : {progress.rows.toLocaleString("fr-FR")} lignes lues
              ({progress.done + 1}/{progress.total})
            </p>
          </div>
        )}
        <Button type="button" onClick={run} disabled={running} className="w-full sm:w-auto">
          {running ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Préparation de l'archive…
            </>
          ) : (
            <>
              <Download className="mr-2 h-4 w-4" />
              Exporter toutes mes données
            </>
          )}
        </Button>
        <p className="text-xs text-muted-foreground">
          L'export est inscrit dans l'historique d'audit. Gardez l'archive en lieu sûr : elle
          contient les coordonnées de vos clients.
        </p>
      </CardContent>
    </Card>
  );
}
