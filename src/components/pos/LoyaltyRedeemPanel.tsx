import { useEffect, useState } from "react";
import { Gift, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fetchLoyaltyQuote, maxUsablePoints, type LoyaltyQuote, type LoyaltyRedeem } from "@/lib/loyaltyRedeem";

interface LoyaltyRedeemPanelProps {
  customerPhone: string;
  /** Montant à payer AVANT remise fidélité. */
  amountDue: number;
  online: boolean;
  applied: LoyaltyRedeem | null;
  onApply: (redeem: LoyaltyRedeem | null) => void;
  formatPrice: (amount: number) => string;
}

/**
 * MKP-011 : le vendeur saisit le téléphone du client, voit son solde de
 * points et choisit combien en utiliser. En ligne uniquement : le solde est
 * vérifié et débité par le serveur dans la même transaction que la vente.
 */
export function LoyaltyRedeemPanel({ customerPhone, amountDue, online, applied, onApply, formatPrice }: LoyaltyRedeemPanelProps) {
  const phone = customerPhone.trim();
  const [quote, setQuote] = useState<LoyaltyQuote | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [points, setPoints] = useState("");

  useEffect(() => {
    setQuote(null);
    setFailed(false);
    if (!online || phone.replace(/\D/g, "").length < 8) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      setLoading(true);
      fetchLoyaltyQuote(phone)
        .then((q) => { if (!cancelled) setQuote(q); })
        .catch(() => { if (!cancelled) setFailed(true); })
        .finally(() => { if (!cancelled) setLoading(false); });
    }, 400);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [phone, online]);

  // Changer de client ou perdre la connexion annule les points appliqués.
  useEffect(() => {
    if (applied && (!online || !quote || !quote.available)) onApply(null);
  }, [applied, online, quote, onApply]);

  if (!online) {
    return phone ? (
      <p className="text-xs text-muted-foreground" data-testid="loyalty-offline">
        Points de fidélité : utilisables seulement avec une connexion.
      </p>
    ) : null;
  }
  if (loading) {
    return (
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="h-3 w-3 animate-spin" /> Recherche des points du client…
      </p>
    );
  }
  if (failed) return <p className="text-xs text-muted-foreground">Points du client indisponibles pour le moment.</p>;
  if (!quote || !quote.available) return null;

  const max = maxUsablePoints(quote.balance, quote.pointValue, amountDue + (applied ? applied.points * applied.pointValue : 0));
  const wanted = Number(points);
  const valid = Number.isSafeInteger(wanted) && wanted >= 1 && wanted <= max;

  return (
    <div className="space-y-2 rounded-xl border border-primary/30 bg-primary/5 p-3" data-testid="loyalty-redeem">
      <p className="flex items-center gap-2 text-sm font-medium">
        <Gift className="h-4 w-4" aria-hidden="true" />
        {quote.balance.toLocaleString("fr-FR")} points disponibles · 1 point = {formatPrice(quote.pointValue)}
      </p>
      {applied ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm" data-testid="loyalty-applied">
            {applied.points.toLocaleString("fr-FR")} points utilisés : remise de {formatPrice(applied.points * applied.pointValue)}
          </p>
          <Button type="button" variant="outline" size="sm" onClick={() => onApply(null)}>
            Retirer
          </Button>
        </div>
      ) : max > 0 ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1 space-y-1">
            <Label htmlFor="pos-loyalty-points">Points à utiliser (max {max.toLocaleString("fr-FR")})</Label>
            <Input
              id="pos-loyalty-points"
              type="number"
              inputMode="numeric"
              min={1}
              max={max}
              value={points}
              onChange={(e) => setPoints(e.target.value)}
              className="h-11"
            />
          </div>
          <Button type="button" variant="outline" className="h-11" onClick={() => setPoints(String(max))}>
            Max
          </Button>
          <Button
            type="button"
            className="h-11"
            disabled={!valid}
            onClick={() => onApply({ points: wanted, pointValue: quote.pointValue })}
            data-testid="loyalty-apply"
          >
            Utiliser
          </Button>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Pas assez de points pour cette vente.</p>
      )}
    </div>
  );
}
