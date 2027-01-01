/** Facturation mensuelle des abonnements : lecture, et opérations du super_admin (vérifiées par la base). */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";

export const SUSPENSION_KEY = "saas-suspended";
const KEY = "saas-billing";
const TODAY = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Conakry" }).format(new Date());

export interface BillingOverview {
  organization_id: string;
  organization_name: string;
  plan_id: string;
  next_plan_id: string | null;
  service_end: string | null;
  suspended_on: string | null;
  state: "ok" | "reminder_1" | "reminder_2" | "suspended";
  overdue_days: number;
  unpaid_count: number;
  unpaid_amount: number;
  overpaid_count: number;
  anomaly_count: number;
}

export interface InvoiceEntry {
  id: string;
  kind: "payment" | "refund" | "credit_note" | "reversal";
  side: "due" | "paid";
  amount: number;
  entry_date: string;
  reverses: string | null;
  reference: string | null;
}

export interface SaasInvoice {
  id: string;
  kind: "subscription" | "upgrade";
  plan_id: string;
  period_start: string;
  period_end: string;
  due_date: string;
  amount: number;
  saas_invoice_entries: InvoiceEntry[];
}

export function invoiceBalance(invoice: SaasInvoice) {
  const sum = (side: InvoiceEntry["side"]) =>
    invoice.saas_invoice_entries.filter((e) => e.side === side).reduce((total, e) => total + Number(e.amount), 0);
  const due = Number(invoice.amount) + sum("due");
  const paid = sum("paid");
  const status = paid < due ? "unpaid" : paid > due ? "overpaid" : "paid";
  return { due, paid, status } as const;
}

// Une base qui n'a pas encore la facturation répond par une erreur : rien ne s'affiche.
async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name as never, args as never);
  if (error) throw error;
  return data as T;
}

/** Vrai seulement si la base confirme la suspension ; une erreur ne bloque jamais la caisse. */
export function useIsSuspended(): boolean {
  const { user, userRole } = useAuth();
  const { data } = useQuery({
    queryKey: [SUSPENSION_KEY, user?.id],
    enabled: !!user && userRole !== "super_admin",
    queryFn: () => rpc<boolean>("is_my_organization_suspended"),
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
    gcTime: Infinity, // encore connu après une coupure du réseau
    retry: false,
  });
  return data === true;
}

export function useBillingOverview(enabled: boolean) {
  return useQuery({
    queryKey: [KEY, "overview"],
    enabled,
    queryFn: () => rpc<BillingOverview[]>("admin_saas_billing_overview"),
    retry: false,
  });
}

export interface BillingRun {
  ran_at: string;
  errors: { organization_id: string; code: string }[];
}

/** Dernier passage du traitement quotidien ; null s'il n'a jamais tourné. */
export function useLastBillingRun(enabled: boolean) {
  return useQuery({
    queryKey: [KEY, "last-run"],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("saas_billing_runs" as never)
        .select("ran_at, errors")
        .order("id", { ascending: false })
        .limit(1);
      if (error) throw error;
      return ((data as unknown as BillingRun[])[0] ?? null);
    },
    retry: false,
  });
}

export function useSaasInvoices(organizationId: string | null | undefined) {
  return useQuery({
    queryKey: [KEY, "invoices", organizationId],
    enabled: !!organizationId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("saas_invoices" as never)
        .select("*, saas_invoice_entries(*)")
        .eq("organization_id", organizationId as never)
        .order("period_start", { ascending: false });
      if (error) throw error;
      return data as unknown as SaasInvoice[];
    },
    retry: false,
  });
}

export type BillingAction = "enroll" | "change" | "cancel" | "resume";
export interface EntryInput {
  /** Clé fixée à l'ouverture du formulaire : un second envoi ne crée pas une seconde écriture. */
  id: string;
  invoiceId: string;
  kind: InvoiceEntry["kind"];
  amount?: number;
  entryDate?: string;
  reverses?: string;
  reference?: string;
}

export function useSaasBillingMutations() {
  const queryClient = useQueryClient();
  const onSettled = () =>
    Promise.all([KEY, "subscription", "all-orgs-with-subs"].map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
  const action = useMutation({
    mutationFn: (v: { organizationId: string; action: BillingAction; planId?: string }) =>
      rpc("admin_saas_billing_action", { p_organization_id: v.organizationId, p_action: v.action, p_plan_id: v.planId ?? null }),
    onSettled,
  });
  const entry = useMutation({
    mutationFn: (v: EntryInput) =>
      rpc<{ reactivated: boolean }>("admin_record_saas_entry", {
        p_id: v.id,
        p_invoice_id: v.invoiceId,
        p_kind: v.kind,
        p_amount: v.amount ?? null,
        p_entry_date: v.entryDate ?? TODAY(),
        p_reverses: v.reverses ?? null,
        p_reference: v.reference || null,
      }),
    onSettled,
  });
  return { action, entry, today: TODAY };
}
