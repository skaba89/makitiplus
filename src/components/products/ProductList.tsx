import { useTranslation } from "react-i18next";
import { useState, memo } from "react";
import { ReorderEstimateDialog } from "./ReorderEstimateDialog";
import { WholesaleEstimateDialog } from "./WholesaleEstimateDialog";
import { Database } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Edit,
  Trash2,
  AlertTriangle,
  Printer,
  Warehouse,
  History,
  Package,
  Calendar,
  EyeOff,
  TrendingUp,
} from "lucide-react";
import { CategoryIcon } from "@/components/ui/category-icon";
import { BarcodeLabelPrinter } from "./BarcodeLabelPrinter";

import { useCurrency } from "@/hooks/useCurrency";
import { useDisplayCurrency } from "@/hooks/useDisplayCurrency";

type Product = Database["public"]["Tables"]["products"]["Row"] & {
  categories?: { name: string; color: string | null; icon: string | null } | null;
};

interface ProductListProps {
  products: Product[];
  onEdit: (product: Product) => void;
  onDelete: (id: string) => void;
  onStockAdjust: (product: Product) => void;
  onStockHistory: (product: Product) => void;
}

/**
 * Calcule le nombre de jours avant péremption.
 * Retourne null si pas de date de péremption.
 * Retourne un nombre négatif si déjà périmé.
 *
 * Fix timezone (audit produit du 2026-08-10, bug déjà documenté dans
 * STRATEGIC_AUDIT_AFRICA_WORLD_LEADER.md §2.6 : "impact nul en UTC+0 mais à
 * nettoyer") : `new Date("YYYY-MM-DD")` parse la chaîne comme minuit UTC, puis
 * `.setHours(0,0,0,0)` opère en heure LOCALE -- pour un fuseau à l'ouest de
 * UTC (Amériques), ça fait glisser la date d'un jour en arrière. product.
 * expiry_date est une colonne DATE (sans heure) : on découpe manuellement
 * "YYYY-MM-DD" en composants locaux plutôt que de passer par un parsing
 * UTC/local ambigu, ce qui rend la fonction correcte quel que soit le
 * fuseau horaire du navigateur.
 */
const daysUntilExpiry = (expiryDate: string | null): number | null => {
  if (!expiryDate) return null;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const [year, month, day] = expiryDate.split("-").map(Number);
  if (!year || !month || !day) return null;
  const expiry = new Date(year, month - 1, day);
  expiry.setHours(0, 0, 0, 0);
  const diffMs = expiry.getTime() - now.getTime();
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
};

export const ProductList = memo(({ products, onEdit, onDelete, onStockAdjust, onStockHistory }: ProductListProps) => {
  const { t } = useTranslation("products");
  useCurrency();
  const { formatDisplayPrice, isConverted } = useDisplayCurrency();
  const [labelProduct, setLabelProduct] = useState<Product | null>(null);
  const [reorderProduct, setReorderProduct] = useState<Product | null>(null);
  const [wholesaleProduct, setWholesaleProduct] = useState<Product | null>(null);

  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-3 sm:gap-4">
      {products.map((product) => {
        const actionLabel = (label: string) => `${label} — ${product.name}`;
        const isLowStock =
          product.min_stock_alert && product.stock_quantity <= product.min_stock_alert;
        const isOutOfStock = product.stock_quantity <= 0;
        const isActive = product.is_active !== false; // null ou true = actif
        const expiryDays = daysUntilExpiry(product.expiry_date);
        const isExpired = expiryDays !== null && expiryDays < 0;
        const isExpiringSoon = expiryDays !== null && expiryDays >= 0 && expiryDays <= 7;
        // Marge brute = prix de vente - coût d'achat (si coût renseigné)
        const costPrice = Number(product.cost_price || 0);
        const margin = costPrice > 0 ? product.price - costPrice : 0;
        const marginPct = costPrice > 0 && product.price > 0 ? Math.round((margin / product.price) * 100) : null;

        return (
          <Card
            key={product.id}
            data-testid={`catalog-product-card-${product.id}`}
            className={`card-elevated flex flex-col min-w-0 overflow-hidden p-2 transition-opacity motion-reduce:transition-none ${
              !isActive ? "opacity-60" : isOutOfStock ? "border-destructive/40" : ""
            }`}
          >
            <div className="aspect-[16/10] max-h-44 rounded-xl bg-muted flex items-center justify-center relative overflow-hidden">
              {product.image_url ? (
                <img
                  src={product.image_url}
                  alt={product.name}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-contain"
                />
              ) : (
                <Package className="h-10 w-10 text-muted-foreground" />
              )}
              {/* Stock + expiry + active badges overlay */}
              <div className="absolute top-2 right-2 flex flex-col gap-1 items-end">
                {!isActive && (
                  <Badge variant="secondary" className="text-xs bg-gray-500 text-white">
                    <EyeOff className="h-3 w-3 mr-1" />
                    Inactif
                  </Badge>
                )}
                {isOutOfStock ? (
                  <Badge variant="destructive" className="text-xs">
                    Rupture
                  </Badge>
                ) : isLowStock ? (
                  <Badge className="bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-100 text-xs">
                    <AlertTriangle className="h-3 w-3 mr-1" />
                    Bas
                  </Badge>
                ) : null}
                {isExpired && (
                  <Badge variant="destructive" className="text-xs">
                    <Calendar className="h-3 w-3 mr-1" />
                    Périmé
                  </Badge>
                )}
                {isExpiringSoon && (
                  <Badge className="bg-orange-100 text-orange-950 dark:bg-orange-950 dark:text-orange-100 text-xs">
                    <Calendar className="h-3 w-3 mr-1" />
                    {expiryDays === 0 ? "Auj." : `${expiryDays}j`}
                  </Badge>
                )}
              </div>
            </div>
            <CardContent className="flex flex-1 flex-col min-w-0 p-3">
              <div className="flex items-start justify-between gap-2 mb-2">
                <h3 className="font-semibold text-foreground [overflow-wrap:anywhere]">
                  {product.name}
                </h3>
              </div>

              {product.categories && (
                <Badge
                  variant="secondary"
                  className="mb-2 self-start max-w-full whitespace-normal text-left [overflow-wrap:anywhere]"
                >
                  <CategoryIcon iconName={product.categories.icon} className="h-3 w-3 mr-1" /> {product.categories.name}
                </Badge>
              )}

              <div className="flex flex-col items-start gap-1 mb-2">
                <span className="text-base sm:text-lg font-bold text-primary tabular-nums min-w-0 break-words">
                  {formatDisplayPrice(product.price, { showOriginal: isConverted })}
                </span>
                <span
                  className={`text-sm ${
                    isOutOfStock
                      ? "text-destructive font-bold"
                      : isLowStock
                      ? "text-warning font-medium"
                      : "text-muted-foreground"
                  }`}
                >
                  Stock: {product.stock_quantity} {product.unit || "unité(s)"}
                </span>
              </div>

              {/* Marge + péremption info */}
              <div className="flex flex-wrap items-center gap-1 mb-2 text-xs">
                {costPrice > 0 && (
                  <Badge variant="outline" className={`max-w-full whitespace-normal text-xs gap-1 [overflow-wrap:anywhere] ${margin < 0 ? "text-destructive border-destructive/30 bg-destructive/5" : "text-success border-success/20 bg-success/5"}`} title={`Coût: ${formatDisplayPrice(costPrice, { showOriginal: isConverted })}`}>
                    <TrendingUp className="h-3 w-3 shrink-0" />
                    Marge: {formatDisplayPrice(margin, { showOriginal: isConverted })} ({marginPct === null ? "—" : `${marginPct}%`})
                  </Badge>
                )}
                {product.expiry_date && !isExpired && !isExpiringSoon && (
                  <Badge variant="outline" className="text-xs gap-1" title={`Péremption: ${product.expiry_date}`}>
                    <Calendar className="h-3 w-3" />
                    {new Date(product.expiry_date).toLocaleDateString("fr-FR", { timeZone: "UTC" })}
                  </Badge>
                )}
              </div>

              {/* Stock management buttons */}
              <div className="flex gap-2 mt-auto pt-2 mb-2">
                <Button
                  variant="default"
                  size="sm"
                  className="flex-1 min-w-0 h-auto min-h-10 whitespace-normal gap-1"
                  aria-label={actionLabel(t("cardActions.stock"))}
                  onClick={() => onStockAdjust(product)}
                >
                  <Warehouse className="h-3.5 w-3.5" />
                  {t("cardActions.stock")}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1"
                  onClick={() => onStockHistory(product)}
                  aria-label={actionLabel(t("cardActions.history"))}
                >
                  <History className="h-3.5 w-3.5" />
                </Button>
              </div>

              {isActive && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full mb-2 h-auto min-h-10 whitespace-normal px-2 text-xs"
                    aria-label={actionLabel(t("cardActions.reorder"))}
                    onClick={() => setReorderProduct(product)}
                  >
                    {t("cardActions.reorder")}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full mb-2 h-auto min-h-10 whitespace-normal px-2 text-xs"
                    aria-label={actionLabel(t("cardActions.wholesale"))}
                    onClick={() => setWholesaleProduct(product)}
                  >
                    {t("cardActions.wholesale")}
                  </Button>
                </>
              )}
              {/* Edit / Delete buttons */}
              <div className="grid grid-cols-3 gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setLabelProduct(product)}
                  aria-label={actionLabel(t("cardActions.print"))}
                  title={t("cardActions.print")}
                >
                  <Printer className="h-4 w-4" />
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="min-w-0"
                  aria-label={actionLabel(t("cardActions.edit"))}
                  title={t("cardActions.edit")}
                  onClick={() => onEdit(product)}
                >
                  <Edit className="h-4 w-4" />
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive"
                  onClick={() => onDelete(product.id)}
                  aria-label={actionLabel(t("cardActions.delete"))}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </CardContent>
          </Card>
        );
      })}

      {reorderProduct && <ReorderEstimateDialog product={reorderProduct} onClose={() => setReorderProduct(null)} />}
      {wholesaleProduct && <WholesaleEstimateDialog product={wholesaleProduct} onClose={() => setWholesaleProduct(null)} />}
      {/* Barcode Label Printer */}
      {labelProduct && (
        <BarcodeLabelPrinter
          product={labelProduct}
          isOpen={!!labelProduct}
          onClose={() => setLabelProduct(null)}
        />
      )}
    </div>
  );
});