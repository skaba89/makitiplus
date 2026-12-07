import { memo } from "react";
import { Database } from "@/integrations/supabase/types";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Package, Loader2 } from "lucide-react";
import { useCurrency } from "@/hooks/useCurrency";

type Product = Database["public"]["Tables"]["products"]["Row"] & {
  categories?: { name: string; color: string | null; icon: string | null } | null;
};

// ——— Memoized individual product card ———
// Prevents re-rendering all cards when the cart changes (only the affected card re-renders)
const ProductCard = memo(({
  product,
  formattedPrice,
  onAddToCart,
}: {
  product: Product;
  formattedPrice: string;
  onAddToCart: (product: Product) => void;
}) => (
  <Card
    role="button"
    aria-disabled={product.stock_quantity <= 0}
    tabIndex={product.stock_quantity > 0 ? 0 : -1}
    aria-label={`${product.name} — ${formattedPrice}${product.stock_quantity <= 0 ? ' — Rupture' : ''}`}
    data-testid={`product-card-${product.id}`}
    className={`card-elevated cursor-pointer hover:shadow-medium transition-all active:scale-95 motion-reduce:transition-none motion-reduce:!transform-none overflow-hidden ${product.stock_quantity <= 0 ? 'opacity-50 pointer-events-none' : ''}`}
    onClick={() => product.stock_quantity > 0 && onAddToCart(product)}
    onKeyDown={(e) => {
      if ((e.key === 'Enter' || e.key === ' ') && product.stock_quantity > 0) {
        e.preventDefault();
        onAddToCart(product);
      }
    }}
  >
    <div className="aspect-square bg-muted flex items-center justify-center overflow-hidden">
      {product.image_url ? (
        <img
          src={product.image_url}
          alt={product.name}
          loading="lazy"
          decoding="async"
          className="w-full h-full object-cover"
        />
      ) : (
        <Package className="h-10 w-10 text-muted-foreground" />
      )}
    </div>
    <CardContent className="p-2 sm:p-3">
      <h3 className="font-semibold text-sm line-clamp-2 min-h-[2.5rem] mb-1 break-words">{product.name}</h3>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <span className="text-primary font-bold text-sm sm:text-base tabular-nums break-words min-w-0">
          {formattedPrice}
        </span>
        <span className={`text-[10px] sm:text-xs ${product.stock_quantity <= 0 ? 'text-destructive font-bold' : 'text-muted-foreground'}`}>
          {product.stock_quantity <= 0 ? 'Rupture' : `Stock : ${product.stock_quantity}`}
        </span>
      </div>
    </CardContent>
  </Card>
));

ProductCard.displayName = "ProductCard";

// ——— Grid component ———
interface POSProductGridProps {
  products: Product[];
  onAddToCart: (product: Product) => void;
  hasMore?: boolean;
  isLoadingMore?: boolean;
  onLoadMore?: () => void;
  totalCount?: number;
}

export const POSProductGrid = memo(({ products, onAddToCart, hasMore, isLoadingMore, onLoadMore, totalCount }: POSProductGridProps) => {
  const { formatPrice } = useCurrency();

  return (
    <div>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2 sm:gap-3">
        {products.map((product) => (
          <ProductCard
            key={product.id}
            product={product}
            formattedPrice={formatPrice(product.price)}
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
