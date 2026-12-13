import { useEffect, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useOrgSelector } from "@/hooks/useOrgSelector";
import { DataErrorNotice } from "@/components/shared/DataErrorNotice";
import { useCurrency } from "@/hooks/useCurrency";
import { useToast } from "@/hooks/use-toast";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDate, formatDateTime } from "@/lib/utils";
import { formatCalendarDate } from "@/lib/creditSchedule";
import { ShoppingCart, ArrowUpRight, ArrowDownRight } from "lucide-react";
import { Customer, MANAGEMENT_ROLES } from "@/types";
import { Database } from "@/integrations/supabase/types";

const CREDIT_PAGE_SIZE = 50;
type CreditCursor = { created_at: string; id: string };

function DueDateEditor({ creditId, dueDate }: { creditId: string; dueDate: string | null }) {
  const { t } = useTranslation("customers");
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [value, setValue] = useState(dueDate ?? "");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    setValue(dueDate ?? "");
  }, [dueDate]);

  const save = async (next: string | null) => {
    setPending(true);
    const { error } = await supabase.rpc("set_credit_due_date", {
      p_credit_id: creditId,
      p_due_date: next,
    });
    setPending(false);
    if (error) {
      toast({ variant: "destructive", title: t("toasts.genericErrorTitle"), description: t("history.error") });
      return;
    }
    toast({ title: t("history.saved") });
    await queryClient.invalidateQueries({ queryKey: ["customer-credits"] });
    await queryClient.invalidateQueries({ queryKey: ["credit-receivables"] });
  };

  return (
    <div className="flex flex-wrap items-end gap-2 mt-2 w-full">
      <div className="space-y-1">
        <Label htmlFor={`credit-due-${creditId}`} className="text-xs">{t("history.dueDateLabel")}</Label>
        <Input
          id={`credit-due-${creditId}`}
          type="date"
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
      </div>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={pending || value === "" || value === (dueDate ?? "")}
        onClick={() => { void save(value); }}
      >
        {t("history.saveDueDate")}
      </Button>
      {dueDate && (
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => { void save(null); }}>
          {t("history.clearDueDate")}
        </Button>
      )}
    </div>
  );
}

interface Props {
  customer: Customer | null;
  isOpen: boolean;
  onClose: () => void;
}

export const CustomerDetailDialog = ({ customer, isOpen, onClose }: Props) => {
  const { user, userRole } = useAuth();
  const { t } = useTranslation("customers");
  const { effectiveOrgId } = useOrgSelector();
  const { formatPrice } = useCurrency();
  const canEditDueDate = userRole !== null && MANAGEMENT_ROLES.includes(userRole);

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

  const history = useInfiniteQuery({
    queryKey: ["customer-credits", "history", customer?.id, user?.id, effectiveOrgId ?? null],
    initialPageParam: null as CreditCursor | null,
    queryFn: async ({ pageParam }) => {
      if (!customer) return { rows: [], next: undefined };
      const query = supabase
        .from("customer_credits")
        .select("*")
        .eq("customer_id", customer.id)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false });
      // Keep the database timestamp precision and break ties with the UUID.
      if (pageParam) {
        const { created_at, id } = pageParam;
        query.or(`created_at.lt."${created_at}",and(created_at.eq."${created_at}",id.lt.${id})`);
      }
      const { data, error } = await query.limit(CREDIT_PAGE_SIZE + 1);
      if (error) throw error;
      const rows = data.slice(0, CREDIT_PAGE_SIZE);
      const last = rows[rows.length - 1];
      const next = data.length > CREDIT_PAGE_SIZE ? { created_at: last.created_at, id: last.id } : undefined;
      return { rows, next };
    },
    getNextPageParam: (page) => page.next,
    enabled: !!customer && !!user && isOpen,
  });
  const credits = history.data?.pages.flatMap((page) => page.rows);
  const creditsError = history.isError && !history.isFetchNextPageError;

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
          <p className="text-sm">
            <span className="text-muted-foreground">{t("detail.ceiling")}: </span>
            {customer.credit_ceiling == null ? t("detail.noCeiling") : formatPrice(customer.credit_ceiling)}
          </p>
          <p className="text-sm">
            <span className="text-muted-foreground">{t("detail.term")}: </span>
            {customer.credit_term_days == null ? t("detail.noTerm") : t("detail.termDays", { count: customer.credit_term_days })}
          </p>

          {creditsError && <DataErrorNotice onRetry={() => { void history.refetch(); }} />}
          {history.isPending && <p role="status" className="text-sm text-muted-foreground">{t("history.loading")}</p>}
          {!creditsError && !history.isPending && credits?.length === 0 && <p className="text-sm text-muted-foreground">{t("history.empty")}</p>}
          {!creditsError && credits && credits.length > 0 && (
            <div>
              <h3 className="font-semibold mb-2">{t("history.title")}</h3>
              <p role="status" className="text-xs text-muted-foreground mb-2">{t("history.loaded", { count: credits.length })}</p>
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {credits.map((c: Database["public"]["Tables"]["customer_credits"]["Row"]) => (
                  <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 p-3 bg-muted/50 rounded-lg text-sm">
                    <div className="flex items-center gap-2 min-w-0">
                      {c.type === "credit" ? (
                        <ArrowUpRight className="h-4 w-4 text-destructive" />
                      ) : (
                        <ArrowDownRight className="h-4 w-4 text-success" />
                      )}
                      <span className="[overflow-wrap:anywhere]">{c.description || (c.type === "credit" ? t("history.credit") : t("history.payment"))}</span>
                    </div>
                    <div className="text-right tabular-nums break-words min-w-0">
                      <span className={c.type === "credit" ? "text-destructive" : "text-success"}>
                        {c.type === "credit" ? "+" : "-"}{formatPrice(Number(c.amount))}
                      </span>
                      <p className="text-xs text-muted-foreground">
                        {formatDate(c.created_at)}
                      </p>
                      {c.type === "credit" && (
                        <p className="text-xs text-muted-foreground">
                          {c.due_date ? formatCalendarDate(c.due_date) : t("history.noDueDate")}
                        </p>
                      )}
                      {c.type === "credit" && c.open_amount != null && (
                        <p className="text-xs text-muted-foreground">{t("history.openAmount", { amount: formatPrice(c.open_amount) })}</p>
                      )}
                    </div>
                    {canEditDueDate && c.type === "credit" && (
                      <DueDateEditor creditId={c.id} dueDate={c.due_date} />
                    )}
                  </div>
                ))}
              </div>
              {history.isFetchNextPageError ? (
                <div role="alert">
                  <p className="text-sm text-destructive">{t("history.olderError")}</p>
                  <Button variant="outline" onClick={() => void history.fetchNextPage()}>{t("history.retry")}</Button>
                </div>
              ) : history.hasNextPage && (
                <Button variant="outline" className="mt-2" disabled={history.isFetching} onClick={() => void history.fetchNextPage()}>
                  {history.isFetchingNextPage ? t("history.loading") : t("history.older")}
                </Button>
              )}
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
