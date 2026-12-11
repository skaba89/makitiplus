import { useMemo, useRef, useState } from "react";
import { quoteSaleReturn, settlementFor, type RefundReceipt, type SalePaymentMethod, type SaleRecord, SaleReturnError } from "@/lib/saleReturn";
import { formatRefundReceipt } from "@/lib/refundReceipt";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export interface FoundSale {
  saleId: string;
  saleNumber: string;
  paymentMethod: SalePaymentMethod;
  totalMinor: number;
  lines: Array<{
    saleItemId: string;
    productId: string | null;
    productName: string;
    sold: number;
    totalMinor: number;
    returned: number;
    remaining: number;
  }>;
}

interface ReturnDeskProps {
  onFind: (saleNumber: string) => Promise<FoundSale | null>;
  onSubmit: (sale: FoundSale, lines: Array<{ saleItemId: string; quantity: number; restock: boolean }>, clientRequestId: string) => Promise<RefundReceipt>;
  formatAmount: (minor: number) => string;
  disabled?: boolean;
}

const settlementText = {
  cash: "Espèces sorties de la caisse",
  customer_credit: "Dette client réduite",
  tender: "Remboursement sur le moyen d'origine, sans impact caisse",
} as const;

function toRecord(sale: FoundSale): SaleRecord {
  return {
    id: sale.saleId,
    organizationId: "current",
    storeId: null,
    saleNumber: sale.saleNumber,
    paymentMethod: sale.paymentMethod,
    totalMinor: sale.totalMinor,
    customerId: null,
    lines: sale.lines.map((line) => ({
      id: line.saleItemId,
      productId: line.productId,
      productName: line.productName,
      quantity: line.sold,
      totalMinor: line.totalMinor,
    })),
  };
}

export function ReturnDesk({ onFind, onSubmit, formatAmount, disabled = false }: ReturnDeskProps) {
  const [saleNumber, setSaleNumber] = useState("");
  const [sale, setSale] = useState<FoundSale | null>(null);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [restock, setRestock] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<RefundReceipt | null>(null);
  const requestRef = useRef<{ fingerprint: string; id: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const requested = useMemo(() => {
    if (!sale) return [];
    return sale.lines.flatMap((line) => {
      const raw = quantities[line.saleItemId]?.trim() ?? "";
      if (!raw) return [];
      if (!/^\d+$/.test(raw)) return [{ saleItemId: line.saleItemId, quantity: Number.NaN, restock: restock[line.saleItemId] ?? true }];
      const quantity = Number(raw);
      if (quantity <= 0) return [];
      return [{ saleItemId: line.saleItemId, quantity, restock: restock[line.saleItemId] ?? true }];
    });
  }, [sale, quantities, restock]);

  const quote = useMemo(() => {
    if (!sale || !requested.length) return null;
    const already = new Map(sale.lines.map((line) => [line.saleItemId, line.returned]));
    try {
      return { value: quoteSaleReturn(toRecord(sale), already, requested), error: null as string | null };
    } catch (caught) {
      const message = caught instanceof SaleReturnError ? caught.message : "Demande de retour invalide";
      return { value: null, error: message };
    }
  }, [sale, requested]);

  async function search() {
    setError(null);
    setReceipt(null);
    setSale(null);
    try {
      const found = await onFind(saleNumber.trim());
      if (!found) {
        setError("Vente introuvable");
        return;
      }
      setSale(found);
      setQuantities({});
      setRestock({});
      requestRef.current = null;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Recherche impossible");
    }
  }

  async function submit() {
    if (!sale || !quote?.value) return;
    const lines = quote.value.lines.map((line) => ({
      saleItemId: line.saleItemId,
      quantity: line.quantity,
      restock: line.restock,
    }));
    const fingerprint = JSON.stringify(lines);
    if (!requestRef.current || requestRef.current.fingerprint !== fingerprint) {
      requestRef.current = { fingerprint, id: crypto.randomUUID() };
    }
    setBusy(true);
    setError(null);
    try {
      const next = await onSubmit(sale, lines, requestRef.current.id);
      requestRef.current = null;
      setReceipt(next);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Retour impossible");
    } finally {
      setBusy(false);
    }
  }

  const receiptText = receipt ? formatRefundReceipt(receipt) : "";

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Retour lié à une vente</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-2">
            <Label htmlFor="return-sale-number">Numéro de vente</Label>
            <Input id="return-sale-number" value={saleNumber} onChange={(event) => setSaleNumber(event.target.value)} disabled={disabled || busy} />
          </div>
          <Button type="button" onClick={() => { void search(); }} disabled={disabled || busy || !saleNumber.trim()}>Rechercher</Button>
        </CardContent>
      </Card>

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

      {sale && (
        <Card>
          <CardHeader>
            <CardTitle>Vente {sale.saleNumber}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">{settlementText[settlementFor(sale.paymentMethod)]}</p>
            <Button
              type="button"
              variant="outline"
              onClick={() => setQuantities(Object.fromEntries(sale.lines.map((line) => [line.saleItemId, String(line.remaining)])))}
              disabled={disabled || busy}
            >
              Retourner tout le reste
            </Button>
            {sale.lines.map((line) => (
              <div key={line.saleItemId} className="space-y-2 rounded-md border p-3">
                <p className="font-medium">{line.productName}</p>
                <p className="text-sm text-muted-foreground">Vendu {line.sold} · déjà retourné {line.returned} · maximum {line.remaining}</p>
                <div className="space-y-2">
                  <Label htmlFor={`qty-${line.saleItemId}`}>Quantité à retourner {line.productName}</Label>
                  <Input
                    id={`qty-${line.saleItemId}`}
                    inputMode="numeric"
                    value={quantities[line.saleItemId] ?? ""}
                    onChange={(event) => setQuantities((current) => ({ ...current, [line.saleItemId]: event.target.value }))}
                    disabled={disabled || busy || line.remaining <= 0}
                  />
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    id={`restock-${line.saleItemId}`}
                    checked={restock[line.saleItemId] ?? true}
                    onCheckedChange={(checked) => setRestock((current) => ({ ...current, [line.saleItemId]: checked }))}
                    disabled={disabled || busy}
                  />
                  <Label htmlFor={`restock-${line.saleItemId}`}>Remettre en stock</Label>
                </div>
              </div>
            ))}
            {quote?.error && <p role="alert" className="text-sm text-destructive">{quote.error}</p>}
            {quote?.value && (
              <div className="space-y-1 text-sm">
                {quote.value.lines.map((line) => (
                  <p key={line.saleItemId}>Remboursement {line.productName} : {formatAmount(line.refundMinor)}</p>
                ))}
                <p className="font-semibold">Total {formatAmount(quote.value.totalMinor)}</p>
              </div>
            )}
            <Button type="button" onClick={() => { void submit(); }} disabled={disabled || busy || !quote?.value}>Enregistrer le retour</Button>
          </CardContent>
        </Card>
      )}

      {receipt && (
        <Card>
          <CardHeader>
            <CardTitle>Reçu de remboursement</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <pre className="whitespace-pre-wrap text-sm">{receiptText}</pre>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                const blob = new Blob([receiptText], { type: "text/plain;charset=utf-8" });
                const url = URL.createObjectURL(blob);
                const link = document.createElement("a");
                link.href = url;
                link.download = `${receipt.returnNumber}.txt`;
                link.click();
                URL.revokeObjectURL(url);
              }}
            >
              Télécharger le reçu
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
