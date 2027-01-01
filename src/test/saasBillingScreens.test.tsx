import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n/config";
import { MySaasInvoices } from "@/components/saas/MySaasInvoices";
import { SaasBillingPanel } from "@/components/saas/SaasBillingPanel";
import { SuspensionBanner } from "@/components/saas/SuspensionBanner";
import { invoiceBalance, type SaasInvoice } from "@/hooks/useSaasBilling";
import type { Plan } from "@/hooks/useSubscription";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  invoices: { data: [] as unknown, error: null as unknown },
  runs: { data: [] as unknown, error: null as unknown },
  auth: { user: { id: "u1" }, userRole: "admin", profile: { organization_id: "org-1" } },
  toast: vi.fn(),
  demo: false,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: mocks.rpc,
    from: () => ({ select: () => ({
      eq: () => ({ order: async () => mocks.invoices }),
      order: () => ({ limit: async () => mocks.runs }),
    }) }),
  },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => mocks.auth }));
vi.mock("@/contexts/DemoContext", () => ({ useDemo: () => ({ blockMutation: () => mocks.demo }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mocks.toast }) }));

const entry = (id: string, kind: string, side: string, amount: number, reverses: string | null = null) =>
  ({ id, kind, side, amount, entry_date: "2027-03-02", reverses, reference: null });
const invoice = (entries: unknown[] = []) => ({
  id: "inv-1", kind: "subscription", plan_id: "essentiel", period_start: "2027-03-01", period_end: "2027-03-31",
  due_date: "2027-03-01", amount: 195000, saas_invoice_entries: entries,
}) as SaasInvoice;
const account = {
  organization_id: "org-1", organization_name: "Boutique", plan_id: "essentiel", next_plan_id: null, service_end: null,
  suspended_on: null, state: "ok", overdue_days: 0, unpaid_count: 0, unpaid_amount: 0, overpaid_count: 0, anomaly_count: 0,
};

const show = (node: ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter>{node}</MemoryRouter>
  </QueryClientProvider>);
const panel = () => show(<SaasBillingPanel organizationId="org-1" organizationName="Boutique"
  plans={[{ id: "essentiel", currency: "GNF", price_monthly: 195000 }] as Plan[]} />);
const answers = (values: Record<string, unknown>) =>
  mocks.rpc.mockImplementation(async (name: string) => name in values
    ? { data: values[name], error: null }
    : { data: null, error: { code: "PGRST202", message: "absente" } });
const calls = (name: string) => mocks.rpc.mock.calls.filter(([called]) => called === name).map(([, args]) => args);

beforeEach(() => {
  mocks.rpc.mockReset();
  mocks.toast.mockReset();
  mocks.demo = false;
  mocks.invoices = { data: [], error: null };
  mocks.runs = { data: [{ ran_at: new Date().toISOString(), errors: [] }], error: null };
  mocks.auth.userRole = "admin";
});

describe("Solde d'une facture", () => {
  it("compte avoirs, paiements et annulations", () => {
    expect(invoiceBalance(invoice())).toEqual({ due: 195000, paid: 0, status: "unpaid" });
    expect(invoiceBalance(invoice([entry("a", "payment", "paid", 195000)])).status).toBe("paid");
    expect(invoiceBalance(invoice([entry("a", "payment", "paid", 195000), entry("b", "credit_note", "due", -95000)])))
      .toEqual({ due: 100000, paid: 195000, status: "overpaid" });
    expect(invoiceBalance(invoice([entry("a", "payment", "paid", 195000), entry("b", "reversal", "paid", -195000, "a")])).status).toBe("unpaid");
  });
});

describe("Boutique", () => {
  it("affiche le bandeau seulement si la base confirme la suspension", async () => {
    answers({ is_my_organization_suspended: true });
    show(<SuspensionBanner />);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("link")).toHaveAttribute("href", "/dashboard/billing");
  });

  it.each([{ is_my_organization_suspended: false }, {}])("n'affiche rien sinon (%j)", async (values) => {
    answers(values);
    show(<SuspensionBanner />);
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("montre ses factures sans aucune action", async () => {
    mocks.invoices = { data: [invoice()], error: null };
    show(<MySaasInvoices />);
    expect(await screen.findByText("Impayée")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("Super administrateur", () => {
  it("n'affiche pas le panneau si la base n'a pas la facturation", async () => {
    answers({});
    const { container } = panel();
    await waitFor(() => expect(calls("admin_saas_billing_overview")).toHaveLength(1));
    expect(container).toBeEmptyDOMElement();
  });

  it("demande confirmation et un forfait avant d'activer", async () => {
    answers({ admin_saas_billing_overview: [], admin_saas_billing_action: {} });
    panel();
    const enroll = await screen.findByRole("button", { name: "Activer la facturation" });
    await waitFor(() => expect(enroll).toBeEnabled());
    fireEvent.click(enroll);
    expect(screen.getByRole("button", { name: "Confirmer" })).toBeDisabled();
    expect(calls("admin_saas_billing_action")).toEqual([]);
  });

  it.each([
    ["jamais lancé", []],
    ["arrêté depuis deux jours", [{ ran_at: new Date(Date.now() - 48 * 3_600_000).toISOString(), errors: [] }]],
  ])("empêche d'activer un client si le traitement quotidien est %s", async (_, runs) => {
    mocks.runs = { data: runs, error: null };
    answers({ admin_saas_billing_overview: [] });
    panel();
    expect(await screen.findByRole("alert")).toHaveTextContent("traitement quotidien");
    expect(screen.getByRole("button", { name: "Activer la facturation" })).toBeDisabled();
  });

  it("signale les clients non traités", async () => {
    mocks.runs = { data: [{ ran_at: new Date().toISOString(), errors: [{ organization_id: "x", code: "22023" }] }], error: null };
    answers({ admin_saas_billing_overview: [] });
    panel();
    expect(await screen.findByRole("alert")).toHaveTextContent("1");
  });

  it("propose le reste à payer et garde la même clé si l'envoi est répété", async () => {
    answers({ admin_saas_billing_overview: [account] }); // l'enregistrement échoue
    mocks.invoices = { data: [invoice([entry("a", "payment", "paid", 95000)])], error: null };
    panel();
    fireEvent.click(await screen.findByRole("button", { name: "Paiement reçu" }));
    expect(screen.getByLabelText("Montant reçu (GNF)")).toHaveValue("100000");
    const confirm = within(screen.getByRole("dialog")).getByRole("button", { name: "Confirmer" });
    fireEvent.click(confirm);
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive" })));
    await waitFor(() => expect(confirm).toBeEnabled());
    fireEvent.click(confirm);
    await waitFor(() => expect(calls("admin_record_saas_entry")).toHaveLength(2));
    const [first, second] = calls("admin_record_saas_entry");
    expect(first).toMatchObject({ p_invoice_id: "inv-1", p_kind: "payment", p_amount: 100000 });
    expect(second.p_id).toBe(first.p_id);
  });

  it("rembourse un trop-perçu sans fournir de montant", async () => {
    answers({ admin_saas_billing_overview: [account], admin_record_saas_entry: { reactivated: false } });
    mocks.invoices = { data: [invoice([entry("a", "payment", "paid", 200000)])], error: null };
    panel();
    fireEvent.click(await screen.findByRole("button", { name: "Rembourser le trop-perçu" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmer" }));
    await waitFor(() => expect(calls("admin_record_saas_entry")[0]).toMatchObject({ p_kind: "refund", p_amount: null }));
  });

  it("n'enregistre rien en mode démo", async () => {
    mocks.demo = true;
    answers({ admin_saas_billing_overview: [account], admin_saas_billing_action: {} });
    panel();
    fireEvent.click(await screen.findByRole("button", { name: "Résilier" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmer" }));
    expect(calls("admin_saas_billing_action")).toEqual([]);
  });
});
