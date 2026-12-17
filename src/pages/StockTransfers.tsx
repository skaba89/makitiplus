import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, ArrowRight, Loader2, PackageCheck, Plus, Search, Send, Trash2, Truck, X } from "lucide-react";
import { DashboardLayout } from "@/components/dashboard/DashboardLayout";
import { ConfirmDialog, EmptyState, PageHeader, SectionCard, StatusBadge } from "@/components/shared";
import { DataErrorNotice } from "@/components/shared/DataErrorNotice";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useStore } from "@/contexts/StoreContext";
import { useOnlineStatus } from "@/contexts/OfflineContext";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import {
  allowedTransferActions,
  buildReceiptPayload,
  cancelReturnsStockToSource,
  draftErrorMessage,
  receiptErrorMessage,
  TRANSFER_STATUS_LABEL,
  TRANSFER_STATUS_TONE,
  transferProgress,
  transferRpcErrorMessage,
  validateTransferDraft,
  type DraftLine,
} from "@/lib/stockTransfer";
import {
  cancelStockTransfer,
  createStockTransfer,
  listStockTransfers,
  markStockTransferInTransit,
  receiveStockTransfer,
  sendStockTransfer,
  type StockTransfer,
} from "@/lib/stockTransferApi";

const QUERY_KEY = ["stock-transfers"] as const;

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" });
}

interface ProductHit { id: string; name: string; stock_quantity: number | null; barcode: string | null }

/** Recherche produit dans la boutique de départ (nom ou code-barres). */
function useSourceProducts(storeId: string, term: string) {
  return useQuery({
    queryKey: ["stock-transfer-products", storeId, term],
    enabled: Boolean(storeId) && term.trim().length >= 2,
    queryFn: async (): Promise<ProductHit[]> => {
      // PostgREST wildcard is "*" inside or(): a raw "%" yields a malformed URL.
      const t = term.trim().replace(/[%*,()]/g, " ").trim();
      const { data, error } = await supabase
        .from("products")
        .select("id, name, stock_quantity, barcode")
        .eq("store_id", storeId)
        .eq("is_active", true)
        .or(`name.ilike.*${t}*,barcode.eq.${t}`)
        .order("name")
        .limit(12);
      if (error) throw error;
      return (data ?? []) as ProductHit[];
    },
  });
}

function CreateTransferDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { stores, currentStore } = useStore();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [fromStoreId, setFromStoreId] = useState(currentStore?.id ?? "");
  const [toStoreId, setToStoreId] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [notes, setNotes] = useState("");
  const [term, setTerm] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const search = useSourceProducts(fromStoreId, term);

  const draft = { fromStoreId, toStoreId, lines, notes };
  const errors = validateTransferDraft(draft);

  const reset = () => {
    setLines([]); setNotes(""); setTerm(""); setToStoreId(""); setSubmitted(false);
  };

  const create = useMutation({
    mutationFn: () => createStockTransfer(draft),
    onSuccess: () => {
      toast({ title: "Transfert créé", description: "Brouillon enregistré. Expédiez-le pour retirer le stock de la boutique de départ." });
      queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      reset();
      onOpenChange(false);
    },
    onError: (e: Error & { code?: string }) => toast({ title: "Création impossible", description: transferRpcErrorMessage(e), variant: "destructive" }),
  });

  const addProduct = (p: ProductHit) => {
    if (lines.some((l) => l.productId === p.id)) return;
    setLines((ls) => [...ls, { productId: p.id, productName: p.name, quantity: "1", available: p.stock_quantity }]);
    setTerm("");
  };

  const onFromChange = (id: string) => {
    setFromStoreId(id);
    setLines([]); // les produits appartiennent à la boutique de départ
    if (id === toStoreId) setToStoreId("");
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) reset(); onOpenChange(o); }}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl" data-testid="transfer-create-dialog">
        <DialogHeader>
          <DialogTitle>Nouveau transfert</DialogTitle>
          <DialogDescription>Le stock quitte la boutique de départ à l'expédition, et n'entre dans la boutique d'arrivée qu'à la réception.</DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-[1fr_auto_1fr] sm:items-end">
          <div className="grid gap-1.5">
            <Label htmlFor="transfer-from">Boutique de départ</Label>
            <Select value={fromStoreId} onValueChange={onFromChange}>
              <SelectTrigger id="transfer-from"><SelectValue placeholder="Choisir" /></SelectTrigger>
              <SelectContent>{stores.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <ArrowRight aria-hidden="true" className="mx-auto hidden h-5 w-5 text-muted-foreground sm:mb-2.5 sm:block" />
          <div className="grid gap-1.5">
            <Label htmlFor="transfer-to">Boutique d'arrivée</Label>
            <Select value={toStoreId} onValueChange={setToStoreId}>
              <SelectTrigger id="transfer-to"><SelectValue placeholder="Choisir" /></SelectTrigger>
              <SelectContent>
                {stores.filter((s) => s.id !== fromStoreId).map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="transfer-search">Ajouter un produit</Label>
          <div className="relative">
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input id="transfer-search" className="pl-9" value={term} onChange={(e) => setTerm(e.target.value)}
              placeholder={fromStoreId ? "Nom ou code-barres (2 caractères min.)" : "Choisissez d'abord la boutique de départ"}
              disabled={!fromStoreId} autoComplete="off" />
          </div>
          {term.trim().length >= 2 && (
            <ul className="max-h-48 overflow-y-auto rounded-md border border-border" aria-label="Résultats">
              {search.isLoading && <li className="px-3 py-2 text-sm text-muted-foreground">Recherche…</li>}
              {search.isError && <li role="alert" className="px-3 py-2 text-sm text-destructive">Recherche impossible. Vérifiez la connexion et réessayez.</li>}
              {search.data?.length === 0 && <li className="px-3 py-2 text-sm text-muted-foreground">Aucun produit actif dans cette boutique.</li>}
              {search.data?.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => addProduct(p)}
                    className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none">
                    <span className="min-w-0 truncate font-medium">{p.name}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">{p.stock_quantity ?? 0} en stock</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {lines.length > 0 && (
          <ul className="divide-y divide-border rounded-md border border-border" aria-label="Produits du transfert">
            {lines.map((line, i) => (
              <li key={line.productId} className="flex flex-wrap items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-medium">{line.productName}</p>
                  <p className="text-xs text-muted-foreground tabular-nums">{line.available ?? 0} en stock au départ</p>
                </div>
                <Label htmlFor={`transfer-qty-${line.productId}`} className="sr-only">Quantité de {line.productName}</Label>
                <Input id={`transfer-qty-${line.productId}`} inputMode="numeric" className="h-10 w-24 text-right tabular-nums"
                  value={line.quantity}
                  onChange={(e) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, quantity: e.target.value } : l)))} />
                <Button type="button" variant="ghost" size="icon" aria-label={`Retirer ${line.productName}`}
                  onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}

        <div className="grid gap-1.5">
          <Label htmlFor="transfer-notes">Note (facultatif)</Label>
          <Textarea id="transfer-notes" rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>

        {submitted && errors.length > 0 && (
          <ul role="alert" className="space-y-1 rounded-md bg-destructive-soft px-3 py-2 text-sm text-destructive">
            {errors.map((e, i) => <li key={i}>{draftErrorMessage(e)}</li>)}
          </ul>
        )}

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button type="button" disabled={create.isPending} data-testid="transfer-create-submit"
            onClick={() => { setSubmitted(true); if (errors.length === 0) create.mutate(); }}>
            {create.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Créer le brouillon
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReceiveDialog({ transfer, onClose }: { transfer: StockTransfer | null; onClose: () => void }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState(false);
  const lines = transfer?.lines ?? [];
  const { items, errors } = buildReceiptPayload(lines, inputs);

  const receive = useMutation({
    mutationFn: () => receiveStockTransfer(transfer!.id, items),
    onSuccess: () => {
      toast({ title: "Réception enregistrée", description: "Le stock de la boutique d'arrivée a été mis à jour." });
      queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ["products"] });
      setInputs({}); setSubmitted(false); onClose();
    },
    onError: (e: Error & { code?: string }) => toast({ title: "Réception impossible", description: transferRpcErrorMessage(e), variant: "destructive" }),
  });

  const fillAll = () => setInputs(Object.fromEntries(lines.map((l) => [l.productId, String(l.quantity)])));

  return (
    <Dialog open={transfer !== null} onOpenChange={(o) => { if (!o) { setInputs({}); setSubmitted(false); onClose(); } }}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl" data-testid="transfer-receive-dialog">
        <DialogHeader>
          <DialogTitle>Réceptionner {transfer?.number}</DialogTitle>
          <DialogDescription>Saisissez le <strong>total reçu à ce jour</strong> pour chaque produit. Une réception partielle peut être complétée plus tard.</DialogDescription>
        </DialogHeader>
        <Button type="button" variant="outline" size="sm" className="justify-self-start" onClick={fillAll}>Tout est arrivé</Button>
        <ul className="divide-y divide-border rounded-md border border-border">
          {lines.map((line) => (
            <li key={line.productId} className="flex flex-wrap items-center gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-medium">{line.productName}</p>
                <p className="text-xs tabular-nums text-muted-foreground">Expédié {line.quantity} · déjà reçu {line.quantityReceived}</p>
              </div>
              <Label htmlFor={`receive-${line.productId}`} className="sr-only">Total reçu pour {line.productName}</Label>
              <Input id={`receive-${line.productId}`} inputMode="numeric" className="h-10 w-24 text-right tabular-nums"
                placeholder={String(line.quantityReceived)} value={inputs[line.productId] ?? ""}
                disabled={line.quantityReceived >= line.quantity}
                onChange={(e) => setInputs((s) => ({ ...s, [line.productId]: e.target.value }))} />
            </li>
          ))}
        </ul>
        {submitted && errors.length > 0 && (
          <ul role="alert" className="space-y-1 rounded-md bg-destructive-soft px-3 py-2 text-sm text-destructive">
            {errors.map((e, i) => <li key={i}>{receiptErrorMessage(e)}</li>)}
          </ul>
        )}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onClose}>Annuler</Button>
          <Button type="button" disabled={receive.isPending} data-testid="transfer-receive-submit"
            onClick={() => { setSubmitted(true); if (errors.length === 0) receive.mutate(); }}>
            {receive.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Valider la réception
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type PendingAction = { kind: "send" | "mark_in_transit" | "cancel"; transfer: StockTransfer };

export default function StockTransfers() {
  const { stores } = useStore();
  const { isOnline } = useOnlineStatus();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [receiving, setReceiving] = useState<StockTransfer | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [cancelReason, setCancelReason] = useState("");

  const transfers = useQuery({ queryKey: QUERY_KEY, queryFn: () => listStockTransfers(50) });
  const storeName = useMemo(() => new Map(stores.map((s) => [s.id, s.name])), [stores]);
  const name = (id: string) => storeName.get(id) ?? "Boutique inconnue";

  const act = useMutation({
    mutationFn: async (a: PendingAction) => {
      if (a.kind === "send") return sendStockTransfer(a.transfer.id);
      if (a.kind === "mark_in_transit") return markStockTransferInTransit(a.transfer.id);
      return cancelStockTransfer(a.transfer.id, cancelReason.trim() || null);
    },
    onSuccess: (_d, a) => {
      const msg = { send: "Transfert expédié : stock retiré de la boutique de départ.", mark_in_transit: "Transfert marqué en transit.", cancel: "Transfert annulé." }[a.kind];
      toast({ title: msg });
      queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ["products"] });
      setPending(null); setCancelReason("");
    },
    onError: (e: Error & { code?: string }) => toast({ title: "Action impossible", description: transferRpcErrorMessage(e), variant: "destructive" }),
  });

  const canCreate = stores.length >= 2 && isOnline;

  return (
    <DashboardLayout>
      <PageHeader
        title="Transferts entre boutiques"
        description="Déplacez du stock d'une boutique à l'autre, avec expédition, transit et réception tracés."
        actions={
          <Button onClick={() => setCreating(true)} disabled={!canCreate} data-testid="transfer-new">
            <Plus className="mr-2 h-4 w-4" />Nouveau transfert
          </Button>
        }
      />

      {!isOnline && (
        <p role="status" className="mb-4 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">
          Hors connexion : les transferts nécessitent le réseau (le stock de deux boutiques change en une seule opération).
        </p>
      )}

      {transfers.isError ? (
        <DataErrorNotice onRetry={() => transfers.refetch()} />
      ) : transfers.isLoading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><Loader2 className="h-4 w-4 animate-spin" />Chargement…</div>
      ) : stores.length < 2 && (transfers.data?.length ?? 0) === 0 ? (
        <EmptyState icon={ArrowLeftRight} title="Une seule boutique"
          description="Les transferts deviennent disponibles dès que votre organisation compte au moins deux boutiques." />
      ) : (transfers.data?.length ?? 0) === 0 ? (
        <EmptyState icon={ArrowLeftRight} title="Aucun transfert"
          description="Créez un premier transfert pour réapprovisionner une boutique depuis une autre."
          action={<Button onClick={() => setCreating(true)} disabled={!canCreate}><Plus className="mr-2 h-4 w-4" />Nouveau transfert</Button>} />
      ) : (
        <div className="grid gap-3" data-testid="transfer-list">
          {transfers.data!.map((t) => {
            const progress = transferProgress(t.lines);
            const actions = allowedTransferActions(t.status);
            return (
              <SectionCard key={t.id} data-testid="transfer-card"
                title={<span className="flex flex-wrap items-center gap-2"><span className="tabular-nums">{t.number}</span>
                  <StatusBadge tone={TRANSFER_STATUS_TONE[t.status]}>{TRANSFER_STATUS_LABEL[t.status]}</StatusBadge></span>}
                description={<span className="flex flex-wrap items-center gap-1.5"><span className="break-words">{name(t.fromStoreId)}</span>
                  <ArrowRight aria-label="vers" className="h-3.5 w-3.5" /><span className="break-words">{name(t.toStoreId)}</span>
                  <span aria-hidden="true">·</span><span>{formatDate(t.createdAt)}</span></span>}>
                <ul className="grid gap-1 text-sm">
                  {t.lines.map((l) => (
                    <li key={l.productId} className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 break-words">{l.productName}</span>
                      <span className="shrink-0 tabular-nums text-muted-foreground">
                        {t.status === "draft" || t.status === "cancelled" ? l.quantity : `${l.quantityReceived} / ${l.quantity}`}
                      </span>
                    </li>
                  ))}
                </ul>
                {t.notes && <p className="mt-2 break-words text-sm text-muted-foreground">{t.notes}</p>}
                {(t.status === "partial_receipt" || t.status === "in_transit" || t.status === "shipped") && (
                  <p className="mt-2 text-xs tabular-nums text-muted-foreground">{progress.received} reçus sur {progress.shipped} · {progress.remaining} en attente</p>
                )}
                {actions.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {actions.includes("send") && (
                      <Button size="sm" disabled={!isOnline} onClick={() => setPending({ kind: "send", transfer: t })}><Send className="mr-1.5 h-4 w-4" />Expédier</Button>
                    )}
                    {actions.includes("mark_in_transit") && (
                      <Button size="sm" variant="outline" disabled={!isOnline} onClick={() => setPending({ kind: "mark_in_transit", transfer: t })}><Truck className="mr-1.5 h-4 w-4" />En transit</Button>
                    )}
                    {actions.includes("receive") && (
                      <Button size="sm" disabled={!isOnline} onClick={() => setReceiving(t)}><PackageCheck className="mr-1.5 h-4 w-4" />Réceptionner</Button>
                    )}
                    {actions.includes("cancel") && (
                      <Button size="sm" variant="ghost" className="text-destructive" disabled={!isOnline} onClick={() => setPending({ kind: "cancel", transfer: t })}><X className="mr-1.5 h-4 w-4" />Annuler</Button>
                    )}
                  </div>
                )}
              </SectionCard>
            );
          })}
        </div>
      )}

      <CreateTransferDialog open={creating} onOpenChange={setCreating} />
      <ReceiveDialog transfer={receiving} onClose={() => setReceiving(null)} />
      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(o) => { if (!o) { setPending(null); setCancelReason(""); } }}
        title={pending?.kind === "send" ? `Expédier ${pending.transfer.number} ?` : pending?.kind === "mark_in_transit" ? `Marquer ${pending.transfer.number} en transit ?` : `Annuler ${pending?.transfer.number} ?`}
        description={pending?.kind === "send"
          ? `Le stock sera retiré de ${pending ? name(pending.transfer.fromStoreId) : ""} maintenant.`
          : pending?.kind === "cancel"
            ? (pending && cancelReturnsStockToSource(pending.transfer.status)
              ? "Les quantités non reçues retourneront dans la boutique de départ. Les quantités déjà reçues restent à l'arrivée."
              : "Le brouillon sera annulé, aucun stock ne bouge.")
            : "Indique que la marchandise a quitté la boutique de départ."}
        tone={pending?.kind === "cancel" ? "danger" : "default"}
        confirmLabel={pending?.kind === "send" ? "Expédier" : pending?.kind === "cancel" ? "Annuler le transfert" : "Confirmer"}
        cancelLabel="Retour"
        loading={act.isPending}
        onConfirm={() => { if (pending) act.mutate(pending); }}
      >
        {pending?.kind === "cancel" && (
          <div className="grid gap-1.5">
            <Label htmlFor="transfer-cancel-reason">Motif (facultatif)</Label>
            <Input id="transfer-cancel-reason" maxLength={200} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
          </div>
        )}
      </ConfirmDialog>
    </DashboardLayout>
  );
}
