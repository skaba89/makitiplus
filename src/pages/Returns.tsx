import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { DashboardLayout } from "@/components/dashboard/DashboardLayout";
import { ReturnDesk, type FoundSale } from "@/components/returns/ReturnDesk";
import { useDemo } from "@/contexts/DemoContext";
import { useOnlineStatus } from "@/contexts/OfflineContext";
import { useToast } from "@/hooks/use-toast";
import { useCurrency } from "@/hooks/useCurrency";
import { supabase } from "@/integrations/supabase/client";
import { formatRefundReceipt } from "@/lib/refundReceipt";
import type { RefundReceipt, SalePaymentMethod } from "@/lib/saleReturn";

const METHODS: readonly SalePaymentMethod[] = ["cash", "wave", "orange_money", "mtn_money", "moov_money", "mpesa", "card", "credit"];

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function integer(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) ? value : null;
}

function parseSale(value: unknown): FoundSale {
  const row = asRecord(value);
  const lines = Array.isArray(row?.lines) ? row.lines : null;
  const method = row?.payment_method;
  if (!row || typeof row.sale_id !== "string" || typeof row.sale_number !== "string" || typeof method !== "string" || !METHODS.includes(method as SalePaymentMethod) || integer(row.total_minor) === null || !lines) {
    throw new Error("Réponse de vente illisible");
  }
  return {
    saleId: row.sale_id,
    saleNumber: row.sale_number,
    paymentMethod: method as SalePaymentMethod,
    totalMinor: integer(row.total_minor)!,
    lines: lines.map((line) => {
      const item = asRecord(line);
      const sold = integer(item?.sold);
      const totalMinor = integer(item?.total_minor);
      const returned = integer(item?.returned);
      const remaining = integer(item?.remaining);
      if (!item || typeof item.sale_item_id !== "string" || typeof item.product_name !== "string" || sold === null || totalMinor === null || returned === null || remaining === null) {
        throw new Error("Réponse de vente illisible");
      }
      return {
        saleItemId: item.sale_item_id,
        productId: typeof item.product_id === "string" ? item.product_id : null,
        productName: item.product_name,
        sold,
        totalMinor,
        returned,
        remaining,
      };
    }),
  };
}

function parseReceipt(value: unknown): RefundReceipt {
  const row = asRecord(value);
  const lines = Array.isArray(row?.lines) ? row.lines : null;
  if (!row || row.kind !== "refund" || typeof row.return_id !== "string" || typeof row.return_number !== "string" || typeof row.sale_id !== "string" || typeof row.sale_number !== "string" || typeof row.organization_id !== "string" || typeof row.settlement !== "string" || typeof row.payment_method !== "string" || integer(row.total_minor) === null || typeof row.created_at !== "string" || !lines) {
    throw new Error("Reçu de remboursement illisible");
  }
  if (!METHODS.includes(row.payment_method as SalePaymentMethod)) throw new Error("Reçu de remboursement illisible");
  if (row.settlement !== "cash" && row.settlement !== "customer_credit" && row.settlement !== "tender") throw new Error("Reçu de remboursement illisible");
  return {
    kind: "refund",
    returnId: row.return_id,
    returnNumber: row.return_number,
    saleId: row.sale_id,
    saleNumber: row.sale_number,
    organizationId: row.organization_id,
    settlement: row.settlement,
    paymentMethod: row.payment_method as SalePaymentMethod,
    totalMinor: integer(row.total_minor)!,
    createdAt: row.created_at,
    lines: lines.map((line) => {
      const item = asRecord(line);
      const quantity = integer(item?.quantity);
      const refundMinor = integer(item?.refund_minor);
      if (!item || typeof item.sale_item_id !== "string" || typeof item.product_name !== "string" || quantity === null || refundMinor === null || typeof item.restock !== "boolean") {
        throw new Error("Reçu de remboursement illisible");
      }
      return { saleItemId: item.sale_item_id, productName: item.product_name, quantity, refundMinor, restock: item.restock };
    }),
  };
}

export default function Returns() {
  const { isOnline } = useOnlineStatus();
  const { t } = useTranslation();
  const { blockMutation } = useDemo();
  const { formatPrice } = useCurrency();
  const { toast } = useToast();
  const [recent, setRecent] = useState<RefundReceipt[]>([]);

  const loadRecent = useCallback(async () => {
    const { data, error } = await supabase.rpc("list_sale_returns", { p_limit: 20 });
    if (error) return;
    const rows = Array.isArray(data) ? data : [];
    setRecent(rows.flatMap((row) => {
      try { return [parseReceipt(row)]; } catch { return []; }
    }));
  }, []);

  useEffect(() => { if (isOnline) void loadRecent(); }, [isOnline, loadRecent]);

  return (
    <DashboardLayout>
      <div className="mx-auto max-w-3xl space-y-6 p-4">
        <div>
          <h1 className="text-2xl font-bold">Retours et remboursements</h1>
          <p className="text-sm text-muted-foreground">Le montant vient de l'historique de la vente. La caisse ou le crédit client est mis à jour selon le règlement d'origine.</p>
        </div>
        {!isOnline && <p role="status" className="text-sm text-destructive">Les retours exigent une connexion. Ils ne sont pas mis en file hors-ligne.</p>}
        <ReturnDesk
          disabled={!isOnline}
          formatAmount={formatPrice}
          onFind={async (saleNumber) => {
            const { data, error } = await supabase.rpc("find_sale_for_return", { p_sale_number: saleNumber });
            if (error) throw new Error(error.message);
            if (data == null) return null;
            return parseSale(data);
          }}
          onSubmit={async (sale, lines, clientRequestId) => {
            if (blockMutation(t("demo.actions.recordReturn"))) throw new Error("Mode démo");
            const { data, error } = await supabase.rpc("create_sale_return", {
              p_sale_id: sale.saleId,
              p_client_request_id: clientRequestId,
              p_lines: lines.map((line) => ({
                sale_item_id: line.saleItemId,
                quantity: line.quantity,
                restock: line.restock,
              })),
            });
            if (error) throw new Error(error.message);
            const receipt = parseReceipt(data);
            toast({ title: "Retour enregistré", description: receipt.returnNumber });
            await loadRecent();
            return receipt;
          }}
        />
        {recent.length > 0 && (
          <section className="space-y-2">
            <h2 className="font-semibold">Derniers remboursements</h2>
            {recent.map((receipt) => (
              <pre key={receipt.returnId} className="whitespace-pre-wrap rounded-md bg-muted p-3 text-xs">{formatRefundReceipt(receipt)}</pre>
            ))}
          </section>
        )}
      </div>
    </DashboardLayout>
  );
}
