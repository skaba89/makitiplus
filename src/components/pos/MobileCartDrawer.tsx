import { memo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Database } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Minus, Plus, Trash2, ShoppingCart } from "lucide-react";
import { useCurrency } from "@/hooks/useCurrency";

type Product = Database["public"]["Tables"]["products"]["Row"];

interface CartItem {
  product: Product;
  quantity: number;
}

interface MobileCartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  items: CartItem[];
  total: number;
  onUpdateQuantity: (productId: string, quantity: number) => void;
  onRemove: (productId: string) => void;
  onClear: () => void;
  onCheckout: () => void;
}

export const MobileCartDrawer = memo(({
  isOpen,
  onClose,
  items,
  total,
  onUpdateQuantity,
  onRemove,
  onClear,
  onCheckout,
}: MobileCartDrawerProps) => {
  const { formatPrice } = useCurrency();
  const { t } = useTranslation("pos");
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const [showClearConfirm, setShowClearConfirm] = useState(false);

  return (
    <Sheet open={isOpen} onOpenChange={onClose}>
      <SheetContent side="bottom" className="flex h-[85dvh] flex-col gap-0 rounded-t-2xl p-0 sm:h-[75dvh]">
        <SheetHeader className="border-b border-border px-4 pb-3 pt-4 text-left">
          <SheetTitle className="flex items-center gap-2">
            <ShoppingCart className="h-5 w-5" />
            Panier
            {itemCount > 0 && (
              <span className="bg-primary text-primary-foreground text-xs px-2 py-0.5 rounded-full tabular-nums">
                {itemCount}
              </span>
            )}
          </SheetTitle>
        </SheetHeader>

        {/* Articles */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4">
          {items.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center">
              <ShoppingCart className="h-12 w-12 text-muted-foreground/50 mb-4" />
              <p className="text-muted-foreground">Panier vide</p>
              <p className="text-sm text-muted-foreground">
                Cliquez sur un produit pour l'ajouter
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {items.map((item) => (
                <li key={item.product.id} className="flex items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <h4 className="text-sm font-semibold leading-snug line-clamp-2 [overflow-wrap:anywhere]">
                      {item.product.name}
                    </h4>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {formatPrice(item.product.price)} × {item.quantity}
                    </p>
                    <p className="text-sm font-bold tabular-nums">
                      {formatPrice(item.product.price * item.quantity)}
                    </p>
                  </div>

                  <div className="flex items-center rounded-lg border border-input bg-background">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-12 w-12 rounded-r-none"
                      onClick={() =>
                        onUpdateQuantity(item.product.id, item.quantity - 1)
                      }
                      aria-label="Diminuer la quantité"
                    >
                      <Minus className="h-4 w-4" />
                    </Button>
                    <span className="min-w-9 text-center text-base font-bold tabular-nums" aria-live="polite">
                      {item.quantity}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-12 w-12 rounded-l-none"
                      onClick={() =>
                        onUpdateQuantity(item.product.id, item.quantity + 1)
                      }
                      aria-label="Augmenter la quantité"
                    >
                      <Plus className="h-4 w-4" />
                    </Button>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-12 w-12 shrink-0 text-muted-foreground hover:bg-destructive-soft hover:text-destructive"
                    onClick={() => onRemove(item.product.id)}
                    aria-label="Supprimer du panier"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Pied fixe : total et encaissement */}
        {items.length > 0 && (
          <div className="space-y-3 border-t border-border bg-muted/30 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
            <div className="flex items-baseline justify-between gap-2">
              <Button
                variant="ghost"
                size="sm"
                className="-ml-2 text-muted-foreground hover:text-destructive"
                onClick={() => setShowClearConfirm(true)}
              >
                Vider le panier
              </Button>
              <span className="text-2xl font-bold tabular-nums [overflow-wrap:anywhere]">{formatPrice(total)}</span>
            </div>
            <Button
              className="h-14 w-full justify-between rounded-xl px-5 text-base"
              onClick={onCheckout}
            >
              <span className="font-semibold">{t("sahel.pay")}</span>
              <span className="font-bold tabular-nums [overflow-wrap:anywhere]">{formatPrice(total)}</span>
            </Button>
          </div>
        )}

        {/* Clear cart confirmation */}
        <AlertDialog open={showClearConfirm} onOpenChange={setShowClearConfirm}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Vider le panier ?</AlertDialogTitle>
              <AlertDialogDescription>
                Cette action supprimera tous les articles du panier.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Annuler</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={() => {
                  onClear();
                  setShowClearConfirm(false);
                }}
              >
                Vider
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </SheetContent>
    </Sheet>
  );
});
