/**
 * Purchase Orders Page â€” Manage supplier orders
 *
 * Features:
 * - List purchase orders with status filtering
 * - Create new orders with line items
 * - Receive orders (updates stock automatically)
 * - View order details with supplier info
 * - Gated by FeatureGate("supplier_management")
 */

import { useState } from "react";
import { buildAtomicPurchaseOrderArgs } from "@/lib/purchaseOrderValidation";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useDemo } from "@/contexts/DemoContext";
import { useStoreId } from "@/contexts/StoreContext";
import { DashboardLayout } from "@/components/dashboard/DashboardLayout";
import { DataErrorNotice } from "@/components/shared/DataErrorNotice";
import { FeatureGate } from "@/components/saas/PlanLimitGuard";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
import {
  Truck,
  Plus,
  Search,
  Package,
  Sparkles,
  Eye,
  Trash2,
  CheckCircle,
  Clock,
  Send,
  FileText,
  XCircle,
  Loader2,
  Download,
  Mail,
  MessageCircle,
} from "lucide-react";
import { useOrgSelector } from "@/hooks/useOrgSelector";
import { useToast } from "@/hooks/use-toast";
import { useCurrency } from "@/hooks/useCurrency";
import { useDisplayCurrency } from "@/hooks/useDisplayCurrency";
import { CurrencyDisplaySelector } from "@/components/ui/currency-display-selector";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { Supplier, Product } from "@/types";
import { ReceiveOrderForm } from "@/components/purchase-orders/ReceiveOrderForm";
import { reportError } from "@/lib/sentry";
import { Lock } from "lucide-react";

// â”€â”€â”€ Types â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

interface PurchaseOrderItem {
  id?: string;
  product_id: string | null;
  product_name: string;
  quantity_ordered: number;
  quantity_received: number;
  unit_cost: number;
  tax_rate: number;
  line_total: number;
  notes?: string;
}

interface PurchaseOrder {
  id: string;
  organization_id: string;
  store_id: string | null;
  supplier_id: string;
  order_number: string;
  status: "draft" | "sent" | "confirmed" | "partial" | "received" | "cancelled";
  order_date: string;
  expected_delivery: string | null;
  received_date: string | null;
  notes: string | null;
  subtotal: number;
  tax_amount: number;
  total_amount: number;
  currency: string;
  created_at: string;
  updated_at: string;
  // Joined
  supplier_name?: string;
  items?: PurchaseOrderItem[];
}

const STATUS_CONFIG: Record<string, { label: string; color: string; icon: typeof Clock }> = {
  draft: { label: "Brouillon", color: "bg-gray-100 text-gray-800", icon: FileText },
  sent: { label: "EnvoyÃ©e", color: "bg-blue-100 text-blue-800", icon: Send },
  confirmed: { label: "ConfirmÃ©e", color: "bg-cyan-100 text-cyan-800", icon: CheckCircle },
  partial: { label: "Partielle", color: "bg-amber-100 text-amber-800", icon: Package },
  received: { label: "ReÃ§ue", color: "bg-green-100 text-green-800", icon: CheckCircle },
  cancelled: { label: "AnnulÃ©e", color: "bg-red-100 text-red-800", icon: XCircle },
};

const PurchaseOrders = () => {
  const { user, profile, userRole } = useAuth();
  const navigate = useNavigate();
  const storeId = useStoreId();
  const { toast } = useToast();
  const { blockMutation } = useDemo();
  const { t } = useTranslation("common");
  const { formatPrice } = useCurrency();
  const { effectiveOrgId } = useOrgSelector();
  const {
    formatDisplayPrice,
    displayCurrencyCode,
    orgCurrencyCode,
    setDisplayCurrency,
    ratesLoading,
    refreshRates,
    isConverted,
  } = useDisplayCurrency();
  const queryClient = useQueryClient();

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [isReceiveOpen, setIsReceiveOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<PurchaseOrder | null>(null);
  const [formItems, setFormItems] = useState<PurchaseOrderItem[]>([
    { product_id: null, product_name: "", quantity_ordered: 1, quantity_received: 0, unit_cost: 0, tax_rate: 0, line_total: 0 },
  ]);
  const [formSupplier, setFormSupplier] = useState("");
  const [formNotes, setFormNotes] = useState("");
  const [formExpectedDelivery, setFormExpectedDelivery] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [isQuickCreatingProduct, setIsQuickCreatingProduct] = useState(false);
  const [quickProductName, setQuickProductName] = useState("");

  const canModify =
    userRole === "admin" || userRole === "manager" || userRole === "super_admin";

  // â”€â”€â”€ Fetch purchase orders â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const { data: orders, isLoading, error: ordersError, refetch: refetchOrders } = useQuery({
    queryKey: ["purchase-orders", user?.id, effectiveOrgId, statusFilter],
    queryFn: async () => {
      let query = supabase
        .from("purchase_orders")
        .select("*, suppliers(name)")
        .order("created_at", { ascending: false });

      if (statusFilter !== "all") {
        query = query.eq("status", statusFilter as PurchaseOrder["status"]);
      }
      if (effectiveOrgId) {
        query = query.eq("organization_id", effectiveOrgId);
      }

      const { data, error } = await query;
      if (error) throw error;
      return (data as (PurchaseOrder & { suppliers: { name: string } | null })[])?.map((o) => ({
        ...o,
        supplier_name: o.suppliers?.name || "Fournisseur inconnu",
      }));
    },
    enabled: !!user,
  });

  // â”€â”€â”€ Fetch suppliers for form â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const { data: suppliers, error: suppliersError, refetch: refetchSuppliers } = useQuery({
    queryKey: ["suppliers", "active-lookup", user?.id, effectiveOrgId],
    queryFn: async () => {
      let query = supabase
        .from("suppliers")
        .select("id, name")
        .eq("is_active", true)
        .order("name");
      if (effectiveOrgId) {
        query = query.eq("organization_id", effectiveOrgId);
      }
      const { data, error } = await query;
      if (error) throw error;
      return data as Pick<Supplier, "id" | "name">[];
    },
    enabled: !!user,
  });

  // â”€â”€â”€ Fetch products for form â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const { data: products, error: productsError, refetch: refetchProducts } = useQuery({
    queryKey: ["products-lookup", user?.id, effectiveOrgId],
    queryFn: async () => {
      let query = supabase
        .from("products")
        .select("id, name, cost_price")
        .eq("is_active", true);
      if (effectiveOrgId) {
        query = query.eq("organization_id", effectiveOrgId);
      }
      const { data, error } = await query
        .order("name")
        .limit(200);
      if (error) throw error;
      return data as Pick<Product, "id" | "name" | "cost_price">[];
    },
    enabled: !!user && isFormOpen,
    retry: 1,
  });

  // â”€â”€â”€ Quick create product from PO form â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const handleQuickCreateProduct = async (index: number) => {
    if (!quickProductName.trim()) return;
    setIsQuickCreatingProduct(true);
    try {
      const { data: productId, error } = await supabase.rpc("create_product", {
        p_name: quickProductName.trim(),
        p_price: 0,
        p_stock_quantity: 0,
        p_min_stock_alert: 0,
        p_cost_price: undefined,
        p_category_id: undefined,
        p_barcode: undefined,
        p_unit: "unitÃ©",
        p_supplier_id: undefined,
        p_store_id: storeId ?? undefined,
        p_description: undefined,
        p_image_url: undefined,
        p_is_active: true,
      });
      if (error) throw error;

      // Mettre Ã  jour la ligne avec le nouveau produit
      const newItems = [...formItems];
      newItems[index] = {
        ...newItems[index],
        product_id: productId,
        product_name: quickProductName.trim(),
      };
      setFormItems(newItems);

      toast({
        title: "Produit crÃ©Ã©",
        description: `Â« ${quickProductName.trim()} Â» ajoutÃ©. Prix Ã  dÃ©finir plus tard.`,
      });

      // Invalider le cache des produits pour que le dropdown se mette Ã  jour
      queryClient.invalidateQueries({ queryKey: ["products-lookup"] });
      queryClient.invalidateQueries({ queryKey: ["products"] });

      setQuickProductName("");
    } catch (err) {
      reportError(err instanceof Error ? err : new Error(String(err)));
      toast({
        variant: "destructive",
        title: "Erreur",
        description: "Impossible de crÃ©er le produit.",
      });
    } finally {
      setIsQuickCreatingProduct(false);
    }
  };

  // â”€â”€â”€ Create order â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const createMutation = useMutation({
    mutationFn: async () => {
      const args = buildAtomicPurchaseOrderArgs({
        storeId,
        supplierId: formSupplier,
        idempotencyKey,
        notes: formNotes,
        expectedDelivery: formExpectedDelivery,
        lines: formItems,
      });
      const { error } = await supabase.rpc("create_purchase_order_atomic", args);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["purchase-orders"] });
      toast({ title: "Commande crÃ©Ã©e" });
      setIsFormOpen(false);
      resetForm();
    },
    onError: (error: unknown) => {
      reportError(error, { action: "create_purchase_order" });
      toast({
        variant: "destructive",
        title: "Erreur",
        description: error instanceof RangeError ? error.message : "Impossible de crÃ©er la commande",
      });
    },
  });

  // â”€â”€â”€ Update status â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const updateStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: PurchaseOrder["status"] }) => {
      const { error } = await supabase
        .from("purchase_orders")
        .update({ status, updated_at: new Date().toISOString() })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["purchase-orders"] });
      toast({ title: "Statut mis Ã  jour" });
    },
    onError: (error: unknown) => {
      reportError(error);
      toast({
        variant: "destructive",
        title: "Erreur",
        description: "Impossible de modifier le statut",
      });
    },
  });

  // â”€â”€â”€ Delete order â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("purchase_orders")
        .delete()
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["purchase-orders"] });
      toast({ title: "Commande supprimÃ©e" });
      setIsDeleteOpen(false);
      setSelectedOrder(null);
    },
    onError: (error: unknown) => {
      reportError(error);
      toast({
        variant: "destructive",
        title: "Erreur",
        description: "Impossible de supprimer la commande",
      });
    },
  });

  // â”€â”€â”€ Helpers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const resetForm = () => {
    setFormSupplier("");
    setFormNotes("");
    setFormExpectedDelivery("");
    setIdempotencyKey(crypto.randomUUID());
    setFormItems([
      { product_id: null, product_name: "", quantity_ordered: 1, quantity_received: 0, unit_cost: 0, tax_rate: 0, line_total: 0 },
    ]);
  };

  const updateItem = (index: number, field: string, value: string | number) => {
    const updated = [...formItems];
    (updated[index] as unknown as Record<string, string | number | null>)[field] = value;
    // Recalculate line total
    if (["quantity_ordered", "unit_cost"].includes(field)) {
      updated[index].line_total =
        Number(updated[index].quantity_ordered) * Number(updated[index].unit_cost);
    }
    setFormItems(updated);
  };

  const addItem = () => {
    setFormItems([
      ...formItems,
      { product_id: null, product_name: "", quantity_ordered: 1, quantity_received: 0, unit_cost: 0, tax_rate: 0, line_total: 0 },
    ]);
  };

  const removeItem = (index: number) => {
    setFormItems(formItems.filter((_, i) => i !== index));
  };

  // â”€â”€â”€ Bon de commande (BL) â€” tÃ©lÃ©chargement â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const handleDownloadBL = (order: PurchaseOrder) => {
    const supplierName = order.supplier_name || "Fournisseur";
    const items = order.items || [];
    const date = format(new Date(order.order_date), "dd/MM/yyyy", { locale: fr });

    // Construire le HTML du bon de commande
    const itemsHtml = items.map((item, idx) => `
      <tr>
        <td style="padding:8px;border:1px solid #ddd;">${idx + 1}</td>
        <td style="padding:8px;border:1px solid #ddd;">${item.product_name || "-"}</td>
        <td style="padding:8px;border:1px solid #ddd;text-align:center;">${item.quantity_ordered}</td>
        <td style="padding:8px;border:1px solid #ddd;text-align:right;">${formatPrice(Number(item.unit_cost))}</td>
        <td style="padding:8px;border:1px solid #ddd;text-align:right;">${formatPrice(Number(item.unit_cost) * item.quantity_ordered)}</td>
      </tr>
    `).join("");

    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <title>Bon de commande ${order.order_number}</title>
        <style>
          body { font-family: Arial, sans-serif; margin: 20px; color: #333; }
          h1 { color: #F97316; }
          .header { display: flex; justify-content: space-between; margin-bottom: 20px; }
          .supplier { margin-bottom: 20px; }
          table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
          th { background: #F97316; color: white; padding: 8px; border: 1px solid #ddd; text-align: left; }
          .total { text-align: right; font-size: 18px; font-weight: bold; margin-top: 10px; }
          .notes { margin-top: 20px; padding: 10px; background: #f5f5f5; border-radius: 5px; }
        </style>
      </head>
      <body>
        <div class="header">
          <div>
            <h1>Bon de Commande</h1>
            <p><strong>NÂ° ${order.order_number}</strong></p>
            <p>Date : ${date}</p>
          </div>
          <div>
            <p><strong>${profile?.business_name || "MakitiPlus"}</strong></p>
            <p>${profile?.address || ""}</p>
            <p>${profile?.phone || ""}</p>
          </div>
        </div>
        <div class="supplier">
          <p><strong>Fournisseur :</strong> ${supplierName}</p>
          ${order.expected_delivery ? `<p><strong>Livraison prÃ©vue :</strong> ${format(new Date(order.expected_delivery), "dd/MM/yyyy", { locale: fr })}</p>` : ""}
        </div>
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Produit</th>
              <th style="text-align:center;">QtÃ©</th>
              <th style="text-align:right;">Prix unitaire</th>
              <th style="text-align:right;">Total</th>
            </tr>
          </thead>
          <tbody>
            ${itemsHtml}
          </tbody>
        </table>
        <div class="total">
          <p>Sous-total : ${formatPrice(Number(order.subtotal))}</p>
          <p>Total : ${formatPrice(Number(order.total_amount))}</p>
        </div>
        ${order.notes ? `<div class="notes"><strong>Notes :</strong> ${order.notes}</div>` : ""}
      </body>
      </html>
    `;

    // Ouvrir dans une nouvelle fenÃªtre pour impression/tÃ©lÃ©chargement
    const printWindow = window.open("", "_blank");
    if (printWindow) {
      printWindow.document.write(html);
      printWindow.document.close();
      printWindow.print();
    } else {
      toast({
        variant: "destructive",
        title: "Popup bloquÃ©",
        description: "Autorisez les popups pour tÃ©lÃ©charger le bon de commande.",
      });
    }
  };

  // â”€â”€â”€ Envoyer par email â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const handleSendEmail = async (order: PurchaseOrder) => {
    // RÃ©cupÃ©rer l'email du fournisseur
    const { data: supplier } = await supabase
      .from("suppliers")
      .select("email, phone, name")
      .eq("id", order.supplier_id)
      .single();

    if (!supplier?.email) {
      toast({
        variant: "destructive",
        title: "Email manquant",
        description: `Le fournisseur "${supplier?.name || ""}" n'a pas d'email. Ajoutez-le dans la page Fournisseurs.`,
      });
      return;
    }

    const subject = `Bon de commande ${order.order_number}`;
    const body = `Bonjour,

Veuillez trouver ci-dessous notre bon de commande :

NÂ° : ${order.order_number}
Date : ${format(new Date(order.order_date), "dd/MM/yyyy", { locale: fr })}
Fournisseur : ${order.supplier_name}
Total : ${formatPrice(Number(order.total_amount))}

Articles :
${(order.items || []).map((item, i) => `${i + 1}. ${item.product_name} â€” QtÃ©: ${item.quantity_ordered} â€” Prix: ${formatPrice(Number(item.unit_cost))}`).join("\n")}

${order.notes ? `Notes : ${order.notes}` : ""}

Cordialement,
${profile?.business_name || "MakitiPlus"}
${profile?.phone || ""}`;

    // Ouvrir le client email avec mailto
    window.location.href = `mailto:${supplier.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

    toast({
      title: "Email prÃ©parÃ©",
      description: `Votre client email s'ouvre avec le bon de commande pour ${supplier.email}`,
    });
  };

  // â”€â”€â”€ Envoyer par WhatsApp â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const handleSendWhatsApp = async (order: PurchaseOrder) => {
    // RÃ©cupÃ©rer le tÃ©lÃ©phone du fournisseur
    const { data: supplier } = await supabase
      .from("suppliers")
      .select("phone, name")
      .eq("id", order.supplier_id)
      .single();

    if (!supplier?.phone) {
      toast({
        variant: "destructive",
        title: "TÃ©lÃ©phone manquant",
        description: `Le fournisseur "${supplier?.name || ""}" n'a pas de tÃ©lÃ©phone. Ajoutez-le dans la page Fournisseurs.`,
      });
      return;
    }

    // Nettoyer le numÃ©ro (enlever espaces, +, etc.)
    const cleanPhone = supplier.phone.replace(/[\s+\-()]/g, "");

    const message = `Bonjour,

Voici notre bon de commande :

NÂ° : ${order.order_number}
Date : ${format(new Date(order.order_date), "dd/MM/yyyy", { locale: fr })}
Total : ${formatPrice(Number(order.total_amount))}

Articles :
${(order.items || []).map((item, i) => `${i + 1}. ${item.product_name} â€” QtÃ©: ${item.quantity_ordered} â€” Prix: ${formatPrice(Number(item.unit_cost))}`).join("\n")}

${order.notes ? `Notes : ${order.notes}` : ""}

Cordialement,
${profile?.business_name || "MakitiPlus"}`;

    // Ouvrir WhatsApp avec le message prÃ©-rempli
    window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`, "_blank");

    toast({
      title: "WhatsApp ouvert",
      description: `WhatsApp s'ouvre avec le bon de commande pour ${supplier.phone}`,
    });
  };

  const handleProductSelect = (index: number, productId: string) => {
    const product = products?.find((p) => p.id === productId);
    if (product) {
      const updated = [...formItems];
      updated[index].product_id = product.id;
      updated[index].product_name = product.name;
      updated[index].unit_cost = Number(product.cost_price || 0);
      updated[index].line_total = updated[index].quantity_ordered * updated[index].unit_cost;
      setFormItems(updated);
    }
  };

  const filtered = orders?.filter(
    (o) =>
      o.order_number.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (o.supplier_name || "").toLowerCase().includes(searchQuery.toLowerCase())
  );

  // â”€â”€â”€ Stats â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const totalOrders = orders?.length || 0;
  const pendingOrders = orders?.filter((o) => ["draft", "sent", "confirmed"].includes(o.status)).length || 0;
  const totalValue = orders?.reduce((s, o) => s + Number(o.total_amount || 0), 0) || 0;
  const lookupDataError = suppliersError || productsError;

  return (
    <DashboardLayout>
      <FeatureGate
        feature="supplier_management"
        fallback={
          <div className="fl×Ít¶‰žËkºwµçVSÒ''F–Â#å'F–VÆÆSÂõ6VÆV7D—FVÓà¢Å6VÆV7D—FVÒfÇVSÒ'&V6V—fVB#å&\:wVSÂõ6VÆV7D—FVÓà¢Å6VÆV7D—FVÒfÇVSÒ&6æ6VÆÆVB#äæçVÌ:–SÂõ6VÆV7D—FVÓà¢Âõ6VÆV7D6öçFVçCà¢Âõ6VÆV7Cà¢ÂöF—cà ¢²ò¢F&ÆR¢÷Ð¢¶—4ÆöF–ærò€¢ÆF—b6Æ74æÖSÒ&fÆW‚—FV×2Ö6VçFW"§W7F–g’Ö6VçFW"’Ó"#à¢ÄÆöFW#"6Æ74æÖSÒ&‚Ó‚rÓ‚æ–ÖFR×7–âFW‡B×&–Ö'’"óà¢ÂöF—cà¢’¢÷&FW'4W'&÷"òçVÆÂ¢f–ÇFW&VBbbf–ÇFW&VBæÆVæwF‚âò€¢Ä6&B6Æ74æÖSÒ&6&BÖVÆWfFVBÖ–â×rÓ#à¢Ä6&D6öçFVçB6Æ74æÖSÒ'Ó#à¢ÆF—b6Æ74æÖSÒ&÷fW&fÆ÷r×‚ÖWFò#à¢ÅF&ÆSà¢ÅF&ÆT†VFW#à¢ÅF&ÆU&÷sà¢ÅF&ÆT†VCäì+6öÖÖæFSÂõF&ÆT†VCà¢ÅF&ÆT†VCäf÷W&æ—76WW#ÂõF&ÆT†VCà¢ÅF&ÆT†VB6Æ74æÖSÒ&†–FFVâ6Ó§F&ÆRÖ6VÆÂ#äFFSÂõF&ÆT†VCà¢ÅF&ÆT†VB6Æ74æÖSÒ&†–FFVâÖC§F&ÆRÖ6VÆÂ#äÆ—g&—6öâ,:—gVSÂõF&ÆT†VCà¢ÅF&ÆT†VCå7FGWCÂõF&ÆT†VCà¢ÅF&ÆT†VB6Æ74æÖSÒ'FW‡B×&–v‡B#äÖöçFçCÂõF&ÆT†VCà¢ÅF&ÆT†VB6Æ74æÖSÒ'FW‡B×&–v‡B#ä7F–öç3ÂõF&ÆT†VCà¢ÂõF&ÆU&÷sà¢ÂõF&ÆT†VFW#à¢ÅF&ÆT&öG“à¢¶f–ÇFW&VBæÖ‚†÷&FW"’Óâ°¢6öç7B7FGW46öæf–rÒ5DEU5ô4ôäd”u¶÷&FW"ç7FGW5ÒÇÂ5DEU5ô4ôäd”ræG&gC°¢6öç7B7FGW4–6öâÒ7FGW46öæf–ræ–6öã°¢&WGW&â€¢ÅF&ÆU&÷r¶W“×¶÷&FW"æ–GÓà¢ÅF&ÆT6VÆÂ6Æ74æÖSÒ&föçBÖÖVF—VÒ#à¢¶÷&FW"æ÷&FW%öçVÖ&W'Ð¢ÂõF&ÆT6VÆÃà¢ÅF&ÆT6VÆÃç¶÷&FW"ç7WÆ–W%öæÖWÓÂõF&ÆT6VÆÃà¢ÅF&ÆT6VÆÂ6Æ74æÖSÒ&†–FFVâ6Ó§F&ÆRÖ6VÆÂ#à¢¶f÷&ÖB†æWrFFR†÷&FW"æ÷&FW%öFFR’Â&FBÔÔÒ———’"Â²Æö6ÆS¢g"Ò—Ð¢ÂõF&ÆT6VÆÃà¢ÅF&ÆT6VÆÂ6Æ74æÖSÒ&†–FFVâÖC§F&ÆRÖ6VÆÂ#à¢¶÷&FW"æW‡V7FVEöFVÆ—fW'¢òf÷&ÖB†æWrFFR†÷&FW"æW‡V7FVEöFVÆ—fW'’’Â&FBÔÔÒ———’"Â²Æö6ÆS¢g"Ò¢¢"Ò'Ð¢ÂõF&ÆT6VÆÃà¢ÅF&ÆT6VÆÃà¢Ä&FvR6Æ74æÖS×·7FGW46öæf–ræ6öÆ÷'Óà¢Å7FGW4–6öâ6Æ74æÖSÒ&‚Ó2rÓ2×"Ó"óà¢·7FGW46öæf–ræÆ&VÇÐ¢Âô&FvSà¢ÂõF&ÆT6VÆÃà¢ÅF&ÆT6VÆÂ6Æ74æÖSÒ'FW‡B×&–v‡BföçBÖÖVF—VÒF'VÆ"ÖçV×2#à¢¶f÷&ÖDF—7Æ•&–6R„çVÖ&W"†÷&FW"çF÷FÅöÖ÷VçB’Â²6†÷t÷&–v–æÃ¢—46öçfW'FVBÒ—Ð¢ÂõF&ÆT6VÆÃà¢ÅF&ÆT6VÆÂ6Æ74æÖSÒ'FW‡B×&–v‡B#à¢ÆF—b6Æ74æÖSÒ&fÆW‚fÆW‚×w&§W7F–g’ÖVæBvÓ#à¢Ä'WGFöà¢f&–çCÒ&v†÷7B ¢6—¦SÒ&–6öâ ¢öä6Æ–6³×²‚’Óâ°¢6WE6VÆV7FVD÷&FW"†÷&FW"“°¢6WD—4FWF–Ä÷Vâ‡G'VR“°¢×Ð¢&–ÖÆ&VÃÒ%fö—"ÆW2L:—F–Ç2 ¢à¢ÄW–R6Æ74æÖSÒ&‚ÓBrÓB"óà¢Âô'WGFöãà¢¶6äÖöF–g’bb÷&FW"ç7FGW2ÓÓÒ&G&gB"bb€¢Ä'WGFöà¢f&–çCÒ&v†÷7B ¢6—¦SÒ&–6öâ ¢öä6Æ–6³×²‚’Óâ°¢–b†&Æö6´×WFF–öâ‡B‚&FVÖòæ7F–öç2æVF—D÷&FW%7FGW2"’’’&WGW&ã°¢WFFU7FGW4×WFF–öâæ×WFFR‡²–C¢÷&FW"æ–BÂ7FGW3¢'6VçB"Ò“°¢×Ð¢&–ÖÆ&VÃÒ$Vçf÷–W"Æ6öÖÖæFR ¢à¢Å6VæB6Æ74æÖSÒ&‚ÓBrÓBFW‡BÖ&ÇVRÓS"óà¢Âô'WGFöãà¢—Ð¢¶6äÖöF–g’bb²'6VçB"Â&6öæf—&ÖVB%Òæ–æ6ÇVFW2†÷&FW"ç7FGW2’bb€¢Ä'WGFöà¢f&–çCÒ&v†÷7B ¢6—¦SÒ&–6öâ ¢öä6Æ–6³×²‚’Óâ°¢6WE6VÆV7FVD÷&FW"†÷&FW"“°¢6WD—5&V6V—fT÷Vâ‡G'VR“°¢×Ð¢&–ÖÆ&VÃÒ%,:–6WF–öææW" ¢à¢Ä6†V6´6—&6ÆR6Æ74æÖSÒ&‚ÓBrÓBFW‡BÖw&VVâÓS"óà¢Âô'WGFöãà¢—Ð¢¶6äÖöF–g’bb²&G&gB%Òæ–æ6ÇVFW2†÷&FW"ç7FGW2’bb€¢Ä'WGFöà¢f&–çCÒ&v†÷7B ¢6—¦SÒ&–6öâ ¢öä6Æ–6³×²‚’Óâ°¢6WE6VÆV7FVD÷&FW"†÷&FW"“°¢6WD—4FVÆWFT÷Vâ‡G'VR“°¢×Ð¢&–ÖÆ&VÃÒ%7W&–ÖW" ¢à¢ÅG&6ƒ"6Æ74æÖSÒ&‚ÓBrÓBFW‡BÖFW7G'V7F—fR"óà¢Âô'WGFöãà¢—Ð¢ÂöF—cà¢ÂõF&ÆT6VÆÃà¢ÂõF&ÆU&÷sà¢“°¢Ò—Ð¢ÂõF&ÆT&öG“à¢ÂõF&ÆSà¢ÂöF—cà¢Âô6&D6öçFVçCà¢Âô6&Cà¢’¢€¢ÆF—b6Æ74æÖSÒ'FW‡BÖ6VçFW"’Ó"&rÖ6&B&÷VæFVB×†Â&÷&FW"#à¢ÅG'V6²6Æ74æÖSÒ&‚Ó"rÓ"×‚ÖWFòÖ"ÓBFW‡BÖ×WFVBÖf÷&Vw&÷VæB÷6—G’ÓS"óà¢Æƒ26Æ74æÖSÒ'FW‡BÖÆrföçBÖÖVF—VÒÖ"Ó"#äV7VæR6öÖÖæFSÂöƒ3à¢Ç6Æ74æÖSÒ'FW‡BÖ×WFVBÖf÷&Vw&÷VæBÖ"ÓB#à¢7,:–W¢f÷G&R&VÖœ:‡&R6öÖÖæFRf÷W&æ—76WW ¢Â÷à¢¶6äÖöF–g’bb€¢Ä'WGFöâöä6Æ–6³×²‚’Óâ²&W6WDf÷&Ò‚“²6WD—4f÷&Ô÷Vâ‡G'VR“²×Òf&–çCÒ&÷WFÆ–æR#à¢ÅÇW26Æ74æÖSÒ&‚ÓBrÓB×"Ó""óà¢æ÷WfVÆÆR6öÖÖæFP¢Âô'WGFöãà¢—Ð¢ÂöF—cà¢—Ð ¢²ò¢7&VFR÷&FW"F–Æör¢÷Ð¢ÄF–Æör÷Vã×¶—4f÷&Ô÷VçÒöä÷Vä6†ævS×·6WD—4f÷&Ô÷VçÓà¢ÄF–Æöt6öçFVçB6Æ74æÖSÒ'6Ó¦Ö‚×rÓ7†ÂÖ‚Ö‚Õ³ƒVGf…Ò÷fW&fÆ÷r×’ÖWFò"&–ÖFW67&–&VF'“×·VæFVf–æVGÓà¢ÄF–Æöt†VFW#à¢ÄF–ÆöuF—FÆSäæ÷WfVÆÆR6öÖÖæFRf÷W&æ—76WW#ÂôF–ÆöuF—FÆSà¢ÄF–ÆötFW67&—F–öâ6Æ74æÖSÒ'7"ÖöæÇ’#à¢f÷&×VÆ—&RFR7,:–F–öâBwVæR6öÖÖæFRf÷W&æ—76WW ¢ÂôF–ÆötFW67&—F–öãà¢ÂôF–Æöt†VFW#à¢ÆF—b6Æ74æÖSÒ'76R×’ÓB#à¢²ò¢7WÆ–W"bFFR¢÷Ð¢ÆF—b6Æ74æÖSÒ&w&–Bw&–BÖ6öÇ2Ó6Ó¦w&–BÖ6öÇ2Ó"vÓB#à¢ÆF—b6Æ74æÖSÒ'76R×’Ó"#à¢ÄÆ&VÃäf÷W&æ—76WW"£ÂôÆ&VÃà¢Å6VÆV7BfÇVS×¶f÷&Õ7WÆ–W'ÒöåfÇVT6†ævS×·6WDf÷&Õ7WÆ–W'Óà¢Å6VÆV7EG&–vvW#à¢Å6VÆV7EfÇVRÆ6V†öÆFW#Ò%<:–ÆV7F–öææW"Vâf÷W&æ—76WW""óà¢Âõ6VÆV7EG&–vvW#à¢Å6VÆV7D6öçFVçCà¢·7WÆ–W'3òæÖ‚‡2’Óâ€¢Å6VÆV7D—FVÒ¶W“×·2æ–GÒfÇVS×·2æ–GÓà¢·2ææÖWÐ¢Âõ6VÆV7D—FVÓà¢’—Ð¢Âõ6VÆV7D6öçFVçCà¢Âõ6VÆV7Cà¢ÂöF—cà¢ÆF—b6Æ74æÖSÒ'76R×’Ó"#à¢ÄÆ&VÃäÆ—g&—6öâ,:—gVSÂôÆ&VÃà¢Ä–çW@¢G—SÒ&FFR ¢fÇVS×¶f÷&ÔW‡V7FVDFVÆ—fW'—Ð¢öä6†ævS×²†R’Óâ6WDf÷&ÔW‡V7FVDFVÆ—fW'’†RçF&vWBçfÇVR—Ð¢óà¢ÂöF—cà¢ÂöF—cà ¢²ò¢Æ–æR—FV×2¢÷Ð¢ÆF—b6Æ74æÖSÒ'76R×’Ó2#à¢ÆF—b6Æ74æÖSÒ&fÆW‚—FV×2Ö6VçFW"§W7F–g’Ö&WGvVVâ#à¢ÄÆ&VÃä'F–6ÆW3ÂôÆ&VÃà¢Ä'WGFöâf&–çCÒ&÷WFÆ–æR"6—¦SÒ'6Ò"öä6Æ–6³×¶FD—FV×Ò6Æ74æÖSÒ&vÓ#à¢ÅÇW26Æ74æÖSÒ&‚Ó2rÓ2"óà¢¦÷WFW ¢Âô'WGFöãà¢ÂöF—cà¢¶f÷&Ô—FV×2æÖ‚†—FVÒÂ–æFW‚’Óâ€¢ÆF—b¶W“×¶–æFW‡Ò6Æ74æÖSÒ&w&–Bw&–BÖ6öÇ2Ó6Ó¦w&–BÖ6öÇ2Ó"vÓ"—FV×2ÖVæB#à¢ÆF—b6Æ74æÖSÒ'6Ó¦6öÂ×7âÓB#à¢¶–æFW‚ÓÓÒbbÄÆ&VÂ6Æ74æÖSÒ'FW‡B×‡2#å&öGV—CÂôÆ&VÃçÐ¢¶—FVÒç&öGV7Eö–Bò€¢ÆF—b6Æ74æÖSÒ&fÆW‚—FV×2Ö6VçFW"vÓ"#à¢Å6VÆV7@¢fÇVS×¶—FVÒç&öGV7Eö–BÇÂ"'Ð¢öåfÇVT6†ævS×²‡b’Óâ†æFÆU&öGV7E6VÆV7B†–æFW‚Âb—Ð¢à¢Å6VÆV7EG&–vvW"6Æ74æÖSÒ&‚Ó’FW‡B×6Ò#à¢Å6VÆV7EfÇVRÆ6V†öÆFW#Ò%<:–ÆV7F–öææW""óà¢Âõ6VÆV7EG&–vvW#à¢Å6VÆV7D6öçFVçCà¢·&öGV7G3òæÖ‚‡’Óâ€¢Å6VÆV7D—FVÒ¶W“×·æ–GÒfÇVS×·æ–GÓà¢·ææÖWÐ¢Âõ6VÆV7D—FVÓà¢’—Ð¢Âõ6VÆV7D6öçFVçCà¢Âõ6VÆV7Cà¢ÂöF—cà¢’¢€¢ÆF—b6Æ74æÖSÒ'76R×’Ó#à¢Å6VÆV7@¢fÇVS×¶—FVÒç&öGV7Eö–BÇÂ"'Ð¢öåfÇVT6†ævS×²‡b’Óâ†æFÆU&öGV7E6VÆV7B†–æFW‚Âb—Ð¢à¢Å6VÆV7EG&–vvW"6Æ74æÖSÒ&‚Ó’FW‡B×6Ò#à¢Å6VÆV7EfÇVRÆ6V†öÆFW#Ò%<:–ÆV7F–öææW""óà¢Âõ6VÆV7EG&–vvW#à¢Å6VÆV7D6öçFVçCà¢·&öGV7G3òæÖ‚‡’Óâ€¢Å6VÆV7D—FVÒ¶W“×·æ–GÒfÇVS×·æ–GÓà¢·ææÖWÐ¢Âõ6VÆV7D—FVÓà¢’—Ð¢Âõ6VÆV7D6öçFVçCà¢Âõ6VÆV7Cà¢²ò¢7,:–F–öâ&–FRFR&öGV—B(	BF÷V¦÷W'2f—6–&ÆR¢÷Ð¢ÆF—b6Æ74æÖSÒ&fÆW‚vÓ#à¢Ä–çW@¢G—SÒ'FW‡B ¢Æ6V†öÆFW#Ò$÷R7,:–W"Vâæ÷WfVR&öGV—Bâââ ¢fÇVS×·V–6µ&öGV7DæÖWÐ¢öä6†ævS×²†R’Óâ6WEV–6µ&öGV7DæÖR†RçF&vWBçfÇVR—Ð¢6Æ74æÖSÒ&‚Ó’FW‡B×6ÒfÆW‚Ó ¢öä¶W”F÷vã×²†R’Óâ°¢–b†Ræ¶W’ÓÓÒ$VçFW""bbV–6µ&öGV7DæÖRçG&–Ò‚’’°¢Rç&WfVçDFVfVÇB‚“°¢†æFÆUV–6´7&VFU&öGV7B†–æFW‚“°¢Ð¢×Ð¢óà¢Ä'WGFöà¢G—SÒ&'WGFöâ ¢f&–çCÒ&÷WFÆ–æR ¢6—¦SÒ'6Ò ¢6Æ74æÖSÒ&vÓ6‡&–æ²Ó ¢F—6&ÆVC×²V–6µ&öGV7DæÖRçG&–Ò‚’ÇÂ—5V–6´7&VF–æu&öGV7GÐ¢öä6Æ–6³×²‚’Óâ†æFÆUV–6´7&VFU&öGV7B†–æFW‚—Ð¢à¢Å7&¶ÆW26Æ74æÖSÒ&‚Ó2rÓ2"óà¢¶—5V–6´7&VF–æu&öGV7Bò"âââ"¢$7,:–W"'Ð¢Âô'WGFöãà¢ÂöF—cà¢ÂöF—cà¢—Ð¢ÂöF—cà¢ÆF—b6Æ74æÖSÒ'6Ó¦6öÂ×7âÓ"#à¢¶–æFW‚ÓÓÒbbÄÆ&VÂ6Æ74æÖSÒ'FW‡B×‡2#åL:“ÂôÆ&VÃçÐ¢Ä–çW@¢G—SÒ&çVÖ&W" ¢Ö–ã×³Ð¢fÇVS×¶—FVÒçVçF—G•ö÷&FW&VGÐ¢öä6†ævS×²†R’ÓâWFFT—FVÒ†–æFW‚Â'VçF—G•ö÷&FW&VB"ÂçVÖ&W"†RçF&vWBçfÇVR’—Ð¢6Æ74æÖSÒ&‚Ó’FW‡B×6Ò ¢óà¢ÂöF—cà¢ÆF—b6Æ74æÖSÒ'6Ó¦6öÂ×7âÓ2#à¢¶–æFW‚ÓÓÒbbÄÆ&VÂ6Æ74æÖSÒ'FW‡B×‡2#å&—‚Væ—F—&SÂôÆ&VÃçÐ¢Ä–çW@¢G—SÒ&çVÖ&W" ¢Ö–ã×³Ð¢fÇVS×¶—FVÒçVæ—Eö6÷7GÐ¢öä6†ævS×²†R’ÓâWFFT—FVÒ†–æFW‚Â'Væ—Eö6÷7B"ÂçVÖ&W"†RçF&vWBçfÇVR’—Ð¢6Æ74æÖSÒ&‚Ó’FW‡B×6Ò ¢óà¢ÂöF—cà¢ÆF—b6Æ74æÖSÒ'6Ó¦6öÂ×7âÓ"#à¢¶–æFW‚ÓÓÒbbÄÆ&VÂ6Æ74æÖSÒ'FW‡B×‡2#åF÷FÃÂôÆ&VÃçÐ¢ÆF—b6Æ74æÖSÒ&‚Ó’‚Ó2fÆW‚—FV×2Ö6VçFW"FW‡B×6ÒföçBÖÖVF—VÒ&rÖ×WFVB&÷VæFVBÖÖB#à¢¶f÷&ÖDF—7Æ•&–6R†—FVÒæÆ–æU÷F÷FÂÂ²6†÷t÷&–v–æÃ¢—46öçfW'FVBÒ—Ð¢ÂöF—cà¢ÂöF—cà¢ÆF—b6Æ74æÖSÒ'6Ó¦6öÂ×7âÓ#à¢Ä'WGFöà¢f&–çCÒ&v†÷7B ¢6—¦SÒ&–6öâ ¢6Æ74æÖSÒ&‚Ó’rÓ’ ¢öä6Æ–6³×²‚’Óâ&VÖ÷fT—FVÒ†–æFW‚—Ð¢F—6&ÆVC×¶f÷&Ô—FV×2æÆVæwF‚ÃÒÐ¢&–ÖÆ&VÃÒ%7W&–ÖW"Âv'F–6ÆR ¢à¢ÅG&6ƒ"6Æ74æÖSÒ&‚Ó2ãRrÓ2ãRFW‡BÖFW7G'V7F—fR"óà¢Âô'WGFöãà¢ÂöF—cà¢ÂöF—cà¢’—Ð¢ÂöF—cà ¢²ò¢F÷FÇ2¢÷Ð¢ÆF—b6Æ74æÖSÒ&fÆW‚§W7F–g’ÖVæB&÷&FW"×BBÓB#à¢ÆF—b6Æ74æÖSÒ'FW‡B×&–v‡B76R×’Ó#à¢Ç6Æ74æÖSÒ'FW‡B×6Ò#à¢6÷W2×F÷FÂ¢Ç7â6Æ74æÖSÒ&föçBÖÖVF—VÒ#ç¶f÷&ÖDF—7Æ•&–6R†f÷&Ô—FV×2ç&VGV6R‚‡2Â’’Óâ2²’æÆ–æU÷F÷FÂÂ’Â²6†÷t÷&–v–æÃ¢—46öçfW'FVBÒ—ÓÂ÷7ãà¢Â÷à¢Ç6Æ74æÖSÒ'FW‡B×6Ò#åF†W2¢¶f÷&ÖDF—7Æ•&–6R†f÷&Ô—FV×2ç&VGV6R‚‡2Â’’Óâ2²’æÆ–æU÷F÷FÂ¢’çF…÷&FRòÂ’Â²6†÷t÷&–v–æÃ¢—46öçfW'FVBÒ—ÓÂ÷à¢Ç6Æ74æÖSÒ'FW‡BÖÆrföçBÖ&öÆB#à¢F÷FÂ¢¶f÷&ÖDF—7Æ•&–6R†f÷&Ô—FV×2ç&VGV6R‚‡2Â’’Óâ2²’æÆ–æU÷F÷FÂ¢ƒ²’çF…÷&FRò’Â’Â²6†÷t÷&–v–æÃ¢—46öçfW'FVBÒ—Ð¢Â÷à¢ÂöF—cà¢ÂöF—cà ¢²ò¢æ÷FW2¢÷Ð¢ÆF—b6Æ74æÖSÒ'76R×’Ó"#à¢ÄÆ&VÃäæ÷FW3ÂôÆ&VÃà¢ÅFW‡F&V¢fÇVS×¶f÷&Ôæ÷FW7Ð¢öä6†ævS×²†R’Óâ6WDf÷&Ôæ÷FW2†RçF&vWBçfÇVR—Ð¢Æ6V†öÆFW#Ò$–ç7G'V7F–öç27:–6–ÆW2Â6öæF—F–öç2âââ ¢&÷w3×³'Ð¢óà¢ÂöF—cà¢ÂöF—cà¢ÄF–Æötfö÷FW#à¢Ä'WGFöà¢öä6Æ–6³×²‚’Óâ°¢–b†&Æö6´×WFF–öâ‡B‚&FVÖòæ7F–öç2æ7&VFT÷&FW""’’’&WGW&ã°¢7&VFT×WFF–öâæ×WFFR‚“°¢×Ð¢F—6&ÆVC×¶7&VFT×WFF–öâæ—5VæF–ærÇÂf÷&Õ7WÆ–W"ÇÂ7F÷&T–GÐ¢6Æ74æÖSÒ&vÓ" ¢à¢¶7&VFT×WFF–öâæ—5VæF–ærò€¢ÄÆöFW#"6Æ74æÖSÒ&‚ÓBrÓBæ–ÖFR×7–â"óà¢’¢€¢ÅÇW26Æ74æÖSÒ&‚ÓBrÓB"óà¢—Ð¢7,:–W"Æ6öÖÖæFP¢Âô'WGFöãà¢ÂôF–Æötfö÷FW#à¢ÂôF–Æöt6öçFVçCà¢ÂôF–Æösà ¢²ò¢FWF–ÂF–Æör¢÷Ð¢ÄF–Æör÷Vã×¶—4FWF–Ä÷VçÒöä÷Vä6†ævS×·6WD—4FWF–Ä÷VçÓà¢ÄF–Æöt6öçFVçB6Æ74æÖSÒ'6Ó¦Ö‚×rÓ'†Â"&–ÖFW67&–&VF'“×·VæFVf–æVGÓà¢ÄF–Æöt†VFW#à¢ÄF–ÆöuF—FÆSäL:—F–Ç26öÖÖæFR·6VÆV7FVD÷&FW#òæ÷&FW%öçVÖ&W'ÓÂôF–ÆöuF—FÆSà¢ÂôF–Æöt†VFW#à¢·6VÆV7FVD÷&FW"bb€¢ÆF—b6Æ74æÖSÒ'76R×’ÓB#à¢ÆF—b6Æ74æÖSÒ&w&–Bw&–BÖ6öÇ2Ó6Ó¦w&–BÖ6öÇ2Ó"vÓBFW‡B×6Ò#à¢ÆF—cà¢Ç6Æ74æÖSÒ'FW‡BÖ×WFVBÖf÷&Vw&÷VæB#äf÷W&æ—76WW#Â÷à¢Ç6Æ74æÖSÒ&föçBÖÖVF—VÒ#ç·6VÆV7FVD÷&FW"ç7WÆ–W%öæÖWÓÂ÷à¢ÂöF—cà¢ÆF—cà¢Ç6Æ74æÖSÒ'FW‡BÖ×WFVBÖf÷&Vw&÷VæB#å7FGWCÂ÷à¢Ä&FvR6Æ74æÖS×µ5DEU5ô4ôäd”u·6VÆV7FVD÷&FW"ç7FGW5Óòæ6öÆ÷'Óà¢µ5DEU5ô4ôäd”u·6VÆV7FVD÷&FW"ç7FGW5ÓòæÆ&VÇÐ¢Âô&FvSà¢ÂöF—cà¢ÆF—cà¢Ç6Æ74æÖSÒ'FW‡BÖ×WFVBÖf÷&Vw&÷VæB#äFFR6öÖÖæFSÂ÷à¢Ç6Æ74æÖSÒ&föçBÖÖVF—VÒ#à¢¶f÷&ÖB†æWrFFR‡6VÆV7FVD÷&FW"æ÷&FW%öFFR’Â&FBÔÔÔÒ———’"Â²Æö6ÆS¢g"Ò—Ð¢Â÷à¢ÂöF—cà¢ÆF—cà¢Ç6Æ74æÖSÒ'FW‡BÖ×WFVBÖf÷&Vw&÷VæB#äÖöçFçBF÷FÃÂ÷à¢Ç6Æ74æÖSÒ&föçBÖ&öÆBFW‡BÖÆr#à¢¶f÷&ÖDF—7Æ•&–6R„çVÖ&W"‡6VÆV7FVD÷&FW"çF÷FÅöÖ÷VçB’Â²6†÷t÷&–v–æÃ¢—46öçfW'FVBÒ—Ð¢Â÷à¢ÂöF—cà¢ÂöF—cà¢·6VÆV7FVD÷&FW"ææ÷FW2bb€¢ÆF—b6Æ74æÖSÒ'Ó2&rÖ×WFVB&÷VæFVBÖÆr#à¢Ç6Æ74æÖSÒ'FW‡B×6ÒFW‡BÖ×WFVBÖf÷&Vw&÷VæB#ç·6VÆV7FVD÷&FW"ææ÷FW7ÓÂ÷à¢ÂöF—cà¢—Ð ¢²ò¢7F–öç2¢L:–Ì:–6†&vW"$Â²VÖ–Â²v†G4¢÷Ð¢ÆF—b6Æ74æÖSÒ&fÆW‚fÆW‚×w&vÓ"BÓ"&÷&FW"×B#à¢Ä'WGFöà¢f&–çCÒ&÷WFÆ–æR ¢6—¦SÒ'6Ò ¢6Æ74æÖSÒ&vÓ" ¢öä6Æ–6³×²‚’Óâ†æFÆTF÷væÆöD$Â‡6VÆV7FVD÷&FW"—Ð¢à¢ÄF÷væÆöB6Æ74æÖSÒ&‚ÓBrÓB"óà¢L:–Ì:–6†&vW"ÆR$À¢Âô'WGFöãà¢Ä'WGFöà¢f&–çCÒ&÷WFÆ–æR ¢6—¦SÒ'6Ò ¢6Æ74æÖSÒ&vÓ" ¢öä6Æ–6³×²‚’Óâ†æFÆU6VæDVÖ–Â‡6VÆV7FVD÷&FW"—Ð¢à¢ÄÖ–Â6Æ74æÖSÒ&‚ÓBrÓB"óà¢VÖ–À¢Âô'WGFöãà¢Ä'WGFöà¢f&–çCÒ&÷WFÆ–æR ¢6—¦SÒ'6Ò ¢6Æ74æÖSÒ&vÓ" ¢öä6Æ–6³×²‚’Óâ†æFÆU6VæEv†G4‡6VÆV7FVD÷&FW"—Ð¢à¢ÄÖW76vT6—&6ÆR6Æ74æÖSÒ&‚ÓBrÓB"óà¢v†G4 ¢Âô'WGFöãà¢ÂöF—cà¢ÂöF—cà¢—Ð¢ÂôF–Æöt6öçFVçCà¢ÂôF–Æösà ¢²ò¢FVÆWFR6öæf—&ÖF–öâ¢÷Ð¢ÄÆW'DF–Æör÷Vã×¶—4FVÆWFT÷VçÒöä÷Vä6†ævS×·6WD—4FVÆWFT÷VçÓà¢ÄÆW'DF–Æöt6öçFVçCà¢ÄÆW'DF–Æöt†VFW#à¢ÄÆW'DF–ÆöuF—FÆSå7W&–ÖW"6WGFR6öÖÖæFRóÂôÆW'DF–ÆöuF—FÆSà¢ÄÆW'DF–ÆötFW67&—F–öãà¢Æ6öÖÖæFRÇ7G&öæsç·6VÆV7FVD÷&FW#òæ÷&FW%öçVÖ&W'ÓÂ÷7G&öæsâ6W&L:–f–æ—F—fVÖVçB7W&–Ü:–Rà¢6WGFR7F–öâW7B—',:—fW'6–&ÆRà¢ÂôÆW'DF–ÆötFW67&—F–öãà¢ÂôÆW'DF–Æöt†VFW#à¢ÄÆW'DF–Æötfö÷FW#à¢ÄÆW'DF–Æöt6æ6VÃäæçVÆW#ÂôÆW'DF–Æöt6æ6VÃà¢ÄÆW'DF–Æöt7F–öà¢6Æ74æÖSÒ&&rÖFW7G'V7F—fRFW‡BÖFW7G'V7F—fRÖf÷&Vw&÷VæB†÷fW#¦&rÖFW7G'V7F—fRó“ ¢öä6Æ–6³×²‚’Óâ°¢–b‡6VÆV7FVD÷&FW"’°¢–b†&Æö6´×WFF–öâ‡B‚&FVÖòæ7F–öç2æFVÆWFT÷&FW""’’’&WGW&ã°¢FVÆWFT×WFF–öâæ×WFFR‡6VÆV7FVD÷&FW"æ–B“°¢Ð¢×Ð¢à¢7W&–ÖW ¢ÂôÆW'DF–Æöt7F–öãà¢ÂôÆW'DF–Æötfö÷FW#à¢ÂôÆW'DF–Æöt6öçFVçCà¢ÂôÆW'DF–Æösà ¢²ò¢&V6V—fR÷&FW"F–Æör¢÷Ð¢ÄF–Æör÷Vã×¶—5&V6V—fT÷VçÒöä÷Vä6†ævS×·6WD—5&V6V—fT÷VçÓà¢ÄF–Æöt6öçFVçB6Æ74æÖSÒ'6Ó¦Ö‚×rÖÆr#à¢ÄF–Æöt†VFW#à¢ÄF–ÆöuF—FÆSå,:–6WF–öææW"Æ6öÖÖæFSÂôF–ÆöuF—FÆSà¢ÄF–ÆötFW67&—F–öãà¢–æF—VW¢ÆW2VçF—L:—2&\:wVW2÷W"6†VR'F–6ÆRâÆR7Fö6²6W&Ö—2:¦÷W"WFöÖF—VVÖVçBà¢ÂôF–ÆötFW67&—F–öãà¢ÂôF–Æöt†VFW#à¢·6VÆV7FVD÷&FW"bb€¢Å&V6V—fT÷&FW$f÷&Ð¢÷&FW$–C×·6VÆV7FVD÷&FW"æ–GÐ¢÷&FW$çVÖ&W#×·6VÆV7FVD÷&FW"æ÷&FW%öçVÖ&W'Ð¢öå7V66W73×²‚’Óâ°¢6WD—5&V6V—fT÷Vâ†fÇ6R“°¢6WE6VÆV7FVD÷&FW"†çVÆÂ“°¢VW'”6Æ–VçBæ–çfÆ–FFUVW&–W2‡²VW'”¶W“¢²'W&6†6RÖ÷&FW'2%ÒÒ“°¢Fö7B‡²F—FÆS¢$6öÖÖæFR,:–6WF–öæì:–R"ÂFW67&—F–öã¢$ÆR7Fö6²:—L:’Ö—2:¦÷W"â"Ò“°¢×Ð¢öäW'&÷#×²†×6s¢7G&–ær’Óâ°¢Fö7B‡²f&–çC¢&FW7G'V7F—fR"ÂF—FÆS¢$W'&WW""ÂFW67&—F–öã¢×6rÒ“°¢×Ð¢óà¢—Ð¢ÂôF–Æöt6öçFVçCà¢ÂôF–Æösà¢ÂöF—cà¢ÂôfVGW&TvFSà¢ÂôF6†&ö&DÆ–÷WCà¢“°§Ó° ¦W‡÷'BFVfVÇBW&6†6T÷&FW'3° 