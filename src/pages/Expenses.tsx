 import { useState } from "react";
import { useTranslation } from "react-i18next";
 import { useMutation, useQueryClient } from "@tanstack/react-query";
 import { supabase } from "@/integrations/supabase/client";
 import { useAuth } from "@/contexts/AuthContext";
 import { useDemo } from "@/contexts/DemoContext";
 import { DashboardLayout } from "@/components/dashboard/DashboardLayout";
 import { ExpensesPageSkeleton } from "@/components/skeletons/PageSkeletons";
 import { Button } from "@/components/ui/button";
 import { Input } from "@/components/ui/input";
 import { Label } from "@/components/ui/label";
 import { Textarea } from "@/components/ui/textarea";
 import {
   Card,
   CardContent,
   CardDescription,
   CardHeader,
   CardTitle,
 } from "@/components/ui/card";
 import {
   Dialog,
   DialogContent,
   DialogHeader,
   DialogTitle,
   DialogTrigger,
 } from "@/components/ui/dialog";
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
 import { Badge } from "@/components/ui/badge";
 import { useToast } from "@/hooks/use-toast";
import { Plus, Trash2, Pencil, Wallet, Receipt, Calendar, Loader2, Home, Zap, Droplets, Globe, Phone, ShoppingCart as CartIcon, Car, Users, Wrench, ClipboardList, Package } from "lucide-react";
import { format } from "date-fns";
import { formatDate } from "@/lib/utils";
import { Database } from "@/integrations/supabase/types";
import { FINANCIAL_ROLES } from "@/types";
import { useOrgSelector } from "@/hooks/useOrgSelector";
import { useExpenseStats } from "@/hooks/useExpenseStats";
import { useCurrency } from "@/hooks/useCurrency";
import { useDisplayCurrency } from "@/hooks/useDisplayCurrency";
import { OrgSelector } from "@/components/ui/org-selector";
import { CurrencyDisplaySelector } from "@/components/ui/currency-display-selector";
import { usePaginatedQuery } from "@/hooks/usePaginatedQuery";
import { DataErrorNotice } from "@/components/shared/DataErrorNotice";
import { reportError } from "@/lib/sentry";
 
 type Expense = Database["public"]["Tables"]["expenses"]["Row"];
 type PaymentMethod = Database["public"]["Enums"]["payment_method"];
 
 const EXPENSE_CATEGORIES = [
   { value: "loyer", label: "Loyer", icon: Home, color: "bg-info-soft text-info" },
   { value: "electricite", label: "Électricité", icon: Zap, color: "bg-warning-soft text-warning" },
   { value: "eau", label: "Eau", icon: Droplets, color: "bg-info-soft text-info" },
   { value: "internet", label: "Internet", icon: Globe, color: "bg-highlight-soft text-highlight" },
   { value: "telephone", label: "Téléphone", icon: Phone, color: "bg-info-soft text-info" },
   { value: "achats", label: "Achats/Stock", icon: CartIcon, color: "bg-success-soft text-success" },
   { value: "transport", label: "Transport", icon: Car, color: "bg-warning-soft text-warning" },
   { value: "salaires", label: "Salaires", icon: Users, color: "bg-highlight-soft text-highlight" },
   { value: "maintenance", label: "Maintenance", icon: Wrench, color: "bg-muted text-foreground" },
   { value: "taxes", label: "Taxes/Impôts", icon: ClipboardList, color: "bg-destructive-soft text-destructive" },
   { value: "autre", label: "Autre", icon: Package, color: "bg-muted text-foreground" },
 ];
 
 const PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
   { value: "cash", label: "Espèces" },
   { value: "wave", label: "Wave" },
   { value: "orange_money", label: "Orange Money" },
   { value: "mtn_money", label: "MTN Money" },
   { value: "moov_money", label: "Moov Money" },
   { value: "mpesa", label: "M-Pesa" },
   { value: "card", label: "Carte bancaire" },
   { value: "credit", label: "Crédit" },
 ];
 
const Expenses = () => {
  const { user, userRole } = useAuth();
  const { toast } = useToast();
  const { blockMutation } = useDemo();
  const { t } = useTranslation("common");
  useCurrency();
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
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Expense | null>(null);
  const [filterCategory, setFilterCategory] = useState<string>("all");
 
   // Form state
   const [amount, setAmount] = useState("");
   const [category, setCategory] = useState("");
   const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
   const [description, setDescription] = useState("");
   const [expenseDate, setExpenseDate] = useState(format(new Date(), "yyyy-MM-dd"));
 
  // Pagination côté serveur avec filtre catégorie
  const PAGE_SIZE = 20;
  const [currentPage, setCurrentPage] = useState(1);

  const { data: expenses, totalCount, totalPages, isLoading, error: expensesError, refetch: refetchExpenses } = usePaginatedQuery<Expense>({
    table: "expenses",
    select: "*",
    filters: filterCategory !== "all" ? [{ column: "category", operator: "eq" as const, value: filterCategory }] : [],
    orderBy: { column: "expense_date", ascending: false },
    page: currentPage,
    pageSize: PAGE_SIZE,
    queryKey: ["expenses", user?.id ?? "", filterCategory],
    enabled: !!user,
  });

  // Stats via RPC hook
  const { data: expenseStats } = useExpenseStats();
 
   const canModify = userRole !== null && FINANCIAL_ROLES.includes(userRole);

   const createExpenseMutation = useMutation({
     mutationFn: async () => {
       const numAmount = parseFloat(amount);
       if (isNaN(numAmount) || numAmount <= 0) {
         throw new Error("Montant invalide");
       }
       const insertData: Record<string, unknown> = {
         user_id: user?.id ?? "",
         amount: numAmount,
         category,
         payment_method: paymentMethod,
         description: description || null,
         expense_date: expenseDate,
       };
       if (effectiveOrgId) {
         insertData.organization_id = effectiveOrgId;
       }
       const { error } = await supabase.from("expenses").insert(insertData as never);

       if (error) throw error;
     },
     onSuccess: () => {
       queryClient.invalidateQueries({ queryKey: ["expenses"] });
       setIsDialogOpen(false);
       resetForm();
       toast({
         title: "Dépense enregistrée",
         description: "La dépense a été ajoutée avec succès",
       });
     },
     onError: (error: unknown) => {
       const msg = error instanceof Error ? error.message : "Impossible d'enregistrer la depense";
       toast({
         variant: "destructive",
         title: "Erreur",
         description: msg,
       });
       reportError(error instanceof Error ? error : new Error(msg));
     },
   });
 
   const updateExpenseMutation = useMutation({
     mutationFn: async () => {
       if (!editingExpense) return;
       const numAmount = parseFloat(amount);
       if (isNaN(numAmount) || numAmount <= 0) {
         throw new Error("Montant invalide");
       }
       const updateData: Record<string, unknown> = {
         amount: numAmount,
         category,
         payment_method: paymentMethod,
         description: description || null,
         expense_date: expenseDate,
       };
       const { error } = await supabase
         .from("expenses")
         .update(updateData)
         .eq("id", editingExpense.id);
       if (error) throw error;
     },
     onSuccess: () => {
       queryClient.invalidateQueries({ queryKey: ["expenses"] });
       setIsDialogOpen(false);
       setEditingExpense(null);
       resetForm();
       toast({
         title: "Dépense modifiée",
         description: "La dépense a été mise à jour avec succès",
       });
     },
     onError: (error: unknown) => {
       const msg = error instanceof Error ? error.message : "Impossible de modifier la depense";
       toast({
         variant: "destructive",
         title: "Erreur",
         description: msg,
       });
       reportError(error instanceof Error ? error : new Error(msg));
     },
   });

   const deleteExpenseMutation = useMutation({
     mutationFn: async (id: string) => {
       const { error } = await supabase.from("expenses").delete().eq("id", id);
       if (error) throw error;
     },
     onSuccess: () => {
       queryClient.invalidateQueries({ queryKey: ["expenses"] });
       toast({
         title: "Dépense supprimée",
         description: "La dépense a été supprimée",
       });
     },
     onError: (error: unknown) => {
       const msg = error instanceof Error ? error.message : "Impossible de supprimer la depense";
       toast({
         variant: "destructive",
         title: "Erreur",
         description: msg,
       });
       reportError(error instanceof Error ? error : new Error(msg));
     },
   });
 
   const resetForm = () => {
     setAmount("");
     setCategory("");
     setPaymentMethod("cash");
     setDescription("");
     setExpenseDate(format(new Date(), "yyyy-MM-dd"));
   };
 
   const openEditDialog = (expense: Expense) => {
     setEditingExpense(expense);
     setAmount(String(expense.amount));
     setCategory(expense.category);
     setPaymentMethod(expense.payment_method || "cash");
     setDescription(expense.description || "");
     setExpenseDate(expense.expense_date);
     setIsDialogOpen(true);
   };

   const openCreateDialog = () => {
     setEditingExpense(null);
     resetForm();
     setIsDialogOpen(true);
   };

   const handleDialogClose = (open: boolean) => {
     setIsDialogOpen(open);
     if (!open) {
       setEditingExpense(null);
       resetForm();
     }
   };

   const handleSubmit = (e: React.FormEvent) => {
     e.preventDefault();
     if (!amount || !category) return;
     if (editingExpense) {
       if (blockMutation(t("demo.actions.editExpense"))) return;
       updateExpenseMutation.mutate();
     } else {
       if (blockMutation(t("demo.actions.addExpense"))) return;
       createExpenseMutation.mutate();
     }
   };

  // formatPrice is now from useCurrency
 
   const getCategoryInfo = (categoryValue: string) => {
     return EXPENSE_CATEGORIES.find((c) => c.value === categoryValue) || {
       value: categoryValue,
       label: categoryValue,
       color: "bg-muted text-foreground",
     };
   };
 
  // Stats mensuelles via RPC (agrégation côté serveur — pas de reduce client sur données paginées)
  const thisMonthExpenses = expenseStats?.monthTotal ?? 0;
  const thisMonthCount = expenseStats?.monthCount ?? 0;

  // Reset page quand le filtre change
  const handleFilterChange = (value: string) => {
    setFilterCategory(value);
    setCurrentPage(1);
  };
 
   const isMutating = createExpenseMutation.isPending || updateExpenseMutation.isPending;

   return (
     <DashboardLayout>
       <div className="space-y-4 sm:space-y-6">
         {/* Header */}
         <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
           <div>
             <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold">Dépenses</h1>
             <p className="text-muted-foreground">
               Gérez les charges de votre boutique
             </p>
           </div>
 
           <div className="flex flex-wrap items-center gap-2">
             <OrgSelector />
            <CurrencyDisplaySelector
               orgCurrencyCode={orgCurrencyCode}
               displayCurrencyCode={displayCurrencyCode}
               onDisplayCurrencyChange={setDisplayCurrency}
               ratesLoading={ratesLoading}
               onRefreshRates={refreshRates}
             />
           <Dialog open={isDialogOpen} onOpenChange={handleDialogClose}>
             {canModify && (
               <DialogTrigger asChild>
                 <Button onClick={openCreateDialog}>
                   <Plus className="mr-2 h-4 w-4" />
                   Nouvelle dépense
                 </Button>
               </DialogTrigger>
             )}
             <DialogContent className="max-w-md max-h-[85dvh] overflow-y-auto" aria-describedby={undefined}>
               <DialogHeader>
                 <DialogTitle>
                   {editingExpense ? "Modifier la dépense" : "Ajouter une dépense"}
                 </DialogTitle>
               </DialogHeader>
 
               <form onSubmit={handleSubmit} className="space-y-4">
                 <div className="space-y-2">
                   <Label>Montant *</Label>
                   <Input
                     type="number"
                     placeholder="0"
                     max="100000000"
                     value={amount}
                     onChange={(e) => setAmount(e.target.value)}
                     required
                   />
                 </div>
 
                 <div className="space-y-2">
                   <Label>Catégorie *</Label>
                   <Select value={category} onValueChange={setCategory} required>
                     <SelectTrigger>
                       <SelectValue placeholder="Sélectionner une catégorie" />
                     </SelectTrigger>
                     <SelectContent>
                       {EXPENSE_CATEGORIES.map((cat) => (
                         <SelectItem key={cat.value} value={cat.value}>
                           {cat.label}
                         </SelectItem>
                       ))}
                     </SelectContent>
                   </Select>
                 </div>
 
                 <div className="space-y-2">
                   <Label>Mode de paiement</Label>
                   <Select
                     value={paymentMethod}
                     onValueChange={(v) => setPaymentMethod(v as PaymentMethod)}
                   >
                     <SelectTrigger>
                       <SelectValue />
                     </SelectTrigger>
                     <SelectContent>
                       {PAYMENT_METHODS.map((method) => (
                         <SelectItem key={method.value} value={method.value}>
                           {method.label}
                         </SelectItem>
                       ))}
                     </SelectContent>
                   </Select>
                 </div>
 
                 <div className="space-y-2">
                   <Label>Date</Label>
                   <Input
                     type="date"
                     value={expenseDate}
                     onChange={(e) => setExpenseDate(e.target.value)}
                   />
                 </div>
 
                 <div className="space-y-2">
                   <Label>Description (optionnel)</Label>
                   <Textarea
                     placeholder="Détails de la dépense..."
                     value={description}
                     onChange={(e) => setDescription(e.target.value)}
                     rows={2}
                   />
                 </div>
 
                 <Button
                   type="submit"
                   className="w-full"
                   disabled={!amount || !category || isMutating}
                 >
                   {isMutating ? (
                     <>
                       <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                       {editingExpense ? "Modification..." : "Enregistrement..."}
                     </>
                   ) : (
                     editingExpense ? "Modifier" : "Enregistrer"
                   )}
                 </Button>
               </form>
             </DialogContent>
           </Dialog>
           </div>
         </div>
 
         {/* Stats Cards */}
         <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-3 sm:gap-4">
           <Card>
             <CardHeader className="flex flex-row items-center justify-between pb-2">
               <CardTitle className="text-sm font-medium">
                 Dépenses du mois
               </CardTitle>
               <Calendar className="h-4 w-4 text-muted-foreground" />
             </CardHeader>
             <CardContent>
               <div className="text-lg sm:text-2xl font-bold tabular-nums [overflow-wrap:anywhere] text-destructive">
                 {formatDisplayPrice(thisMonthExpenses, { showOriginal: isConverted })}
               </div>
             </CardContent>
           </Card>
 
           <Card>
             <CardHeader className="flex flex-row items-center justify-between pb-2">
               <CardTitle className="text-sm font-medium">
                 Nombre ce mois
               </CardTitle>
               <Receipt className="h-4 w-4 text-muted-foreground" />
             </CardHeader>
             <CardContent>
               <div className="text-lg sm:text-2xl font-bold tabular-nums [overflow-wrap:anywhere]">
                 {thisMonthCount}
               </div>
               <p className="text-xs text-muted-foreground">
                 entrée(s) ce mois
               </p>
             </CardContent>
           </Card>
         </div>
 
         {/* Filter & List */}
         <Card>
           <CardHeader>
             <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
               <div>
                 <CardTitle>Historique des dépenses</CardTitle>
                 <CardDescription>
                   Toutes les charges enregistrées
                 </CardDescription>
               </div>
               <Select value={filterCategory} onValueChange={handleFilterChange}>
                 <SelectTrigger className="w-full sm:w-48">
                   <SelectValue placeholder="Filtrer par catégorie" />
                 </SelectTrigger>
                 <SelectContent>
                   <SelectItem value="all">Toutes les catégories</SelectItem>
                   {EXPENSE_CATEGORIES.map((cat) => (
                     <SelectItem key={cat.value} value={cat.value}>
                       {cat.label}
                     </SelectItem>
                   ))}
                 </SelectContent>
               </Select>
             </div>
           </CardHeader>
           <CardContent>
             {Boolean(expensesError) && <DataErrorNotice onRetry={() => { void refetchExpenses(); }} />}
             {isLoading ? (
               <ExpensesPageSkeleton />
             ) : expensesError ? null : expenses && expenses.length > 0 ? (
               <div className="overflow-x-auto">
                 <Table>
                   <TableHeader>
                     <TableRow>
                       <TableHead>Date</TableHead>
                       <TableHead>Catégorie</TableHead>
                       <TableHead className="hidden sm:table-cell">Description</TableHead>
                       <TableHead className="text-right">Montant</TableHead>
                       <TableHead></TableHead>
                     </TableRow>
                   </TableHeader>
                   <TableBody>
                     {expenses.map((expense) => {
                       const catInfo = getCategoryInfo(expense.category);
                       return (
                         <TableRow key={expense.id}>
                           <TableCell className="whitespace-nowrap">
                             {formatDate(expense.expense_date)}
                           </TableCell>
                           <TableCell>
                             <Badge variant="secondary" className={catInfo.color}>
                               {catInfo.label}
                             </Badge>
                           </TableCell>
                           <TableCell className="hidden sm:table-cell max-w-xs [overflow-wrap:anywhere]">
                             {expense.description || "-"}
                           </TableCell>
                           <TableCell className="text-right font-medium text-destructive tabular-nums">
                             -{formatDisplayPrice(expense.amount, { showOriginal: isConverted })}
                           </TableCell>
                           <TableCell>
                             {canModify && (
                               <div className="flex gap-1">
                                 <Button
                                   variant="ghost"
                                   size="icon"
                                   onClick={() => openEditDialog(expense)}
                                   disabled={isMutating}
                                   aria-label="Modifier la dépense"
                                 >
                                   <Pencil className="h-4 w-4 text-muted-foreground" />
                                 </Button>
                                 <Button
                                   variant="ghost"
                                   size="icon"
                                   onClick={() => setDeleteTarget(expense)}
                                   disabled={deleteExpenseMutation.isPending}
                                   aria-label="Supprimer la dépense"
                                 >
                                   <Trash2 className="h-4 w-4 text-destructive" />
                                 </Button>
                               </div>
                             )}
                           </TableCell>
                         </TableRow>
                       );
                     })}
                   </TableBody>
                 </Table>
               </div>
             ) : null}

             {/* Pagination */}
             {totalPages > 1 && (
               <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t">
                 <p className="text-sm text-muted-foreground">
                   {((currentPage - 1) * PAGE_SIZE) + 1}–{Math.min(currentPage * PAGE_SIZE, totalCount)} sur {totalCount}
                 </p>
                 <div className="flex gap-2">
                   <Button
                     variant="outline"
                     size="sm"
                     onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                     disabled={currentPage <= 1}
                     aria-label="Page précédente"
                   >
                     Précédent
                   </Button>
                   <div className="flex items-center gap-1">
                     {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                       let page: number;
                       if (totalPages <= 5) {
                         page = i + 1;
                       } else if (currentPage <= 3) {
                         page = i + 1;
                       } else if (currentPage >= totalPages - 2) {
                         page = totalPages - 4 + i;
                       } else {
                         page = currentPage - 2 + i;
                       }
                       return (
                         <Button
                           key={page}
                           variant={page === currentPage ? "default" : "outline"}
                           size="sm"
                           className="w-8 h-8 p-0"
                           onClick={() => setCurrentPage(page)}
                         >
                           {page}
                         </Button>
                       );
                     })}
                   </div>
                   <Button
                     variant="outline"
                     size="sm"
                     onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                     disabled={currentPage >= totalPages}
                     aria-label="Page suivante"
                   >
                     Suivant
                   </Button>
                 </div>
               </div>
             )}

             {!(expenses && expenses.length > 0) && !isLoading && (
               <div className="text-center py-12">
                 <Wallet className="h-12 w-12 mx-auto mb-4 text-muted-foreground opacity-50" />
                 <p className="text-muted-foreground">Aucune dépense enregistrée</p>
                 <Button
                   variant="outline"
                   className="mt-4"
                   onClick={openCreateDialog}
                 >
                   <Plus className="mr-2 h-4 w-4" />
                   Ajouter une dépense
                 </Button>
               </div>
             )}
           </CardContent>
         </Card>
 
        {/* Delete Confirmation Dialog */}
        <AlertDialog open={!!deleteTarget} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Supprimer cette dépense?</AlertDialogTitle>
              <AlertDialogDescription>
                Cette action est irréversible.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel onClick={() => setDeleteTarget(null)}>Annuler</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={() => {
                  if (deleteTarget) {
                    if (blockMutation(t("demo.actions.deleteExpense"))) return;
                    deleteExpenseMutation.mutate(deleteTarget.id);
                    setDeleteTarget(null);
                  }
                }}
              >
                Supprimer
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
       </div>
     </DashboardLayout>
   );
 };
 
 export default Expenses;
