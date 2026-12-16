import { memo } from "react";
import { useTranslation } from "react-i18next";
import { Database } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";
import { useCurrency } from "@/hooks/useCurrency";
import { cn } from "@/lib/utils";

type Product = Database["public"]["Tables"]["products"]["Row"] & {
  categories?: { name: string; color: string | null; icon: string | null } | null;
};

/** Seuil d'affichage « stock bas » sur la tuile (purement visuel). */
const LOW_STOCK_THRESHOLD = 5;

/** Deux initiales lisibles quand le produit n'a pas de photo (cas le plus courant). */
function productInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter((word) => /\p{L}|\p{N}/u.test(word));
  const letters = words.length >= 2 ? words[0][0] + words[1][0] : (words[0] ?? "?").slice(0, 2);
  return letters.toLocaleUpperCase();
}

// ——— Tuile produit mémoïsée ———
// Seule la tuile dont la quantité au panier change est re-rendue.
const ProductCard = memo(({
  product,
  formattedPrice,
  inCart,
  onAddToCart,
}: {
  product: Product;
  formattedPrice: string;
  inCart: number;
  onAddToCart: (product: Product) => void;
}) => {
  const { t } = useTranslation("pos");
  const outOfStock = product.stock_quantity <= 0;
  const lowStock = !outOfStock && product.stock_quantity <= LOW_STOCK_THRESHOLD;
  const accent = product.categories?.color || undefined;

  return (
    <div
      role="button"
      aria-disabled={outOfStock}
      tabIndex={outOfStock ? -1 : 0}
      aria-label={`${product.name} — ${formattedPrice}${outOfStock ? " — Rupture" : ""}`}
      data-testid={`product-card-${product.id}`}
      className={cn(
        "group relative flex min-h-[9.5rem] cursor-pointer flex-col overflow-hidden rounded-xl border border-border bg-card text-left",
        "transition-[border-color,box-shadow,transform] duration-fast ease-out hover:border-primary/40 hover:shadow-soft active:scale-[0.97]",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transform-none",
        inCart > 0 && "border-primary/60 ring-1 ring-primary/30",
        outOfStock && "pointer-events-none opacity-55",
      )}
      onClick={() => !outOfStock && onAddToCart(product)}
      onKeyDown={(e) => {
        if ((e.key === "Enter" || e.key === " ") && !outOfStock) {
          e.preventDefault();
          onAddToCart(product);
        }
      }}
    >
      {/* Visuel : photo ou initiales, liseré couleur de catégorie */}
      <div className="relative flex aspect-[16/10] items-center justify-center overflow-hidden bg-muted">
        {product.image_url ? (
          <img
            src={product.image_url}
            alt=""
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover"
          />
        ) : (
          <span aria-hidden="true" className="text-2xl font-bold tracking-tight text-muted-foreground/70">
            {productInitials(product.name)}
          </span>
        )}
        {accent && (
          <span aria-hidden="true" className="absolute inset-x-0 top-0 h-1" style={{ backgroundColor: accent }} />
        )}
        {inCart > 0 && (
          <span
            className="absolute right-2 top-2 flex h-7 min-w-7 items-center justify-center rounded-full bg-primary px-2 text-xs font-bold tabular-nums text-primary-foreground shadow-sm"
            aria-label={t("sahel.inCart", { count: inCart })}
          >
            {inCart}
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-1 p-2.5 sm:p-3">
        <h3 className="line-clamp-2 text-sm font-semibold leading-snug [overflow-wrap:anywhere]" title={product.name}>
          {product.name}
        </h3>
        <div className="mt-auto flex flex-wrap items-end justify-between gap-x-2 gap-y-1">
          <span className="min-w-0 text-base font-bold tabular-nums text-foreground [overflow-wrap:anywhere]">
            {formattedPrice}
          </span>
          {outOfStock ? (
            <span className="rounded-md bg-destructive-soft px-1.5 py-0.5 text-[11px] font-semibold text-destructive">
              {t("sahel.outOfStock")}
            </span>
          ) : lowStock ? (
            <span className="rounded-md bg-warning-soft px-1.5 py-0.5 text-[11px] font-semibold text-warning">
              {t("sahel.lowStock", { count: product.stock_quantity })}
            </span>
          ) : (
            <span className="text-[11px] tabular-nums text-muted-foreground">
              {t("sahel.stock", { count: product.stock_quantity })}
            </span>
          )}
        </div>
      </div>
    </div>
  );
});

ProductCard.displayName = "ProductCard";

// ——— Grille ———
interface POSProductGridProps {
  products: Product[];
  onAddToCart: (product: Product) => void;
  /** Quantité déjà au panier par produit (badge sur la tuile). */
  cartQuantities?: Record<string, number>;
  hasMore?: boolean;
  isLoadingMore?: boolean;
  onLoadMore?: () => void;
  totalCount?: number;
}

export const POSProductGrid = memo(({ products, onAddToCart, cartQuantities, hasMore, isLoadingMore, onLoadMore, totalCount }: POSProductGridProps) => {
  const { formatPrice } = useCurrency();

  return (
    <div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,9.5rem),1fr))] gap-2.5 sm:gap-3">
        {products.map((product) => (
          <ProductCard
            key={product.id}
            product={product}
            formattedPrice={formatPrice(product.price)}
            inCart={cartQuantities?.[product.id] ?? 0}
            onAddToCart={onAddToCart}
          />
        ))}
      </div>
      {hasMore && onLoadMore && (
        <div className="flex justify-center mt-4">
          <Button
            variant="outline"
            onClick={onLoadMore}
            disabled={isLoadingMore}
            data-testid="load-more-products"
          >
            {isLoadingMore ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Chargement...
              </>
            ) : (
              <>Charger plus{(totalCount ? ` (${Math.max(0, totalCount - products.length)} restant${totalCount - products.length > 1 ? 's' : ''})` : '')}</>
            )}
          </Button>
        </div>
      )}
    </div>
  );
});
