import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import {
  SWITCH_ERROR_MESSAGES,
  endRegisterSession,
  fetchRegisterSellers,
  fetchRegisterSession,
  registerSessionKey,
  switchRegisterSeller,
  type RegisterSession,
} from "@/lib/registerSeller";

interface SellerSwitchControlProps {
  storeId: string | null | undefined;
  online: boolean;
  /** Nom du compte connecté, affiché quand aucun vendeur n'a pris la main. */
  operatorName?: string | null;
}

/**
 * MKP-013 : « Vendeur : … · Changer ». Un vendeur choisit son nom et tape
 * son PIN ; le serveur ouvre une session de 12 h sur cette caisse. Le
 * plafond de remise et les droits d'annulation/remboursement deviennent
 * ceux du vendeur actif. Le PIN ne quitte jamais ce champ.
 */
export function SellerSwitchControl({ storeId, online, operatorName }: SellerSwitchControlProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);

  const session = useQuery({
    queryKey: registerSessionKey(storeId),
    queryFn: () => fetchRegisterSession(storeId as string),
    enabled: Boolean(storeId) && online,
    staleTime: 60_000,
    // Hors ligne, la dernière session connue reste affichée (et inscrite sur les ventes).
    networkMode: "offlineFirst",
  });
  const sellers = useQuery({
    queryKey: ["register-sellers", storeId ?? null],
    queryFn: () => fetchRegisterSellers(storeId as string),
    enabled: Boolean(storeId) && online && open,
  });

  const close = () => {
    setOpen(false);
    setSelected(null);
    setPin("");
    setError(null);
  };

  const switchMutation = useMutation({
    mutationFn: () => switchRegisterSeller(storeId as string, selected as string, pin),
    onSuccess: (result) => {
      setPin("");
      if (!result.ok) {
        setError(SWITCH_ERROR_MESSAGES[result.error]);
        return;
      }
      void queryClient.invalidateQueries({ queryKey: registerSessionKey(storeId) });
      const name = sellers.data?.find((s) => s.userId === selected)?.name;
      toast({ title: name ? `${name} tient la caisse` : "Vendeur changé" });
      close();
    },
    onError: () => {
      setPin("");
      setError(SWITCH_ERROR_MESSAGES.error);
    },
  });

  const endMutation = useMutation({
    mutationFn: () => endRegisterSession(storeId as string),
    onSuccess: () => {
      queryClient.setQueryData<RegisterSession>(registerSessionKey(storeId), { active: false });
      toast({ title: "Retour au compte connecté" });
      close();
    },
    onError: () => setError("Impossible de terminer la session pour le moment."),
  });

  if (!storeId) return null;
  const active = session.data?.active ? session.data : null;
  const label = active ? active.name : operatorName || "Moi";

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-9 max-w-[14rem] gap-1.5"
        onClick={() => setOpen(true)}
        disabled={!online}
        title={online ? "Changer de vendeur" : "Connexion requise pour changer de vendeur"}
        data-testid="seller-switch-button"
      >
        <UserRound className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="truncate">Vendeur : {label}</span>
      </Button>

      <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
        <DialogContent className="max-w-md" data-testid="seller-switch-dialog">
          <DialogHeader>
            <DialogTitle>Changer de vendeur</DialogTitle>
            <DialogDescription>
              Choisissez votre nom puis tapez votre PIN. Les ventes, remises et retours suivent le vendeur actif.
            </DialogDescription>
          </DialogHeader>

          {active && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted px-3 py-2 text-sm">
              <span>
                Vendeur actif : <strong>{active.name}</strong>
              </span>
              <Button type="button" variant="outline" size="sm" onClick={() => endMutation.mutate()} disabled={endMutation.isPending}>
                Revenir à mon compte
              </Button>
            </div>
          )}

          {sellers.isLoading ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Chargement des vendeurs…
            </p>
          ) : sellers.isError ? (
            <p className="text-sm text-destructive">Liste des vendeurs indisponible.</p>
          ) : (sellers.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Aucun vendeur n'a de PIN dans ce magasin. Un gérant le définit dans Utilisateurs → Rôles, PIN et plafonds.
            </p>
          ) : (
            <form
              className="space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                if (!selected || switchMutation.isPending) return;
                setError(null);
                switchMutation.mutate();
              }}
            >
              <div role="radiogroup" aria-label="Vendeur" className="grid grid-cols-2 gap-2">
                {(sellers.data ?? []).map((seller) => (
                  <Button
                    key={seller.userId}
                    type="button"
                    role="radio"
                    aria-checked={selected === seller.userId}
                    variant={selected === seller.userId ? "default" : "outline"}
                    className="h-12 justify-start truncate"
                    disabled={seller.locked}
                    onClick={() => {
                      setSelected(seller.userId);
                      setError(null);
                    }}
                    data-testid="seller-option"
                  >
                    {seller.name}
                    {seller.locked && " (bloqué)"}
                  </Button>
                ))}
              </div>
              <div className="space-y-1">
                <Label htmlFor="seller-switch-pin">PIN</Label>
                <Input
                  id="seller-switch-pin"
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={6}
                  value={pin}
                  onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))}
                  disabled={!selected}
                  className="h-12 text-center text-2xl tracking-[0.5em]"
                />
              </div>
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
              <Button type="submit" className="h-12 w-full" disabled={!selected || pin.length < 4 || switchMutation.isPending} data-testid="seller-switch-confirm">
                {switchMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Prendre la caisse
              </Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
