import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ClipboardCheck, ClipboardList, EyeOff, Loader2, Plus, Save, ScanBarcode, Search, Trash2, X } from "lucide-react";
import { DashboardLayout } from "@/components/dashboard/DashboardLayout";
import { ConfirmDialog, EmptyState, PageHeader, SectionCard, StatusBadge } from "@/components/shared";
import { DataErrorNotice } from "@/components/shared/DataErrorNotice";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useStore } from "@/contexts/StoreContext";
import { useOnlineStatus } from "@/contexts/OfflineContext";
import { useCurrency } from "@/hooks/useCurrency";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import {
  applyScan,
  buildRecordPayload,
  effectiveCount,
  filterLines,
  INVENTORY_SCOPE_LABEL,
  INVENTORY_STATUS_LABEL,
  INVENTORY_STATUS_TONE,
  inventoryRpcErrorMessage,
  lineVariance,
  parseCountInput,
  summarizeCount,
  type CountDrafts,
  type InventoryScope,
  type LineFilter,
  type UncountedPolicy,
} from "@/lib/inventoryCount";
import {
  cancelInventoryCount,
  completeInventoryCount,
  listCountLines,
  listInventoryCounts,
  recordInventoryCount,
  startInventoryCount,
  type InventoryCount,
} from "@/lib/inventoryCountApi";

const QUERY_KEY = ["inventory-counts"] as const;
const linesKey = (id: string) => ["inventory-count-lines", id] as const;

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" });
}

function signed(n: number) {
  return n > 0 ? `+${n}` : String(n);
}

interface ProductHit { id: string; name: string; stock_quantity: number | null; barcode: string | null }

function useStoreProducts(storeId: string, term: string) {
  return useQuery({
    queryKey: ["inventory-count-products", storeId, term],
    enabled: Boolean(storeId) && term.trim().length >= 2,
    queryFn: async (): Promise<ProductHit[]> => {
      // PostgREST wildcard is "*" inside or(): a raw "%" yields a malformed URL.
      const t = term.trim().replace(/[%*,()]/g, " ").trim();
      const { data, error } = await supabase
        .from("products")
        .select("id, name, stock_quantity, barcode")
        .eq("store_id", storeId)
        .or(`name.ilike.*${t}*,barcode.eq.${t}`)
        .order("name")
        .limit(12);
      if (error) throw error;
      return (data ?? []) as ProductHit[];
    },
  });
}

function NewCountDialog({ open, onOpenChange, onStarted }: { open: boolean; onOpenChange: (o: boolean) => void; onStarted: (id: string) => void }) {
  const { stores, currentStore } = useStore();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [storeId, setStoreId] = useState(currentStore?.id ?? "");
  const [scope, setScope] = useState<InventoryScope>("full");
  const [picked, setPicked] = useState<{ id: string; name: string }[]>([]);
  const [blind, setBlind] = useState(false);
  const [note, setNote] = useState("");
  const [term, setTerm] = useState("");
  const search = useStoreProducts(storeId, term);

  const reset = () => { setScope("full"); setPicked([]); setBlind(false); setNote(""); setTerm(""); };

  const start = useMutation({
    mutationFn: () => startInventoryCount({ storeId, scope, productIds: picked.map((p) => p.id), blind, note }),
    onSuccess: (id) => {
      toast({ title: "Inventaire ouvert", description: "Comptez les produits puis clôturez pour mettre le stock à jour." });
      queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      reset();
      onOpenChange(false);
      onStarted(id);
    },
    onError: (e: Error & { code?: string }) => toast({ title: "Ouverture impossible", description: inventoryRpcErrorMessage(e), variant: "destructive" }),
  });

  const canStart = Boolean(storeId) && (scope === "full" || picked.length > 0) && !start.isPending;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) reset(); onOpenChange(o); }}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg" data-testid="inventory-new-dialog">
        <DialogHeader>
          <DialogTitle>Nouvel inventaire</DialogTitle>
          <DialogDescription>Le stock n'est modifié qu'à la clôture, après revue des écarts. Les ventes continuent pendant le comptage.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="inventory-store">Boutique</Label>
            <Select value={storeId} onValueChange={(v) => { setStoreId(v); setPicked([]); }}>
              <SelectTrigger id="inventory-store" data-testid="inventory-store"><SelectValue placeholder="Choisir une boutique" /></SelectTrigger>
              <SelectContent>{stores.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">Périmètre</legend>
            <RadioGroup value={scope} onValueChange={(v) => setScope(v as InventoryScope)} className="grid gap-2 sm:grid-cols-2">
              <Label htmlFor="scope-full" className={cn("flex cursor-pointer items-start gap-2 rounded-md border p-3", scope === "full" && "border-primary bg-primary/5")}>
                <RadioGroupItem id="scope-full" value="full" className="mt-0.5" />
                <span><span className="block font-medium">Complet</span><span className="text-xs font-normal text-muted-foreground">Tous les produits actifs de la boutique</span></span>
              </Label>
              <Label htmlFor="scope-partial" className={cn("flex cursor-pointer items-start gap-2 rounded-md border p-3", scope === "partial" && "border-primary bg-primary/5")}>
                <RadioGroupItem id="scope-partial" value="partial" className="mt-0.5" data-testid="inventory-scope-partial" />
                <span><span className="block font-medium">Partiel</span><span className="text-xs font-normal text-muted-foreground">Un rayon ou quelques produits sensibles</span></span>
              </Label>
            </RadioGroup>
          </fieldset>
          {scope === "partial" && (
            <div className="grid gap-2">
              <Label htmlFor="inventory-search">Produits à compter</Label>
              <div className="relative">
                <Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input id="inventory-search" className="pl-9" placeholder="Nom ou code-barres" value={term} onChange={(e) => setTerm(e.target.value)} disabled={!storeId} />
              </div>
              {search.isError && <p role="alert" className="text-sm text-destructive">Recherche indisponible. Réessayez.</p>}
              {term.trim().length >= 2 && search.data && (
                <ul className="max-h-48 divide-y divide-border overflow-y-auto rounded-md border border-border" data-testid="inventory-search-results">
                  {search.data.length === 0 && <li className="px-3 py-2 text-sm text-muted-foreground">Aucun produit trouvé dans cette boutique.</li>}
                  {search.data.map((p) => {
                    const already = picked.some((x) => x.id === p.id);
                    return (
                      <li key={p.id}>
                        <button type="button" disabled={already}
                          className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-muted disabled:opacity-50"
                          onClick={() => setPicked((s) => [...s, { id: p.id, name: p.name }])}>
                          <span className="min-w-0 break-words">{p.name}</span>
                          <span className="shrink-0 text-xs text-muted-foreground">{already ? "Ajouté" : "Ajouter"}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {picked.length > 0 && (
                <ul className="flex flex-wrap gap-1.5" aria-label="Produits sélectionnés">
                  {picked.map((p) => (
                    <li key={p.id} className="flex items-center gap-1 rounded-full bg-muted py-1 pl-3 pr-1 text-sm">
                      <span className="break-words">{p.name}</span>
                      <button type="button" aria-label={`Retirer ${p.name}`} className="rounded-full p-1 hover:bg-background"
                        onClick={() => setPicked((s) => s.filter((x) => x.id !== p.id))}><X className="h-3.5 w-3.5" /></button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <div className="flex items-start justify-between gap-4 rounded-md border border-border p-3">
            <div>
              <Label htmlFor="inventory-blind" className="font-medium">Comptage à l'aveugle</Label>
              <p className="text-xs text-muted-foreground">Masque le stock attendu pendant la saisie pour éviter les comptages « par habitude ». Les écarts restent visibles à la revue.</p>
            </div>
            <Switch id="inventory-blind" checked={blind} onCheckedChange={setBlind} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="inventory-note">Note (facultatif)</Label>
            <Textarea id="inventory-note" maxLength={500} rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex. inventaire de fin de mois" />
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
          <Button type="button" disabled={!canStart} onClick={() => start.mutate()} data-testid="inventory-start">
            {start.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Ouvrir l'inventaire
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const FILTERS: { value: LineFilter; label: string }[] = [
  { value: "all", label: "Tous" },
  { value: "uncounted", label: "Non comptés" },
  { value: "variance", label: "Écarts" },
];

function CountWorkspace({ count, storeName, onBack }: { count: InventoryCount; storeName: string; onBack: () => void }) {
  const { isOnline } = useOnlineStatus();
  const { toast } = useToast();
  const { formatPrice } = useCurrency();
  const queryClient = useQueryClient();
  const scanRef = useRef<HTMLInputElement>(null);
  const [drafts, setDrafts] = useState<CountDrafts>({});
  const [filter, setFilter] = useState<LineFilter>("all");
  const [term, setTerm] = useState("");
  const [scan, setScan] = useState("");
  const [scanMessage, setScanMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [policy, setPolicy] = useState<UncountedPolicy>("keep");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [cancelReason, setCancelReason] = useState("");

  const editable = count.status === "in_progress";
  const hideExpected = editable && count.blind;
  const lines = useQuery({ queryKey: linesKey(count.id), queryFn: () => listCountLines(count.id) });
  const all = useMemo(() => lines.data ?? [], [lines.data]);
  const visible = useMemo(() => filterLines(all, drafts, filter, term), [all, drafts, filter, term]);
  const pending = useMemo(() => buildRecordPayload(all, drafts), [all, drafts]);
  const countedNow = all.filter((l) => effectiveCount(l, drafts) !== null).length;
  const summary = useMemo(() => summarizeCount(all, policy), [all, policy]);
  const dirty = pending.payload.length > 0 || pending.invalid.length > 0;

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: linesKey(count.id) });
    queryClient.invalidateQueries({ queryKey: QUERY_KEY });
  };

  const save = useMutation({
    mutationFn: () => recordInventoryCount(count.id, pending.payload),
    onSuccess: () => {
      toast({ title: "Comptage enregistré" });
      setDrafts({});
      refresh();
    },
    onError: (e: Error & { code?: string }) => toast({ title: "Enregistrement impossible", description: inventoryRpcErrorMessage(e), variant: "destructive" }),
  });

  const complete = useMutation({
    mutationFn: () => completeInventoryCount(count.id, policy),
    onSuccess: (r) => {
      toast({
        title: `Inventaire ${count.number} clôturé`,
        description: r.adjustedLines === 0 ? "Aucun écart : le stock est conforme." : `${r.adjustedLines} produit(s) ajusté(s), écart ${signed(r.varianceQuantity)} unité(s).`,
      });
      setReviewing(false);
      refresh();
      queryClient.invalidateQueries({ queryKey: ["products"] });
      onBack();
    },
    onError: (e: Error & { code?: string }) => toast({ title: "Clôture impossible", description: inventoryRpcErrorMessage(e), variant: "destructive" }),
  });

  const cancel = useMutation({
    mutationFn: () => cancelInventoryCount(count.id, cancelReason.trim() || null),
    onSuccess: () => {
      toast({ title: `Inventaire ${count.number} annulé`, description: "Aucun stock n'a été modifié." });
      setConfirmCancel(false);
      refresh();
      onBack();
    },
    onError: (e: Error & { code?: string }) => toast({ title: "Annulation impossible", description: inventoryRpcErrorMessage(e), variant: "destructive" }),
  });

  const onScan = () => {
    const result = applyScan(all, drafts, scan);
    if (!result) {
      setScanMessage({ tone: "error", text: `Code « ${scan.trim()} » absent de cet inventaire.` });
    } else {
      setDrafts(result.drafts);
      const name = all.find((l) => l.productId === result.productId)?.productName ?? "";
      setScanMessage({ tone: "ok", text: `${name} : ${result.value}` });
    }
    setScan("");
    scanRef.current?.focus();
  };

  const progress = all.length ? Math.round((countedNow / all.length) * 100) : 0;

  return (
    <div className="grid gap-4" data-testid="inventory-workspace">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" onClick={() => (dirty ? setConfirmLeave(true) : onBack())}>
          <ArrowLeft className="mr-1.5 h-4 w-4" />Inventaires
        </Button>
      </div>
      <SectionCard
        title={<span className="flex flex-wrap items-center gap-2"><span className="tabular-nums">{count.number}</span>
          <StatusBadge tone={INVENTORY_STATUS_TONE[count.status]}>{INVENTORY_STATUS_LABEL[count.status]}</StatusBadge>
          {count.blind && <StatusBadge tone="neutral" icon={<EyeOff className="h-3 w-3" />}>À l'aveugle</StatusBadge>}</span>}
        description={<span className="break-words">{storeName} · {INVENTORY_SCOPE_LABEL[count.scope]} · ouvert le {formatDate(count.createdAt)}</span>}
      >
        {count.note && <p className="mb-3 break-words text-sm text-muted-foreground">{count.note}</p>}
        <div className="grid gap-1.5">
          <div className="flex items-baseline justify-between text-sm">
            <span>{countedNow} compté(s) sur {all.length}</span>
            <span className="tabular-nums text-muted-foreground">{progress} %</span>
          </div>
          <Progress value={progress} aria-label="Avancement du comptage" />
        </div>
        {count.status === "completed" && (
          <p className="mt-3 text-sm tabular-nums" data-testid="inventory-result">
            {count.adjustedLines ?? 0} produit(s) ajusté(s) · écart {signed(count.varianceQuantity ?? 0)} unité(s) · {formatPrice(count.varianceValue ?? 0)} au coût d'achat
          </p>
        )}
      </SectionCard>

      {editable && (
        <form className="grid gap-1.5" onSubmit={(e) => { e.preventDefault(); onScan(); }}>
          <Label htmlFor="inventory-scan">Scanner ou saisir un code-barres (+1 par lecture)</Label>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <ScanBarcode aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input ref={scanRef} id="inventory-scan" className="h-11 pl-9" inputMode="numeric" autoComplete="off"
                value={scan} onChange={(e) => setScan(e.target.value)} data-testid="inventory-scan" />
            </div>
            <Button type="submit" variant="outline" className="h-11" disabled={!scan.trim()}>Ajouter</Button>
          </div>
          {scanMessage && (
            <p role="status" className={cn("text-sm", scanMessage.tone === "ok" ? "text-success" : "text-destructive")}>{scanMessage.text}</p>
          )}
        </form>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-md border border-border p-0.5" role="group" aria-label="Filtrer les lignes">
          {FILTERS.map((f) => (
            <button key={f.value} type="button" aria-pressed={filter === f.value}
              className={cn("rounded px-3 py-1.5 text-sm", filter === f.value ? "bg-primary text-primary-foreground" : "hover:bg-muted")}
              onClick={() => setFilter(f.value)}>{f.label}</button>
          ))}
        </div>
        <div className="relative min-w-[12rem] flex-1">
          <Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Rechercher un produit" className="pl-9" placeholder="Rechercher" value={term} onChange={(e) => setTerm(e.target.value)} />
        </div>
      </div>

      {lines.isError ? (
        <DataErrorNotice onRetry={() => lines.refetch()} />
      ) : lines.isLoading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><Loader2 className="h-4 w-4 animate-spin" />Chargement…</div>
      ) : visible.length === 0 ? (
        <p className="rounded-md border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">Aucune ligne pour ce filtre.</p>
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border" data-testid="inventory-lines">
          {visible.map((line) => {
            const draft = drafts[line.productId];
            const invalid = draft !== undefined && parseCountInput(draft).kind === "invalid";
            const variance = lineVariance(line, drafts);
            const shown = editable ? variance : line.appliedDelta;
            return (
              <li key={line.productId} className="flex flex-wrap items-center gap-3 px-3 py-2.5" data-testid="inventory-line">
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-medium">{line.productName}</p>
                  <p className="text-xs tabular-nums text-muted-foreground">
                    {line.barcode && <span className="mr-2">{line.barcode}</span>}
                    {!hideExpected && <span>Attendu {line.expectedQuantity ?? line.snapshotQuantity}</span>}
                  </p>
                </div>
                {shown !== null && !hideExpected && (
                  <span className={cn("shrink-0 text-sm font-medium tabular-nums",
                    shown < 0 ? "text-destructive" : shown > 0 ? "text-success" : "text-muted-foreground")}
                    aria-label={`Écart ${signed(shown)}`}>{shown === 0 ? "=" : signed(shown)}</span>
                )}
                {editable ? (
                  <>
                    <Label htmlFor={`count-${line.productId}`} className="sr-only">Quantité comptée pour {line.productName}</Label>
                    <Input id={`count-${line.productId}`} inputMode="numeric" autoComplete="off"
                      className={cn("h-10 w-24 text-right tabular-nums", invalid && "border-destructive")}
                      aria-invalid={invalid || undefined}
                      placeholder="—" value={draft ?? (line.countedQuantity ?? "").toString()}
                      onChange={(e) => setDrafts((s) => ({ ...s, [line.productId]: e.target.value }))} />
                  </>
                ) : (
                  <span className="w-24 shrink-0 text-right text-sm tabular-nums">{line.countedQuantity ?? "—"}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {editable && (
        <div className="flex flex-col gap-2 border-t border-border py-3 sm:sticky sm:bottom-0 sm:z-10 sm:-mx-1 sm:flex-row sm:flex-wrap sm:items-center sm:bg-background/95 sm:px-1 sm:backdrop-blur">
          {pending.invalid.length > 0 && (
            <p role="alert" className="w-full text-sm text-destructive">Quantité invalide pour : {pending.invalid.join(", ")}.</p>
          )}
          <Button variant="ghost" className="order-last text-destructive sm:order-none" disabled={!isOnline} onClick={() => setConfirmCancel(true)}>
            <Trash2 className="mr-1.5 h-4 w-4" />Annuler l'inventaire
          </Button>
          <div className="grid gap-2 sm:ml-auto sm:flex sm:flex-wrap">
            <Button variant="outline" disabled={!isOnline || pending.payload.length === 0 || pending.invalid.length > 0 || save.isPending}
              onClick={() => save.mutate()} data-testid="inventory-save">
              {save.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}
              Enregistrer{pending.payload.length > 0 ? ` (${pending.payload.length})` : ""}
            </Button>
            <Button disabled={!isOnline || dirty} onClick={() => { setPolicy("keep"); setReviewing(true); }} data-testid="inventory-review"
              title={dirty ? "Enregistrez d'abord les comptages saisis" : undefined}>
              <ClipboardCheck className="mr-1.5 h-4 w-4" />Revoir et clôturer
            </Button>
          </div>
        </div>
      )}

      <Dialog open={reviewing} onOpenChange={setReviewing}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg" data-testid="inventory-review-dialog">
          <DialogHeader>
            <DialogTitle>Clôturer {count.number}</DialogTitle>
            <DialogDescription>
              Chaque écart est ajouté au stock actuel : les ventes faites depuis le comptage d'un produit sont conservées.
            </DialogDescription>
          </DialogHeader>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-md bg-muted p-3"><dt className="text-muted-foreground">Comptés</dt><dd className="text-lg font-semibold tabular-nums">{summary.counted} / {summary.total}</dd></div>
            <div className="rounded-md bg-muted p-3"><dt className="text-muted-foreground">Produits en écart</dt><dd className="text-lg font-semibold tabular-nums">{summary.linesWithVariance}</dd></div>
            <div className="rounded-md bg-muted p-3"><dt className="text-muted-foreground">Écart en unités</dt><dd className={cn("text-lg font-semibold tabular-nums", summary.varianceQuantity < 0 && "text-destructive")}>{signed(summary.varianceQuantity)}</dd></div>
            <div className="rounded-md bg-muted p-3"><dt className="text-muted-foreground">Écart au coût d'achat</dt><dd className={cn("text-lg font-semibold tabular-nums", summary.varianceValue < 0 && "text-destructive")} data-testid="inventory-variance-value">{formatPrice(summary.varianceValue)}</dd></div>
          </dl>
          {summary.missingCost > 0 && (
            <p className="text-xs text-muted-foreground">{summary.missingCost} produit(s) en écart sans coût d'achat : non valorisé(s).</p>
          )}
          {summary.uncounted > 0 && (
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium">{summary.uncounted} produit(s) non compté(s)</legend>
              <RadioGroup value={policy} onValueChange={(v) => setPolicy(v as UncountedPolicy)} className="grid gap-2">
                <Label htmlFor="policy-keep" className="flex cursor-pointer items-start gap-2 rounded-md border p-3 font-normal">
                  <RadioGroupItem id="policy-keep" value="keep" className="mt-0.5" />
                  <span>Conserver leur stock actuel</span>
                </Label>
                <Label htmlFor="policy-zero" className={cn("flex cursor-pointer items-start gap-2 rounded-md border p-3 font-normal", policy === "zero" && "border-destructive")}>
                  <RadioGroupItem id="policy-zero" value="zero" className="mt-0.5" data-testid="inventory-policy-zero" />
                  <span>Les mettre à zéro <span className="block text-xs text-muted-foreground">À choisir seulement si tout le rayon a été compté et que ces produits sont introuvables.</span></span>
                </Label>
              </RadioGroup>
            </fieldset>
          )}
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setReviewing(false)}>Retour</Button>
            <Button disabled={complete.isPending || (summary.counted === 0 && policy === "keep")} onClick={() => complete.mutate()} data-testid="inventory-complete">
              {complete.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Clôturer et mettre le stock à jour
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmCancel}
        onOpenChange={(o) => { if (!o) { setConfirmCancel(false); setCancelReason(""); } }}
        title={`Annuler ${count.number} ?`}
        description="Les comptages saisis seront abandonnés. Aucun stock ne sera modifié."
        tone="danger"
        confirmLabel="Annuler l'inventaire"
        cancelLabel="Retour"
        loading={cancel.isPending}
        onConfirm={() => cancel.mutate()}
      >
        <div className="grid gap-1.5">
          <Label htmlFor="inventory-cancel-reason">Motif (facultatif)</Label>
          <Input id="inventory-cancel-reason" maxLength={200} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
        </div>
      </ConfirmDialog>
      <ConfirmDialog
        open={confirmLeave}
        onOpenChange={setConfirmLeave}
        title="Quitter sans enregistrer ?"
        description="Les quantités saisies depuis le dernier enregistrement seront perdues."
        tone="danger"
        confirmLabel="Quitter"
        cancelLabel="Rester"
        onConfirm={() => { setConfirmLeave(false); onBack(); }}
      />
    </div>
  );
}

export default function InventoryCounts() {
  const { stores } = useStore();
  const { isOnline } = useOnlineStatus();
  const { formatPrice } = useCurrency();
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const counts = useQuery({ queryKey: QUERY_KEY, queryFn: () => listInventoryCounts(50) });
  const storeName = useMemo(() => new Map(stores.map((s) => [s.id, s.name])), [stores]);
  const name = (id: string) => storeName.get(id) ?? "Boutique inconnue";
  const opened = counts.data?.find((c) => c.id === openId) ?? null;

  return (
    <DashboardLayout>
      <PageHeader
        title="Inventaires"
        description="Comptez le stock réel d'une boutique, revoyez les écarts valorisés, puis mettez le stock à jour en une fois."
        actions={!opened && (
          <Button onClick={() => setCreating(true)} disabled={!isOnline || stores.length === 0} data-testid="inventory-new">
            <Plus className="mr-2 h-4 w-4" />Nouvel inventaire
          </Button>
        )}
      />

      {!isOnline && (
        <p role="status" className="mb-4 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">
          Hors connexion : la consultation reste possible, l'enregistrement des comptages nécessite le réseau.
        </p>
      )}

      {opened ? (
        <CountWorkspace key={opened.id} count={opened} storeName={name(opened.storeId)} onBack={() => setOpenId(null)} />
      ) : counts.isError ? (
        <DataErrorNotice onRetry={() => counts.refetch()} />
      ) : counts.isLoading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><Loader2 className="h-4 w-4 animate-spin" />Chargement…</div>
      ) : (counts.data?.length ?? 0) === 0 ? (
        <EmptyState icon={ClipboardList} title="Aucun inventaire"
          description="Un inventaire régulier, même partiel, révèle les pertes et fiabilise les alertes de rupture."
          action={<Button onClick={() => setCreating(true)} disabled={!isOnline || stores.length === 0}><Plus className="mr-2 h-4 w-4" />Nouvel inventaire</Button>} />
      ) : (
        <ul className="grid gap-3" data-testid="inventory-list">
          {counts.data!.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => setOpenId(c.id)} data-testid="inventory-card"
                className="flex w-full flex-wrap items-center gap-3 rounded-lg border border-border bg-card p-4 text-left shadow-sm transition-colors hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    <span className="tabular-nums">{c.number}</span>
                    <StatusBadge tone={INVENTORY_STATUS_TONE[c.status]}>{INVENTORY_STATUS_LABEL[c.status]}</StatusBadge>
                  </p>
                  <p className="mt-0.5 break-words text-sm text-muted-foreground">{name(c.storeId)} · {INVENTORY_SCOPE_LABEL[c.scope]} · {formatDate(c.createdAt)}</p>
                </div>
                {c.status === "completed" && (
                  <span className={cn("shrink-0 text-sm font-medium tabular-nums", (c.varianceValue ?? 0) < 0 ? "text-destructive" : "text-muted-foreground")}>
                    {formatPrice(c.varianceValue ?? 0)}
                  </span>
                )}
                {c.status === "in_progress" && <span className="shrink-0 text-sm font-medium text-primary">Continuer</span>}
              </button>
            </li>
          ))}
        </ul>
      )}

      <NewCountDialog open={creating} onOpenChange={setCreating} onStarted={setOpenId} />
    </DashboardLayout>
  );
}
