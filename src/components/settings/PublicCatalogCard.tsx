import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, ExternalLink, Loader2, MessageCircle, Store as StoreIcon } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useStore } from "@/contexts/StoreContext";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { reportError } from "@/lib/sentry";
import { extractErrorMessage } from "@/lib/extractErrorMessage";
import {
  catalogUrl,
  normalizeWhatsAppPhone,
  whatsAppShareUrl,
  type CatalogSettings,
} from "@/lib/publicCatalog";

const MANAGERS = new Set(["super_admin", "admin", "manager"]);

/** MKP-018 — publier le catalogue d'un magasin et commander par WhatsApp. */
export function PublicCatalogCard() {
  const { userRole } = useAuth();
  const { stores, currentStore } = useStore();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [storeId, setStoreId] = useState<string>("");
  const [enabled, setEnabled] = useState(false);
  const [phone, setPhone] = useState("");
  const [showStock, setShowStock] = useState(false);
  const [saving, setSaving] = useState(false);

  const allowed = !!userRole && MANAGERS.has(userRole);
  const selectedStore = stores.find((s) => s.id === storeId);

  useEffect(() => {
    if (!storeId && (currentStore?.id || stores[0]?.id)) setStoreId(currentStore?.id ?? stores[0].id);
  }, [storeId, currentStore, stores]);

  const { data: settings, isLoading } = useQuery({
    queryKey: ["public-catalog", storeId],
    enabled: allowed && !!storeId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("store_public_catalogs")
        .select("token, enabled, whatsapp_phone, show_stock")
        .eq("store_id", storeId)
        .maybeSingle();
      if (error) throw error;
      return (data as CatalogSettings | null) ?? null;
    },
  });

  useEffect(() => {
    setEnabled(settings?.enabled ?? false);
    setShowStock(settings?.show_stock ?? false);
    setPhone(settings?.whatsapp_phone ?? selectedStore?.phone ?? "");
  }, [settings, selectedStore?.phone]);

  if (!allowed || stores.length === 0) return null;

  const link = settings?.token && settings.enabled ? catalogUrl(window.location.origin, settings.token) : null;
  const phoneValid = normalizeWhatsAppPhone(phone) !== null;

  const save = async () => {
    if (enabled && !phoneValid) {
      toast({
        variant: "destructive",
        title: "Numéro WhatsApp invalide",
        description: "Indiquez le numéro avec l'indicatif pays, par exemple 224 620 00 00 00.",
      });
      return;
    }
    setSaving(true);
    try {
      const { error } = await supabase.rpc("set_store_public_catalog", {
        p_store_id: storeId,
        p_enabled: enabled,
        p_whatsapp_phone: phone.trim() || null,
        p_show_stock: showStock,
      });
      if (error) throw error;
      await queryClient.invalidateQueries({ queryKey: ["public-catalog", storeId] });
      toast({
        title: enabled ? "Catalogue publié" : "Catalogue retiré",
        description: enabled
          ? "Partagez le lien avec vos clients."
          : "Le lien public ne fonctionne plus.",
      });
    } catch (error) {
      reportError(error instanceof Error ? error : new Error(String(error)));
      toast({ variant: "destructive", title: "Enregistrement impossible", description: extractErrorMessage(error) });
    } finally {
      setSaving(false);
    }
  };

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      toast({ title: "Lien copié" });
    } catch {
      toast({ title: "Copie impossible", description: link });
    }
  };

  return (
    <Card data-testid="public-catalog-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MessageCircle className="h-5 w-5 text-primary" />
          Catalogue WhatsApp
        </CardTitle>
        <CardDescription>
          Publiez une page avec vos produits et vos prix. Vos clients choisissent leurs articles et
          vous envoient la commande sur WhatsApp. Le coût d'achat n'est jamais affiché.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {stores.length > 1 && (
          <div className="space-y-2">
            <Label htmlFor="catalog-store">Magasin</Label>
            <Select value={storeId} onValueChange={setStoreId}>
              <SelectTrigger id="catalog-store">
                <SelectValue placeholder="Choisir un magasin" />
              </SelectTrigger>
              <SelectContent>
                {stores.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    <span className="flex items-center gap-2">
                      <StoreIcon className="h-4 w-4" aria-hidden="true" />
                      {s.name}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {isLoading ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Chargement" />
        ) : (
          <>
            <div className="flex items-center justify-between gap-3">
              <div>
                <p id="catalog-enabled-label" className="font-medium">Publier le catalogue</p>
                <p className="text-sm text-muted-foreground">Visible par toute personne qui a le lien.</p>
              </div>
              <Switch checked={enabled} onCheckedChange={setEnabled} aria-labelledby="catalog-enabled-label" />
            </div>

            <div className="space-y-2">
              <Label htmlFor="catalog-phone">Numéro WhatsApp qui reçoit les commandes</Label>
              <Input
                id="catalog-phone"
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="224 620 00 00 00"
                aria-invalid={enabled && !phoneValid}
              />
              <p className="text-xs text-muted-foreground">Avec l'indicatif pays (224 pour la Guinée).</p>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <p id="catalog-stock-label" className="font-medium">Afficher le stock exact</p>
                <p className="text-sm text-muted-foreground">
                  Sinon, seulement « Disponible » ou « Épuisé ».
                </p>
              </div>
              <Switch checked={showStock} onCheckedChange={setShowStock} aria-labelledby="catalog-stock-label" />
            </div>

            <Button type="button" onClick={save} disabled={saving} className="w-full sm:w-auto">
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Enregistrer
            </Button>

            {link && (
              <div className="space-y-2 rounded-lg border bg-muted/40 p-3">
                <p className="text-sm font-medium">Lien de votre catalogue</p>
                <p className="break-all text-sm" data-testid="public-catalog-link">{link}</p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={copy}>
                    <Copy className="mr-2 h-4 w-4" />
                    Copier
                  </Button>
                  <Button asChild variant="outline" size="sm">
                    <a href={link} target="_blank" rel="noopener noreferrer">
                      <ExternalLink className="mr-2 h-4 w-4" />
                      Voir
                    </a>
                  </Button>
                  <Button asChild size="sm">
                    <a
                      href={whatsAppShareUrl(selectedStore?.name ?? "notre magasin", link)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <MessageCircle className="mr-2 h-4 w-4" />
                      Partager sur WhatsApp
                    </a>
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
