import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useOrgSelector } from "@/hooks/useOrgSelector";
import { DataErrorNotice } from "@/components/shared/DataErrorNotice";
import { useCurrency } from "@/hooks/useCurrency";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { formatDate, formatDateTime } from "@/lib/utils";
import { ShoppingCart, ArrowUpRight, ArrowDownRight } from "lucide-react";
import { Customer } from "@/types";
import { Database } from "@/integrations/supabase/types";

interface Props {
  customer: Customer | null;
  isOpen: boolean;
  onClose: () => void;
}

export const CustomerDetailDialog = ({ customer, isOpen, onClose }: Props) => {
  const { user } = useAuth();
  const { effectiveOrgId } = useOrgSelector();
  const { formatPrice } = useCurrency();

  const { data: sales, isError: salesError, isPending: salesPending, refetch: retrySales } = useQuery({
    queryKey: ["customer-sales", customer?.id, user?.id, effectiveOrgId ?? null],
    queryFn: async () => {
      if (!customer) return [];
      const { data, error } = await supabase
        .from("sales")
        .select("*, sale_items(*)")
        .eq("customer_id", customer.id)
        .order("created_at", { ascending: false })
        .limit(20);
      if (error) throw error;
      return data;
    },
    enabled: !!customer && !!user && isOpen,
  });

  const { data: credits, isError: creditsError, isPending: creditsPending, refetch: retryCredits } = useQuery({
    queryKey: ["customer-credits", customer?.id, user?.id, effectiveOrgId ?? null],
    queryFn: async () => {
      if (!customer) return [];
      const { data, error } = await supabase
        .from("customer_credits")
        .select("*")
        .eq("customer_id", customer.id)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(50);
      if (error) throw error;
      return data;
    },
    enabled: !!customer && !!user && isOpen,
  });

  if (!customer) return null;

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{customer.name}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 bg-muted rounded-lg">
              <p className="text-xs text-muted-foreground">Achats totaux</p>
              <p className="font-bold">{formatPrice(Number(customer.total_purchases))}</p>
            </div>
            <div className="p-3 bg-destructive/10 rounded-lg">
              <p className="text-xs text-muted-foreground">Crédit en cours</p>
              <p className="font-bold text-destructive">{formatPrice(Number(customer.total_credit))}</p>
            </div>
          </div>

          {customer.phone && <p className="text-sm"><span className="text-muted-foreground">Tél:</span> {customer.phone}</p>}
          {customer.address && <p className="text-sm"><span className="text-muted-foreground">Adresse:</span> {customer.address}</p>}

          {/* Credit History */}
          {creditsError && <DataErrorNotice onRetry={() => { void retryCredits(); }} />}
          {creditsPending && <p role="status" className="text-sm text-muted-foreground">Chargement des crédits…</p>}
          {!creditsError && !creditsPending && credits?.length === 0 && <p className="text-sm text-muted-foreground">Aucun mouvement de crédit enregistré.</p>}
          {!creditsError && credits && credits.length > 0 && (
            <div>
              <h3 className="font-semibold mb-2">Historique des crédits</h3>
              <p className="text-xs text-muted-foreground mb-2">50 dernières opérations au maximum.</p>
              <div className="space-y-2 max-h-40 overflow-y-auto">
                {credits.map((c: Database["public"]["Tables"]["customer_credits"]["Row"]) => (
                  <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 p-3 bg-muted/50 rounded-lg text-sm">
                    <div className="flex items-center gap-2">
                      {c.type === "credit" ? (
                        <ArrowUpRight className="h-4 w-4 text-destructive" />
                      ) : (
                        <ArrowDownRight className="h-4 w-4 text-success" />
                      )}
                      <span>{c.description || (c.type === "credit" ? "Crédit" : "Paiement")}</span>
                    </div>
                    <div className="text-right tabular-nums break-words min-w-0">
                      <span className={c.type === "credit" ? "text-destructive" : "text-success"}>
                        {c.type === "credit" ? "+" : "-"}{formatPrice(Number(c.amount))}
                      </span>
                      <p className="text-xs text-muted-foreground">
                        {formatDate(c.created_at)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Purchase History */}
          <div>
            <h3 className="font-semibold mb-2">Derniers achats</h3>
            <p className="text-xs text-muted-foreground mb-2">20 derniers achats au maximum.</p>
            {salesError ? (
              <DataErrorNotice onRetry={() => { void retrySales(); }} />
            ) : salesPending ? (
              <p role="status" className="text-sm text-muted-foreground">Chargement des achats…</p>
            ) : sales && sales.length > 0 ? (
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {sales.map((sale: Database["public"]["Tables"]["sales"]["Row"] & { sale_items?: Database["public"]["Tables"]["sale_items"]["Row"][] }) => (
                  <div key={sale.id} className="p-3 bg-muted/50 rounded-lg">
                    <div className="flex justify-between items-center mb-1">
                      <span className="text-sm font-medium">{sale.sale_number}</span>
                      <Badge variant="outline">{formatPrice(sale.total_amount)}</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(sale.created_at)}
                    </p>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {sale.sale_items?.map((item: Database["public"]["Tables"]["sale_items"]["Row"]) => item.product_name).join(", ")}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-6 text-muted-foreground">
                <ShoppingCart className="h-8 w-8 mx-auto mb-2 opacity-50" />
                <p className="text-sm">Aucun achat enregistré</p>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
