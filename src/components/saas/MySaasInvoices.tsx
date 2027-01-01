import { useTranslation } from "react-i18next";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SaasInvoiceList } from "@/components/saas/SaasInvoiceList";
import { useAuth } from "@/contexts/AuthContext";
import { useSaasInvoices } from "@/hooks/useSaasBilling";

/** Factures d'abonnement vues par l'administrateur de la boutique. Rien si elle n'est pas facturée ici. */
export function MySaasInvoices() {
  const { t } = useTranslation("billing");
  const { profile } = useAuth();
  const { data } = useSaasInvoices(profile?.organization_id);
  if (!data?.length) return null;
  return (
    <Card>
      <CardHeader><CardTitle>{t("saas.myInvoices")}</CardTitle></CardHeader>
      <CardContent><SaasInvoiceList invoices={data} /></CardContent>
    </Card>
  );
}
