import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { Loader2, MapPin, MessageCircle, Minus, Plus, Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import {
  TOKEN_PATTERN,
  formatAmount,
  orderTotal,
  parsePublicCatalog,
  whatsAppOrderUrl,
  type OrderLine,
  type PublicCatalog as Catalog,
} from "@/lib/publicCatalog";

type State = { kind: "loading" } | { kind: "missing" } | { kind: "error" } | { kind: "ready"; catalog: Catalog };

/** MKP-018 — page publique d'un magasin (sans connexion) : produits, prix, commande WhatsApp. */
export default function PublicCatalog() {
  const { token = "" } = useParams();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [query, setQuery] = useState("");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [attempt, setAttempt] = useState(0);

  useDocumentTitle(state.kind === "ready" ? `${state.catalog.store.name} — Catalogue` : "Catalogue");

  useEffect(() => {
    if (!TOKEN_PATTERN.test(token)) {
      setState({ kind: "missing" });
      return;
    }
    let cancelled = false;
    setState({ kind: "loading" });
    supabase.rpc("get_public_catalog", { p_token: token }).then(({ data, error }) => {
      if (cancelled) return;
      if (error) return setState({ kind: "error" });
      const catalog = parsePublicCatalog(data);
      setState(catalog ? { kind: "ready", catalog } : { kind: "missing" });
    });
    return () => {
      cancelled = true;
    };
  }, [token, attempt]);

  const catalog = state.kind === "ready" ? state.catalog : null;
  const currency = catalog?.store.currency ?? "GNF";

  const groups = useMemo(() => {
    if (!catalog) return [];
    const needle = query.trim().toLocaleLowerCase("fr");
    const byCategory = new Map<string, Catalog["products"]>();
    for (const product of catalog.products) {
      if (needle && !product.name.toLocaleLowerCase("fr").includes(needle)) continue;
      const key = product.category ?? "Autres produits";
      byCategory.set(key, [...(byCategory.get(key) ?? []), product]);
    }
    return [...byCategory.entries()];
  }, [catalog, query]);

  const lines: OrderLine[] = useMemo(
    () =>
      catalog
        ? catalog.products.filter((p) => (cart[p.id] ?? 0) > 0).map((p) => ({ product: p, quantity: cart[p.id] }))
        : [],
    [catalog, cart],
  );
  const count = lines.reduce((n, l) => n + l.quantity, 0);

  const change = (id: string, delta: number, max?: number) =>
    setCart((current) => {
      const next = Math.max(0, Math.min((current[id] ?? 0) + delta, max ?? 999));
      return { ...current, [id]: next };
    });

  if (state.kind === "loading") {
    return (
      <main className="flex min-h-[100svh] items-center justify-center bg-background" aria-busy="true">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label="Chargement du catalogue" />
      </main>
    );
  }

  if (state.kind !== "ready") {
    return (
      <main className="flex min-h-[100svh] items-center justify-center bg-background px-4">
        <div className="max-w-sm text-center" role="alert">
          <h1 className="mb-2 text-xl font-bold">
            {state.kind === "error" ? "Connexion difficile" : "Catalogue indisponible"}
          </h1>
          <p className="mb-4 text-sm text-muted-foreground">
            {state.kind === "error"
              ? "Le catalogue n'a pas pu être chargé. Vérifiez votre connexion puis réessayez."
              : "Ce lien n'est pas ou plus actif. Demandez au magasin de vous renvoyer son catalogue."}
          </p>
          {state.kind === "error" && <Button onClick={() => setAttempt((n) => n + 1)}>Réessayer</Button>}
        </div>
      </main>
    );
  }

  const { store } = state.catalog;
  return (
    <main className="min-h-[100svh] bg-background pb-28">
      <header className="border-b bg-card px-4 py-5">
        <div className="mx-auto max-w-3xl">
          <h1 className="text-2xl font-extrabold tracking-tight">{store.name}</h1>
          {(store.city || store.address) && (
            <p className="mt-1 flex items-center gap-1 text-sm text-muted-foreground">
              <MapPin className="h-4 w-4" aria-hidden="true" />
              {[store.address, store.city].filter(Boolean).join(", ")}
            </p>
          )}
          <p className="mt-2 text-sm text-muted-foreground">
            Choisissez vos articles puis envoyez votre commande au magasin sur WhatsApp.
          </p>
          <div className="relative mt-4">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher un produit"
              aria-label="Rechercher un produit"
              className="pl-9"
            />
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-3xl px-4">
        {groups.length === 0 && (
          <p className="py-10 text-center text-sm text-muted-foreground">Aucun produit trouvé.</p>
        )}
        {groups.map(([category, products]) => (
          <section key={category} className="mt-6" aria-label={category}>
            <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">{category}</h2>
            <ul className="divide-y rounded-xl border bg-card">
              {products.map((product) => {
                const quantity = cart[product.id] ?? 0;
                return (
                  <li key={product.id} className="flex items-center gap-3 p-3" data-testid="public-product">
                    {product.image_url && (
                      <img
                        src={product.image_url}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="h-14 w-14 shrink-0 rounded-lg object-cover"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="font-medium leading-tight">{product.name}</p>
                      <p className="text-sm font-semibold">
                        {formatAmount(product.price, currency)}
                        {product.unit && <span className="font-normal text-muted-foreground"> / {product.unit}</span>}
                      </p>
                      <p className={`text-xs ${product.available ? "text-success" : "text-muted-foreground"}`}>
                        {!product.available
                          ? "Épuisé"
                          : product.stock !== undefined
                            ? `${product.stock} en stock`
                            : "Disponible"}
                      </p>
                    </div>
                    {product.available && (
                      <div className="flex items-center gap-1">
                        {quantity > 0 && (
                          <>
                            <Button
                              type="button"
                              size="icon"
                              variant="outline"
                              aria-label={`Retirer un ${product.name}`}
                              onClick={() => change(product.id, -1)}
                            >
                              <Minus className="h-4 w-4" />
                            </Button>
                            <span className="w-6 text-center font-semibold" aria-live="polite">{quantity}</span>
                          </>
                        )}
                        <Button
                          type="button"
                          size="icon"
                          variant={quantity > 0 ? "outline" : "default"}
                          aria-label={`Ajouter un ${product.name}`}
                          onClick={() => change(product.id, 1, product.stock)}
                        >
                          <Plus className="h-4 w-4" />
                        </Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        <p className="mt-8 text-center text-xs text-muted-foreground">
          Prix indicatifs, à confirmer par le magasin. Catalogue propulsé par MakitiPlus.
        </p>
      </div>

      <div className="fixed inset-x-0 bottom-0 border-t bg-card/95 p-3 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center gap-3">
          <div className="min-w-0 flex-1 text-sm">
            {count > 0 ? (
              <>
                <p className="font-semibold">{count} article{count > 1 ? "s" : ""}</p>
                <p className="text-muted-foreground">{formatAmount(orderTotal(lines), currency)}</p>
              </>
            ) : (
              <p className="text-muted-foreground">Ajoutez des articles avec « + »</p>
            )}
          </div>
          <Button asChild={count > 0} disabled={count === 0} className="shrink-0">
            {count > 0 ? (
              <a href={whatsAppOrderUrl(state.catalog, lines)} target="_blank" rel="noopener noreferrer">
                <MessageCircle className="mr-2 h-4 w-4" />
                Commander sur WhatsApp
              </a>
            ) : (
              <span>
                <MessageCircle className="mr-2 h-4 w-4" />
                Commander sur WhatsApp
              </span>
            )}
          </Button>
        </div>
      </div>
    </main>
  );
}
