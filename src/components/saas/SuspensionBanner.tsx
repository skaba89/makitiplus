import { AlertTriangle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useIsSuspended } from "@/hooks/useSaasBilling";

export function SuspensionBanner() {
  const { t } = useTranslation("billing");
  const { userRole } = useAuth();
  if (!useIsSuspended()) return null;
  return (
    <div role="alert" className="flex items-start gap-2 border-b border-destructive/30 bg-destructive-soft p-3 text-sm">
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" aria-hidden="true" />
      <div>
        <p className="font-medium">{t("saas.suspendedTitle")}</p>
        <p className="text-muted-foreground">{t("saas.suspendedText")}</p>
        {userRole === "admin" && (
          <Link to="/dashboard/billing" className="font-medium underline">
            {t("saas.seeInvoices")}
          </Link>
        )}
      </div>
    </div>
  );
}
