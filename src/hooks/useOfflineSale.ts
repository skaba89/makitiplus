import { useOrgSelector } from "@/hooks/useOrgSelector";
/**
 * useOfflineSale — Offline-first sale creation for MakitiPlus POS
 *
 * When online: uses the atomic `create_sale_with_limit` RPC (existing flow).
 * When offline: enqueues the sale as an RPC mutation into IndexedDB for
 * later atomic sync, and generates a local receipt so the merchant can
 * continue serving customers.
 *
 * Strategy:
 *   - Online: immediate `create_sale_with_limit` RPC → atomic + plan-checked
 *   - Offline: `enqueueRPCMutation("create_sale_with_limit")` → replayed
 *     atomically at reconnection with plan quota check
 *   - Fallback (if RPC fails on sync): raw INSERT mutations for individual
 *     tables (non-atomic, for backward compatibility)
 *
 * Advantages of the RPC approach over raw INSERTs:
 *   - Plan quota check at sync time (not just at sale time)
 *   - Atomic stock decrement via the RPC's internal transaction
 *   - Sale number format consistent with server-side generator
 *   - No partial state (sale without items, or items without sale)
 */

import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useDemo } from "@/contexts/DemoContext";
import { useOnlineStatus } from "@/contexts/OfflineContext";
import { enqueueRPCMutation, cacheData, decrementLocalStock, OFFLINE_STORES } from "@/lib/offlineQueue";
import { activeSellerName, registerSessionKey, type RegisterSession } from "@/lib/registerSeller";
import { loyaltyRedeemErrorMessage, normalizeLoyaltyRedeem, type LoyaltyRedeem } from "@/lib/loyaltyRedeem";
import { SUSPENSION_KEY } from "@/hooks/useSaasBilling";
import { useOrgTaxRate } from "@/hooks/useOrgTaxRate";
import { computeTax } from "@/lib/taxUtils";
import { useCurrency } from "@/hooks/useCurrency";
import { useBranding } from "@/contexts/BrandingContext";
import { useThemeSettings } from "@/contexts/ThemeContext";
import { usePOSCartStore, useCartTotal, useCartSubtotal, useCartDiscount } from "@/contexts/POSCartContext";
import { useStore } from "@/contexts/StoreContext";
import { reportError } from "@/lib/sentry";
import { isAmbiguousNetworkFailure } from "@/lib/networkError";
import { logger } from "@/lib/logger";
import { ReceiptData } from "@/utils/receiptGenerator";
import { useToast } from "@/hooks/use-toast";
import type { Database } from "@/integrations/supabase/types";
import type { SplitPayload } from "@/lib/splitPayment";

type PaymentMethod = Database["public"]["Enums"]["payment_method"];

export interface OfflineSaleResult {
  sale: {
    id: string;
    sale_number: string;
    payment_method: PaymentMethod;
    amount_paid: number;
    customer_name: string | null;
    customer_phone: string | null;
    payment_reference: string | null;
  };
  changeAmount: number;
  creditUpdateFailed: boolean;
  offline: boolean;
  /** Détail des moyens d'un paiement fractionné, tel qu'envoyé au serveur. */
  splitPayments?: SplitPayload["payments"];
  /** MKP-011 : points utilisés et remise fidélité correspondante. */
  loyaltyRedeemed?: { points: number; amount: number };
}

export interface SaleCompleteData {
  receiptData: ReceiptData;
  result: OfflineSaleResult;
}

export function useOfflineSale(options?: {
  onSaleComplete?: (data: SaleCompleteData) => void;
}) {
  const { user, profile } = useAuth();
  const { effectiveOrgId } = useOrgSelector();
  const { blockMutation } = useDemo();
  const { t } = useTranslation("common");
  const { isOnline } = useOnlineStatus();
  const { toast } = useToast();
  const orgTaxRate = useOrgTaxRate();
  const { currency } = useCurrency();
  const { branding } = useBranding();
  const { settings } = useThemeSettings();
  const { currentStore } = useStore();
  const queryClient = useQueryClient();
  const cart = usePOSCartStore((s) => s.items);
  const cartTotal = useCartTotal();
  const cartSubtotal = useCartSubtotal();
  const cartDiscount = useCartDiscount();
  const clearCart = usePOSCartStore((s) => s.clearCart);
  const lastSubmitRef = useRef(0);

  const createSaleMutation = useMutation({
    mutationFn: async ({
      paymentMethod,
      amountPaid,
      customerName,
      customerPhone,
      paymentReference,
      splitPayments,
      loyaltyRedeem,
    }: {
      paymentMethod: PaymentMethod;
      amountPaid: number;
      customerName?: string;
      customerPhone?: string;
      paymentReference?: string;
      splitPayments?: SplitPayload["payments"];
      /** MKP-011 : points utilisés en remise (en ligne uniquement). */
      loyaltyRedeem?: LoyaltyRedeem;
    }): Promise<OfflineSaleResult> => {
      if (blockMutation(t("demo.actions.recordSale"))) {
        throw new Error("Mode démo — les ventes sont désactivées");
      }

      if (Date.now() - lastSubmitRef.current < 2000) {
        throw new Error("Vente déjà en cours de traitement");
      }
      lastSubmitRef.current = Date.now();

      // ─── Sale number ──────────────────────────────────────
      let finalSaleNumber = "";
      if (isOnline) {
        try {
          const { data: saleNumber, error: rpcError } = await supabase.rpc("generate_sale_number");
          if (!rpcError && saleNumber) {
            finalSaleNumber = saleNumber;
          }
        } catch {
          // RPC unavailable, use fallback
        }
      }
      // Fallback: always available offline (unique per device)
      if (!finalSaleNumber) {
        const uid = crypto.randomUUID().replace(/-/g, "").substring(0, 12).toUpperCase();
        finalSaleNumber = `VTE-${uid}`;
      }

      // ─── Compute amounts ──────────────────────────────────
      // Sous-total brut (somme prix × quantité, avant remise)
      const subtotal = cart.reduce(
        (sum, item) => sum + item.product.price * item.quantity,
        0
      );
      // Remise (déjà calculée par POSCartContext, bornée par le sous-total)
      const discountAmount = cartDiscount;
      // MKP-011 : remise fidélité, distincte de la remise manuelle.
      const redeem = normalizeLoyaltyRedeem(loyaltyRedeem);
      if (redeem && !isOnline) {
        throw new Error("Connexion requise pour utiliser des points de fidélité");
      }
      if (redeem && paymentMethod === "credit") {
        throw new Error("Les points de fidélité ne s'utilisent pas sur une vente à crédit");
      }
      const loyaltyAmount = redeem ? redeem.points * redeem.pointValue : 0;
      if (loyaltyAmount > Math.max(0, subtotal - discountAmount)) {
        throw new Error("La remise fidélité dépasse le montant de la vente");
      }
      // Total après remises (toujours >= 0)
      const totalAmount = Math.max(0, subtotal - discountAmount) - loyaltyAmount;
      // Taxe calculée sur le prix brut (la remise est considérée comme une remise commerciale post-taxe)
      const taxAmount = cart.reduce((sum, item) => {
        const t = computeTax(item.product.price, item.product.tax_rate, orgTaxRate);
        return sum + t.taxAmount * item.quantity;
      }, 0);
      const htAmount = subtotal - taxAmount;
      const changeAmount = amountPaid - totalAmount;

      const saleItems = cart.map((item) => ({
        product_id: item.product.id,
        product_name: item.product.name,
        quantity: item.quantity,
        unit_price: item.product.price,
        total_price: item.product.price * item.quantity,
      }));

      const orgId = effectiveOrgId || profile?.organization_id || null;
      // MKP-013 : vendeur actif de la caisse partagée (session PIN en cache,
      // valable aussi hors ligne), sinon le compte connecté.
      const sellerName = activeSellerName(
        queryClient.getQueryData<RegisterSession>(registerSessionKey(currentStore?.id)),
        profile?.owner_name,
      );

      // ─── ONLINE PATH: Atomic sale (and credit, in one SQL transaction) ───
      // For credit payments, the new RPC writes sale, stock and customer debt
      // together. The same sale_number is reused on ambiguous network failure.
      const isCreditSale = paymentMethod === "credit";
      // Paiement fractionné : le détail voyage avec la vente, dans la même RPC
      // atomique (et le même rejeu idempotent hors ligne). Jamais sans détail.
      const isSplitSale = paymentMethod === "mixed";
      if (isSplitSale && !(splitPayments && splitPayments.length >= 2)) {
        throw new Error("Le détail des moyens est requis pour un paiement fractionné");
      }
      const splitArgs = isSplitSale ? { p_payments: splitPayments } : {};
      if (isCreditSale && (totalAmount <= 0 || !(customerPhone?.trim() || customerName?.trim()))) {
        throw new Error("Un client identifié et un montant positif sont requis pour une vente à crédit");
      }
      const rpcArgs = {
        p_sale_number: finalSaleNumber,
        p_subtotal: htAmount,
        p_tax_amount: taxAmount,
        p_total_amount: totalAmount,
        p_payment_method: paymentMethod,
        p_amount_paid: amountPaid,
        p_change_amount: changeAmount > 0 ? changeAmount : 0,
        p_customer_name: customerName || undefined,
        p_customer_phone: customerPhone || undefined,
        p_seller_name: sellerName,
        p_items: saleItems,
        p_discount_amount: discountAmount,
        p_store_id: currentStore?.id ?? undefined,
        p_payment_reference: paymentReference || undefined,
        ...splitArgs,
      };
      // Vente avec points : même RPC atomique en ligne et au rejeu éventuel.
      const saleRpcName = redeem ? "create_sale_redeeming_loyalty" : isCreditSale ? "create_credit_sale_atomic" : "create_sale_with_limit";
      const saleRpcArgs = redeem ? { p_loyalty_points: redeem.points, ...rpcArgs } : rpcArgs;
      let queuedAfterNetworkFailure = false;
      let rpcSaleId: string | null = null;
      if (isOnline) {
        let rpcError: { message?: string } | null = null;
        try {
          const res = redeem
            ? await supabase.rpc("create_sale_redeeming_loyalty" as never, saleRpcArgs as never)
            : isCreditSale
              ? await supabase.rpc("create_credit_sale_atomic" as never, rpcArgs as never)
              : await supabase.rpc("create_sale_with_limit", rpcArgs);
          rpcSaleId = (res.data as string | null) ?? null;
          rpcError = res.error;
        } catch (err) {
          if (!isAmbiguousNetworkFailure(err)) throw err;
          queuedAfterNetworkFailure = true;
        }
        if (rpcError && isAmbiguousNetworkFailure(rpcError)) {
          queuedAfterNetworkFailure = true;
        }

        if (queuedAfterNetworkFailure) {
          logger.warn(
            `[OfflineSale] Network failure on atomic sale for ${finalSaleNumber} — queued for idempotent replay`
          );
        } else if (rpcError || !rpcSaleId) {
          throw new Error(
            `Impossible de créer la vente : ${rpcError?.message || "Réponse vide"}. Veuillez réessayer.`
          );
        }
      }

      if (isOnline && !queuedAfterNetworkFailure && rpcSaleId) {
        // The RPC already committed. A failed receipt read must never invite
        // another payment with a fresh sale number (double sale/stock/debt).
        let sale: OfflineSaleResult["sale"] = {
          id: rpcSaleId,
          sale_number: finalSaleNumber,
          payment_method: paymentMethod,
          amount_paid: amountPaid,
          customer_name: customerName || null,
          customer_phone: customerPhone || null,
          payment_reference: paymentReference?.trim() || null,
        };
        try {
          const { data, error } = await supabase
            .from("sales")
            .select("id, sale_number, payment_method, amount_paid, customer_name, customer_phone, payment_reference")
            .eq("id", rpcSaleId)
            .single();
          if (!error && data) sale = data;
          else logger.warn("[OfflineSale] Committed sale receipt unavailable; using submitted details");
        } catch {
          logger.warn("[OfflineSale] Committed sale receipt unavailable; using submitted details");
        }
        // No second credit call: if the RPC returned successfully, the customer
        // debt is committed as part of the very same PostgreSQL transaction.
        const split = isSplitSale ? { splitPayments } : {};
        const redeemed = redeem ? { loyaltyRedeemed: { points: redeem.points, amount: loyaltyAmount } } : {};
        return { sale, changeAmount, creditUpdateFailed: false, offline: false, ...split, ...redeemed };
      }

      // En ligne, la base refuse elle-même. Hors ligne, dernière réponse connue (SuspensionBanner). Une vente
      // déjà envoyée (coupure pendant l'envoi) est toujours gardée.
      if (!queuedAfterNetworkFailure && queryClient.getQueryData([SUSPENSION_KEY, user?.id]) === true) {
        throw new Error("Abonnement suspendu pour impayé : consultation seule");
      }

      // ─── OFFLINE PATH: one queued RPC per sale, never two for credit ───
      logger.info(`[OfflineSale] Enqueueing sale ${finalSaleNumber} as RPC for later sync`);
      const queueData = {
        p_subtotal: htAmount,
        p_tax_amount: taxAmount,
        p_total_amount: totalAmount,
        p_payment_method: paymentMethod,
        p_amount_paid: amountPaid,
        p_change_amount: changeAmount > 0 ? changeAmount : 0,
        p_customer_name: customerName || null,
        p_customer_phone: customerPhone || null,
        p_seller_name: sellerName ?? null,
        p_items: saleItems,
        p_discount_amount: discountAmount,
        p_store_id: currentStore?.id ?? null,
        p_payment_reference: paymentReference || null,
        ...splitArgs,
      };
      if (redeem) {
        // Seulement après une coupure ambiguë d'un envoi en ligne : le rejeu
        // garde les mêmes points (un seul débit par numéro de vente).
        await enqueueRPCMutation({
          rpcName: saleRpcName,
          data: { p_loyalty_points: redeem.points, p_sale_number: finalSaleNumber, ...queueData },
          userId: user?.id,
          organizationId: orgId ?? undefined,
        });
      } else if (isCreditSale) {
        await enqueueRPCMutation({
          rpcName: "create_credit_sale_atomic",
          data: { p_sale_number: finalSaleNumber, ...queueData },
          userId: user?.id,
          organizationId: orgId ?? undefined,
        });
      } else {
        await enqueueRPCMutation({
          rpcName: "create_sale_with_limit",
          data: { p_sale_number: finalSaleNumber, ...queueData },
          userId: user?.id,
          organizationId: orgId ?? undefined,
        });
      }

      // C1 fix: Decrement local stock in IndexedDB so subsequent offline sales
      // see the updated stock_quantity and can't double-sell the same items.
      // This is best-effort — the server's create_sale_with_limit is the truth at sync.
      await decrementLocalStock(saleItems);

      // Cache the sale locally for receipt generation
      const saleId = `offline_${finalSaleNumber}`;
      const now = new Date().toISOString();
      try {
        await cacheData(OFFLINE_STORES.SALE_CACHE, [{
          id: saleId,
          sale_number: finalSaleNumber,
          payment_method: paymentMethod,
          amount_paid: amountPaid,
          change_amount: changeAmount > 0 ? changeAmount : 0,
          customer_name: customerName || null,
          customer_phone: customerPhone || null,
          payment_reference: paymentReference || null,
          total_amount: totalAmount,
          subtotal: htAmount,
          discount_amount: discountAmount,
          tax_amount: taxAmount,
          created_at: now,
          offline: true,
          _cachedAt: now,
        }]);
      } catch (e) {
        logger.warn("[OfflineSale] Failed to cache sale for receipt:", e);
      }

      return {
        sale: {
          id: saleId,
          sale_number: finalSaleNumber,
          payment_method: paymentMethod,
          amount_paid: amountPaid,
          customer_name: customerName || null,
          customer_phone: customerPhone || null,
          payment_reference: paymentReference || null,
        },
        changeAmount,
        creditUpdateFailed: false,
        offline: true,
        ...(isSplitSale ? { splitPayments } : {}),
        ...(redeem ? { loyaltyRedeemed: { points: redeem.points, amount: loyaltyAmount } } : {}),
      };
    },
    onSuccess: (result) => {
      // Compute receipt data from cart (before clearing)
      const receiptTaxAmount = cart.reduce((sum, item) => {
        const t = computeTax(item.product.price, item.product.tax_rate, orgTaxRate);
        return sum + t.taxAmount * item.quantity;
      }, 0);
      // Sous-total brut HT (avant remise) pour le reçu
      const receiptSubtotal = cartSubtotal - receiptTaxAmount;

      const receiptData: ReceiptData = {
        saleNumber: result.sale.sale_number,
        date: new Date(),
        items: cart.map((item) => ({
          product_name: item.product.name,
          quantity: item.quantity,
          unit_price: item.product.price,
          total_price: item.product.price * item.quantity,
        })),
        subtotal: receiptSubtotal,
        // MKP-011 : la remise fidélité s'ajoute à la remise manuelle sur le reçu.
        discount: cartDiscount + (result.loyaltyRedeemed?.amount ?? 0) > 0
          ? cartDiscount + (result.loyaltyRedeemed?.amount ?? 0)
          : undefined,
        total: cartTotal - (result.loyaltyRedeemed?.amount ?? 0),
        loyaltyRedeemed: result.loyaltyRedeemed,
        paymentMethod: result.sale.payment_method,
        amountPaid: result.sale.amount_paid,
        change: result.changeAmount > 0 ? result.changeAmount : 0,
        customerName: result.sale.customer_name || undefined,
        customerPhone: result.sale.customer_phone || undefined,
        paymentReference: result.sale.payment_reference || undefined,
        splitPayments: result.splitPayments,
        businessName: profile?.business_name || "Ma Boutique",
        businessAddress: profile?.address || undefined,
        businessPhone: profile?.phone || undefined,
        sellerName: activeSellerName(queryClient.getQueryData<RegisterSession>(registerSessionKey(currentStore?.id)), profile?.owner_name),
        currencySymbol: currency.displaySymbol || currency.symbol,
        currencyPosition: currency.position,
        logoUrl: settings?.logo_url || branding.logoUrl,
        template: branding.receiptTemplate,
        paperSize: (settings?.extra_settings as Record<string, string>)?.receiptPaperSize as ReceiptData["paperSize"] || "80mm",
        showLogo: settings?.receipt_show_logo ?? true,
        showTax: settings?.receipt_show_tax ?? true,
        footerText: result.offline
          ? `HORS-LIGNE — Sera synchronisée à la reconnexion\n${settings?.receipt_footer || ""}`
          : settings?.receipt_footer || undefined,
        organizationId: effectiveOrgId ?? profile?.organization_id ?? undefined,
        taxRate: orgTaxRate,
      };

      // C1 fix: Optimistically update product stock in React Query cache
      // so the POS product grid reflects reduced stock immediately after an offline sale.
      if (result.offline) {
        queryClient.setQueriesData<{ data: Array<Record<string, unknown>> }>({ queryKey: ["products"] }, (old) => {
          if (!old?.data) return old;
          const soldMap = new Map(cart.map((item) => [item.product.id, item.quantity]));
          return {
            ...old,
            data: old.data.map((product) => {
              const qty = soldMap.get(product.id as string);
              if (qty && typeof product.stock_quantity === "number") {
                return { ...product, stock_quantity: Math.max(0, product.stock_quantity - qty) };
              }
              return product;
            }),
          };
        });
      }

      // Clear cart AFTER receipt data is computed
      clearCart();

      // Invalidate queries so product stock counts refresh (server fetch when online)
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["sales"] });

      if (result.offline) {
        toast({
          title: "Vente enregistrée hors-ligne",
          description: `Vente ${result.sale.sale_number} enregistrée. Elle sera synchronisée à la reconnexion.`,
          duration: 5000,
        });
      }

      if (result.creditUpdateFailed && !result.offline) {
        toast({
          variant: "destructive",
          title: "Vente enregistrée, crédit en attente",
          description: "La vente est validée mais la mise à jour du crédit client a échoué. Vérifiez les crédits du client.",
          duration: 8000,
        });
      }

      // Notify the parent component (POS.tsx) to open receipt dialog
      options?.onSaleComplete?.({ receiptData, result });
    },
    onError: (error: unknown) => {
      let message = "Impossible d'enregistrer la vente";
      if (error instanceof Error) {
        message = error.message;
      } else if (typeof error === "object" && error !== null) {
        const err = error as Record<string, unknown>;
        if (typeof err.message === "string") {
          message = err.message;
        }
      }
      message = loyaltyRedeemErrorMessage(message) ?? message;
      const isPlanLimit = message.includes("Limite") || message.includes("plan") || message.includes("Upgrad");
      toast({
        variant: "destructive",
        title: isPlanLimit ? "Limite atteinte" : "Erreur de vente",
        description: isPlanLimit
          ? "Limite de ventes mensuelles atteinte pour votre plan. Upgradez votre abonnement."
          : message,
      });
      if (!isPlanLimit) {
        reportError(error instanceof Error ? error : new Error(message));
      }
    },
  });

  return createSaleMutation;
}
