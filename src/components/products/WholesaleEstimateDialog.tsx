import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCurrency } from "@/hooks/useCurrency";

export function WholesaleEstimateDialog({ product, onClose }: {
  product: { name: string; stock_quantity: number; price: number; unit: string | null };
  onClose: () => void;
}) {
  const { formatPrice } = useCurrency();
  const [size, setSize] = useState("");
  const [count, setCount] = useState("");
  const [price, setPrice] = useState("");
  const n = Number(size), q = Number(count), p = Number(price);
  const units = n * q, total = p * q;
  const valid = [size, count, price].every(v => v.trim() !== "") &&
    Number.isSafeInteger(n) && n > 0 && Number.isSafeInteger(q) && q > 0 &&
    Number.isFinite(p) && p >= 0 && p <= 1_000_000_000 &&
    Number.isSafeInteger(units) && Number.isFinite(total) && total <= Number.MAX_SAFE_INTEGER;
  const retailTotal = units * product.price;
  const comparisonAvailable = valid && Number.isFinite(product.price) && product.price > 0 && Number.isFinite(retailTotal) && retailTotal <= Number.MAX_SAFE_INTEGER;
  const difference = retailTotal - total;
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Estimation de vente en gros</DialogTitle>
          <DialogDescription>{product.name} — simulation uniquement, sans vente ni mouvement de stock.</DialogDescription>
        </DialogHeader>
        <p className="text-sm">Stock affiché : {product.stock_quantity} {product.unit || "unité(s)"}</p>
        <p className="text-sm">Prix actuel par unité : {formatPrice(product.price)}</p>
        <div className="grid gap-3">
          <div><Label htmlFor="pack-size">Unités par conditionnement</Label><Input id="pack-size" type="number" min="1" step="1" value={size} onChange={e => setSize(e.target.value)} /></div>
          <div><Label htmlFor="pack-count">Nombre de conditionnements</Label><Input id="pack-count" type="number" min="1" step="1" value={count} onChange={e => setCount(e.target.value)} /></div>
          <div><Label htmlFor="pack-price">Prix par conditionnement (devise du produit)</Label><Input id="pack-price" type="number" min="0" step="any" value={price} onChange={e => setPrice(e.target.value)} /></div>
        </div>
        <div aria-live="polite" className="rounded-lg border bg-muted/40 p-4 space-y-2">
          {valid ? <>
            <p>Quantité totale : <strong>{units}</strong></p>
            <p>Prix unitaire indicatif : <strong>{formatPrice(p / n)}</strong></p>
            <p>Total indicatif : <strong>{formatPrice(total)}</strong></p>
            {comparisonAvailable && <div className="border-t pt-2 space-y-1">
              <p>Référence au détail : <strong>{formatPrice(retailTotal)}</strong></p>
              <p>{difference >= 0 ? "Économie indicative" : "Surcoût indicatif"} : <strong>{formatPrice(Math.abs(difference))}</strong></p>
            </div>}
            {units > product.stock_quantity && <p className="text-destructive">Quantité supérieure au stock affiché.</p>}
          </> : <p className="text-sm">Renseignez les quantités entières et un prix valide.</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
