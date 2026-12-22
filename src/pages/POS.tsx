import { useState, useCallback, useRef, useEffect, useDeferredValue, useMemo, lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useStore } from "@/contexts/StoreContext";
import { useDemo } from "@/contexts/DemoContext";
import { usePOSCartStore, useCartTotal, useCartSubtotal, useCartDiscount } from "@/contexts/POSCartContext";
import { DashboardLayout } from "@/components/dashboard/DashboardLayout";
import { DataErrorNotice } from "@/components/shared/DataErrorNotice";
import { POSProductGrid } from "@/components/pos/POSProductGrid";
import { POSProductList } from "@/components/pos/POSProductList";
import { POSCart } from "@/components/pos/POSCart";
import { MobileCartDrawer } from "@/components/pos/MobileCartDrawer";
import { POSPaymentDialog } from "@/components/pos/POSPaymentDialog";
import { SellerSwitchControl } from "@/components/pos/SellerSwitchControl";
// Lazy-load: receipt generator functions + qrcode only needed after sale
const ReceiptActionsDialog = lazy(() =>
  import("@/components/pos/ReceiptActionsDialog").then((m) => ({ default: m.ReceiptActionsDialog }))
);
// Lazy-load: html5-qrcode (~100 kB) only needed when scanner opens
const BarcodeScannerDialog = lazy(() =>
  import("@/components/pos/BarcodeScannerDialog").then((m) => ({ default: m.BarcodeScannerDialog }))
);
import { ProductAutocomplete } from "@/components/pos/ProductAutocomplete";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useOrgSelector } from "@/hooks/useOrgSelector";
import { useToast } from "@/hooks/use-toast";
import { useCurrency } from "@/hooks/useCurrency";
import { useOrgTaxRate } from "@/hooks/useOrgTaxRate";
import { ShoppingCart, Camera, LayoutGrid, List, Keyboard } from "lucide-react";
import { CurrencySelector } from "@/components/ui/currency-selector";
import { CategoryIcon } from "@/components/ui/category-icon";
import { Database } from "@/integrations/supabase/types";
import { ReceiptData } from "@/utils/receiptGenerator";
import { useBranding } from "@/contexts/BrandingContext";
import { useThemeSettings } from "@/contexts/ThemeContext";
import { usePOSKeyboardShortcuts } from "@/hooks/usePOSKeyboardShortcuts";
import { usePOSProducts } from "@/hooks/usePOSProducts";
import { useOfflineSale } from "@/hooks/useOfflineSale";
import { decidePosLoyaltyCredit, requestPosLoyaltyCredit } from "@/lib/posLoyaltyCredit";
import { reportError } from "@/lib/sentry";
import { useOnlineStatus } from "@/contexts/OfflineContext";
import { OfflineBanner } from "@/components/ui/offline-indicator";
import { lookupBarcode, lookupBarcodeOffline } from "@/hooks/useProductSearch";
import { useCategories } from "@/hooks/useCategories";
import { POSProductGridSkeleton, POSProductListSkeleton, POSCartSkeleton } from "@/components/pos/POSSkeletons";

type Product = Database["public"]["Tables"]["products"]["Row"] & {
  categories?: { name: string; color: string | null; icon: string | null } | null;
};

type ViewMode = "grid" | "list";
const POS_VIEW_KEY = "makitiplus_pos_view";

/**
 * Vue par défaut : tuiles sur tablette et ordinateur, liste compacte sur
 * téléphone (bouton « Ajouter » pleine largeur, plus rapide au pouce).
 * Le choix du vendeur est mémorisé sur l'appareil.
 */
function initialViewMode(): ViewMode {
  try {
    const saved = localStorage.getItem(POS_VIEW_KEY);
    if (saved === "grid" || saved === "list") return saved;
  } catch {
    // stockage indisponible : on retombe sur la valeur par défaut
  }
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(min-width: 768px)").matches ? "grid" : "list";
  }
  return "list";
}

const POS = () => {
  const { t } = useTranslation("pos");
  const { profile } = useAuth();
  const { currentStore } = useStore();
  const { effectiveOrgId } = useOrgSelector();
  const { toast } = useToast();
  const { blockMutation } = useDemo();
  const { formatPrice } = useCurrency();
  useOrgTaxRate();
  const { isOnline } = useOnlineStatus();
  useBranding();
  useThemeSettings();
  useQueryClient();
  const cart = usePOSCartStore((s) => s.items);
  const { addToCart: addToCartStore, updateQuantity, removeItem, clearCart, hydrateFromDB, isHydrated, setDiscount, clearDiscount, discountType, discountValue } = usePOSCartStore();
  const cartTotal = useCartTotal();
  const cartSubtotal = useCartSubtotal();
  const cartDiscount = useCartDiscount();

  // Hydrate cart from IndexedDB on mount (org-scoped)
  useEffect(() => {
    if (effectiveOrgId && !isHydrated) {
      hydrateFromDB(effectiveOrgId);
    }
  }, [effectiveOrgId, isHydrated, hydrateFromDB]);
  const [isPaymentOpen, setIsPaymentOpen] = useState(false);
  const [isReceiptOpen, setIsReceiptOpen] = useState(false);
  const [lastReceiptData, setLastReceiptData] = useState<ReceiptData | null>(null);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [showOutOfStock, setShowOutOfStock] = useState(false);
  const [viewMode, setViewModeState] = useState<ViewMode>(initialViewMode);
  const setViewMode = useCallback((next: ViewMode | ((current: ViewMode) => ViewMode)) => {
    setViewModeState((current) => {
      const value = typeof next === "function" ? next(current) : next;
      try {
        localStorage.setItem(POS_VIEW_KEY, value);
      } catch {
        // préférence non persistée
      }
      return value;
    });
  }, []);
  const [isMobileCartOpen, setIsMobileCartOpen] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const confirmPaymentRef = useRef<(() => void) | null>(null);

  // Produits du POS — pagination serveur avec filtres (catégorie, stock, recherche)
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [gridSearchInput, setGridSearchInput] = useState("");
  const gridSearchQuery = useDeferredValue(gridSearchInput);

  const {
    data: infiniteData,
    isLoading,
    isError: productsError,
    refetch: refetchProducts,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = usePOSProducts({
    categoryId: selectedCategory,
    showOutOfStock,
    searchQuery: gridSearchQuery || undefined,
    pageSize: viewMode === "grid" ? 24 : 30,
  });

  // Accumuler toutes les pages chargées
  const products = infiniteData?.pages.flatMap((page) => page.data) ?? [];
  const totalProductCount = infiniteData?.pages[0]?.totalCount ?? 0;

  const { data: categories, isError: categoriesError, refetch: refetchCategories } = useCategories();

  const createSaleMutation = useOfflineSale({
    onSaleComplete: ({ receiptData, result }) => {
      setLastReceiptData(receiptData);
      setIsReceiptOpen(true);
      setIsPaymentOpen(false);
      const decision = decidePosLoyaltyCredit({
        offline: result.offline,
        saleId: result.sale.id,
        saleNumber: result.sale.sale_number,
        customerPhone: result.sale.customer_phone,
        totalAmount: receiptData.total,
      });
      if (decision.action !== "earn") return;
      void requestPosLoyaltyCredit(decision.saleId, decision.saleNumber)
        .then((payload) => {
          if (payload.idempotent_replay || payload.points <= 0) return;
          const balance = payload.balance;
          if (balance !== undefined) {
            // MKP-011 : le reçu (impression, PDF, WhatsApp) affiche le solde.
            setLastReceiptData((prev) =>
              prev && prev.saleNumber === result.sale.sale_number
                ? { ...prev, loyalty: { pointsEarned: payload.points, balance } }
                : prev
            );
          }
          toast({
            title: t("loyalty.earnedTitle"),
            description: t("loyalty.earnedDescription", {
              points: payload.points,
              saleNumber: result.sale.sale_number,
            }),
          });
        })
        .catch((error) => {
          reportError(error, { source: "pos-loyalty" });
        });
    },
  });

  const addToCart = useCallback((product: Product, addQty: number = 1) => {
    const existing = cart.find((item) => item.product.id === product.id);
    const currentQty = existing?.quantity || 0;
    const targetQty = currentQty + addQty;

    if (targetQty > product.stock_quantity) {
      toast({
        variant: "destructive",
        title: t("toasts.insufficientStockTitle"),
        description: t("toasts.insufficientStockOnly", {
          quantity: product.stock_quantity,
          unit: product.unit || t("toasts.defaultUnit"),
        }),
      });
      return;
    }
    addToCartStore(product, addQty);
  }, [cart, toast, addToCartStore, t]);

  const updateCartQuantity = useCallback((productId: string, quantity: number) => {
    if (quantity <= 0) {
      removeItem(productId);
      return;
    }
    const item = cart.find((i) => i.product.id === productId);
    if (item && quantity > item.product.stock_quantity) {
      toast({
        variant: "destructive",
        title: t("toasts.insufficientStockTitle"),
        description: t("toasts.insufficientStockOnlyShort", { quantity: item.product.stock_quantity }),
      });
      return;
    }
    updateQuantity(productId, quantity);
  }, [cart, toast, updateQuantity, removeItem, t]);

  const removeFromCart = useCallback((productId: string) => {
    removeItem(productId);
  }, [removeItem]);

  const handleBarcodeScan = async (barcode: string) => {
    // C3 fix: Use offline barcode lookup when offline
    try {
      const found = isOnline
        ? await lookupBarcode(barcode, effectiveOrgId)
        : await lookupBarcodeOffline(barcode);
      if (found) {
        addToCart(found as Product);
      } else {
        setGridSearchInput(barcode);
        toast({
          variant: "destructive",
          title: t("toasts.productNotFoundTitle"),
          description: t("toasts.productNotFoundDesc", { barcode }),
        });
      }
    } catch {
      setGridSearchInput(barcode);
      toast({
        variant: "destructive",
        title: t("toasts.productNotFoundTitle"),
        description: t("toasts.productNotFoundDesc", { barcode }),
      });
    }
  };

  // Les filtres (catégorie, stock, recherche) sont gérés côté serveur par usePOSProducts

  const itemCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const cartQuantities = useMemo(
    () => Object.fromEntries(cart.map((item) => [item.product.id, item.quantity])),
    [cart],
  );

  // Raccourcis clavier
  usePOSKeyboardShortcuts({
    onFocusSearch: useCallback(() => {
      searchInputRef.current?.focus();
    }, []),
    onOpenPayment: useCallback(() => setIsPaymentOpen(true), []),
    onClearCart: useCallback(() => clearCart(), [clearCart]),
    onToggleView: useCallback(() => setViewMode((v) => v === "grid" ? "list" : "grid"), [setViewMode]),
    onToggleOutOfStock: useCallback(() => setShowOutOfStock((v) => !v), []),
    onOpenScanner: useCallback(() => setIsScannerOpen(true), []),
    onShowHelp: useCallback(() => setShowShortcuts(true), []),
    onConfirmPayment: useCallback(() => {
      confirmPaymentRef.current?.();
    }, []),
    onIncrementLastItem: useCallback(() => {
      if (cart.length === 0) return;
      const lastItem = cart[cart.length - 1];
      const newQty = lastItem.quantity + 1;
      if (newQty <= lastItem.product.stock_quantity) {
        updateQuantity(lastItem.product.id, newQty);
      }
    }, [cart, updateQuantity]),
    onDecrementLastItem: useCallback(() => {
      if (cart.length === 0) return;
      const lastItem = cart[cart.length - 1];
      const newQty = lastItem.quantity - 1;
      if (newQty <= 0) {
        removeItem(lastItem.product.id);
      } else {
        updateQuantity(lastItem.product.id, newQty);
      }
    }, [cart, updateQuantity, removeItem]),
    hasCartItems: cart.length > 0,
    isPaymentOpen,
  });

  return (
    <DashboardLayout>
      {!isOnline && <OfflineBanner />}
      {productsError && <DataErrorNotice onRetry={() => { void refetchProducts(); }} />}
      {Boolean(categoriesError) && <DataErrorNotice onRetry={() => { void refetchCategories(); }} />}
      <div className="h-[calc(100dvh-10rem)] sm:h-[calc(100dvh-9rem)] md:h-[calc(100dvh-8rem)] lg:h-[calc(100dvh-7.5rem)] flex flex-col lg:flex-row gap-3 lg:gap-4">
        {/* Products Section */}
        <div className="flex-1 flex flex-col min-h-0 min-w-0">
          {/* Search and Categories */}
          <div className="space-y-2 mb-3 lg:mb-4 rounded-xl border bg-card p-3">
            <div className="flex gap-2">
              <ProductAutocomplete
                inputRef={searchInputRef}
                organizationId={effectiveOrgId}
                onSelect={(p, qty) => {
                  if (p.stock_quantity === 0) {
                    toast({
                      variant: "destructive",
                      title: t("toasts.outOfStockTitle"),
                      description: t("toasts.outOfStockDesc", { name: p.name }),
                    });
                    return;
                  }
                  addToCart(p, qty);
                }}
                placeholder={t("search.placeholder")}
              />
              <Button
                variant="outline"
                size="icon"
                className="h-11 w-11 shrink-0"
                onClick={() => setIsScannerOpen(true)}
                title={t("search.scannerTitle")}
                aria-label={t("search.scannerAriaLabel")}
              >
                <Camera className="h-4 w-4" />
              </Button>
              <Button
                variant="outline"
                size="icon"
                className="hidden h-11 w-11 shrink-0 md:inline-flex"
                onClick={() => setShowShortcuts(true)}
                title={t("search.shortcutsAriaLabel")}
                aria-label={t("search.shortcutsAriaLabel")}
              >
                <Keyboard className="h-4 w-4" />
              </Button>
            </div>

            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="text-xs text-muted-foreground">
                {t("productsCount", { count: products.length })}
                {totalProductCount > 0 && t("productsCountTotal", { total: totalProductCount })}
              </div>
              <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                <SellerSwitchControl storeId={currentStore?.id} online={isOnline} operatorName={profile?.owner_name} />
                <CurrencySelector variant="compact" />
                {/* View mode toggle */}
                <div className="flex items-center border border-input rounded-lg overflow-hidden">
                  <Button
                    variant={viewMode === "grid" ? "default" : "ghost"}
                    size="icon"
                    className="h-9 w-9 rounded-r-none"
                    aria-pressed={viewMode === "grid"}
                    onClick={() => setViewMode("grid")}
                    aria-label={t("viewMode.gridAriaLabel")}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant={viewMode === "list" ? "default" : "ghost"}
                    size="icon"
                    className="h-9 w-9 rounded-l-none"
                    aria-pressed={viewMode === "list"}
                    onClick={() => setViewMode("list")}
                    aria-label={t("viewMode.listAriaLabel")}
                  >
                    <List className="h-3.5 w-3.5" />
                  </Button>
                </div>
                <div className="flex items-center gap-1.5 sm:gap-2">
                  <Switch
                    id="show-out-of-stock"
                    checked={showOutOfStock}
                    onCheckedChange={setShowOutOfStock}
                  />
                  <Label htmlFor="show-out-of-stock" className="text-xs cursor-pointer hidden sm:inline">
                    {t("outOfStock.label")}
                  </Label>
                </div>
              </div>
            </div>
            
            {/* Catégories : une seule ligne défilante pour garder la place aux produits */}
            <div
              role="group"
              aria-label={t("sahel.categoriesLabel")}
              className="-mx-3 flex gap-2 overflow-x-auto overscroll-x-contain px-3 pb-1 [scrollbar-width:thin]"
            >
              <Button
                variant={selectedCategory === null ? "default" : "outline"}
                size="sm"
                className="h-10 shrink-0 rounded-full px-4"
                aria-pressed={selectedCategory === null}
                onClick={() => setSelectedCategory(null)}
              >
                {t("categories.all")}
              </Button>
              {categories?.map((category) => (
                <Button
                  key={category.id}
                  variant={selectedCategory === category.id ? "default" : "outline"}
                  size="sm"
                  onClick={() => setSelectedCategory(category.id)}
                  className="h-10 shrink-0 rounded-full px-4 max-w-[14rem]"
                  aria-pressed={selectedCategory === category.id}
                >
                  <CategoryIcon iconName={category.icon} className="h-3.5 w-3.5" /> <span className="truncate" title={category.name}>{category.name}</span>
                </Button>
              ))}
            </div>
          </div>

          {/* Products Grid */}
          <div className="flex-1 min-h-0 min-w-0 overflow-y-auto">
            {isLoading ? (
              viewMode === "grid" ? (
                <POSProductGridSkeleton />
              ) : (
                <POSProductListSkeleton />
              )
            ) : productsError ? null : products.length > 0 ? (
              viewMode === "grid" ? (
                <POSProductGrid
                  products={products}
                  onAddToCart={addToCart}
                  cartQuantities={cartQuantities}
                  hasMore={hasNextPage ?? false}
                  isLoadingMore={isFetchingNextPage}
                  onLoadMore={fetchNextPage}
                  totalCount={totalProductCount}
                />
              ) : (
                <POSProductList
                  products={products}
                  onAddToCart={addToCart}
                  hasMore={hasNextPage ?? false}
                  isLoadingMore={isFetchingNextPage}
                  onLoadMore={fetchNextPage}
                  totalCount={totalProductCount}
                />
              )
            ) : (
              <div className="text-center py-12">
                <ShoppingCart className="h-12 w-12 mx-auto mb-4 text-muted-foreground opacity-50" />
                <p className="text-muted-foreground">{t("noProductsFound")}</p>
              </div>
            )}
          </div>
        </div>

        {/* Cart Section — hidden on mobile, visible on lg+ */}
        <div className="hidden lg:flex lg:w-[clamp(16rem,30%,22rem)] flex-shrink-0 min-w-0">
          {isLoading ? (
            <POSCartSkeleton />
          ) : (
            <POSCart
              items={cart}
              total={cartTotal}
              subtotal={cartSubtotal}
              discount={cartDiscount}
              discountType={discountType}
              discountValue={discountValue}
              onUpdateQuantity={updateCartQuantity}
              onRemove={removeFromCart}
              onClear={clearCart}
              onCheckout={() => setIsPaymentOpen(true)}
              onSetDiscount={setDiscount}
              onClearDiscount={clearDiscount}
            />
          )}
        </div>

        {/* Reserve a row so the cart never covers the last product action. */}
        {itemCount > 0 && (
          <Button
            type="button"
            className="lg:hidden w-full h-auto min-h-14 shrink-0 whitespace-normal gap-3 rounded-xl px-4 py-2 shadow-lg shadow-primary/20"
            onClick={() => setIsMobileCartOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={isMobileCartOpen}
            aria-label={t("mobileCart.viewCartAriaLabel")}
            aria-describedby="mobile-cart-summary"
          >
            <span className="relative shrink-0">
              <ShoppingCart aria-hidden="true" className="h-5 w-5" />
              <span className="absolute -right-2.5 -top-2.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary-foreground px-1 text-[11px] font-bold tabular-nums text-primary">
                {itemCount}
              </span>
            </span>
            <span id="mobile-cart-summary" className="flex flex-1 min-w-0 items-center justify-between gap-2 flex-wrap tabular-nums">
              <span className="font-semibold">{t("sahel.viewCart")}</span>
              <span className="min-w-0 text-base font-bold [overflow-wrap:anywhere]">{formatPrice(cartTotal)}</span>
            </span>
          </Button>
        )}

        {/* Mobile Cart Drawer */}
        <MobileCartDrawer
          isOpen={isMobileCartOpen}
          onClose={() => setIsMobileCartOpen(false)}
          items={cart}
          total={cartTotal}
          onUpdateQuantity={updateCartQuantity}
          onRemove={removeFromCart}
          onClear={clearCart}
          onCheckout={() => setIsPaymentOpen(true)}
        />

        {/* Payment Dialog */}
        <POSPaymentDialog
          isOpen={isPaymentOpen}
          onClose={() => setIsPaymentOpen(false)}
          total={cartTotal}
          onConfirm={(paymentMethod, amountPaid, customerName, customerPhone, paymentReference, splitPayments, loyaltyRedeem) => {
            if (blockMutation(t("demo.actions.recordSale", { ns: "common" }))) return;
            createSaleMutation.mutate({
              paymentMethod,
              amountPaid,
              customerName,
              customerPhone,
              paymentReference,
              splitPayments,
              loyaltyRedeem,
            });
          }}
          isLoading={createSaleMutation.isPending}
          confirmRef={confirmPaymentRef}
          online={isOnline}
        />

        {/* Receipt Actions Dialog — lazy-loaded (receipt logic) */}
        <Suspense fallback={null}>
          <ReceiptActionsDialog
            isOpen={isReceiptOpen}
            onClose={() => setIsReceiptOpen(false)}
            receiptData={lastReceiptData}
          />
        </Suspense>

        {/* Barcode Scanner Dialog — lazy-loaded (html5-qrcode ~100 kB) */}
        <Suspense fallback={null}>
          <BarcodeScannerDialog
            isOpen={isScannerOpen}
            onClose={() => setIsScannerOpen(false)}
            onScan={handleBarcodeScan}
          />
        </Suspense>

        {/* Keyboard Shortcuts Dialog */}
        <Dialog open={showShortcuts} onOpenChange={setShowShortcuts}>
          <DialogContent className="max-w-sm" aria-describedby={undefined}>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Keyboard className="h-5 w-5" />
                {t("shortcuts.title")}
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-2 text-sm">
              {[
                { keys: "F1", action: t("shortcuts.helpAction") },
                { keys: "/ ou Ctrl+K", action: t("shortcuts.searchAction") },
                { keys: "F2", action: t("shortcuts.openPaymentAction") },
                { keys: "Ctrl+Entrée", action: t("shortcuts.confirmPaymentAction") },
                { keys: "F4", action: t("shortcuts.clearCartAction") },
                { keys: "+ / -", action: t("shortcuts.adjustQuantityAction") },
                { keys: "F5", action: t("shortcuts.toggleViewAction") },
                { keys: "F6", action: t("shortcuts.toggleOutOfStockAction") },
                { keys: "F7", action: t("shortcuts.scanAction") },
                { keys: "Escape", action: t("shortcuts.closeAction") },
              ].map((shortcut) => (
                <div key={shortcut.keys} className="flex items-center justify-between py-1.5 border-b border-border/50 last:border-0">
                  <span className="text-muted-foreground">{shortcut.action}</span>
                  <kbd className="px-2 py-0.5 bg-muted rounded text-xs font-mono">
                    {shortcut.keys}
                  </kbd>
                </div>
              ))}
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </DashboardLayout>
  );
};

export default POS;
