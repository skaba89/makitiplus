import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { recommendReorder } from "@/lib/reorderRecommendation";

interface Props {
  product: { name: string; stock_quantity: number; unit: string | null };
  onClose: () => void;
}

export function ReorderEstimateDialog({ product, onClose }: Props) {
  const [demand, setDemand] = useState("");
  const [lead, setLead] = useState("");
  const [safety, setSafety] = useState("0");
  const [incoming, setIncoming] = useState("0");
  let estimate: number | null = null;
  if ([demand, lead, safety, incoming].every(value => value.trim() !== "")) {
    try {
      estimate = recommendReorder(product.stock_quantity, Number(demand), Number(lead), Number(safety), Number(incoming));
    } catch { /* Invalid inputs are not treated as a zero recommendation. */ }
  }
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Estimation de réapprovisionnement</DialogTitle>
          <DialogDescription>Simulation indicative pour {product.name}. Aucune commande ne sera créée.</DialogDescription>
        </DialogHeader>
        <p className="text-sm">Stock actuel : {product.stock_quantity} {product.unit || "unité(s)"}</p>
        <div className="grid gap-3">
          <div><Label htmlFor="reorder-demand">Demande quotidienne estimée</Label><Input id="reorder-demand" type="number" min="0" step="any" value={demand} onChange={e => setDemand(e.target.value)} /></div>
          <div><Label htmlFor="reorder-lead">Délai fournisseur (jours)</Label><Input id="reorder-lead" type="number" min="0" step="any" value={lead} onChange={e => setLead(e.target.value)} /></div>
          <div><Label htmlFor="reorder-safety">Stock de sécurité</Label><Input id="reorder-safety" type="number" min="0" step="any" value={safety} onChange={e => setSafety(e.target.value)} /></div>
          <div><Label htmlFor="reorder-incoming">Quantité déjà commandée</Label><Input id="reorder-incoming" type="number" min="0" step="any" value={incoming} onChange={e => setIncoming(e.target.value)} /></div>
        </div>
        <div className="rounded-lg border bg-muted/40 p-4" aria-live="polite">
          <p className="text-sm text-muted-foreground">Quantité conseillée</p>
          <p className="text-2xl font-bold tabular-nums">{estimate === null ? "—" : estimate}</p>
          {estimate === null && <p className="text-xs">Renseignez des valeurs valides et non négatives.</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
