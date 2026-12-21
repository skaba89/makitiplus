/**
 * MKP-018 — catalogue public WhatsApp : logique pure (sans interface).
 *
 * Le client choisit des produits sur la page publique du magasin puis envoie
 * sa commande au magasin par WhatsApp : rien n'est enregistré côté MakitiPlus,
 * le gérant reçoit un message prérempli et encaisse au POS comme d'habitude.
 */

export interface PublicCatalogProduct {
  id: string;
  name: string;
  price: number;
  unit?: string;
  image_url?: string;
  category?: string;
  available: boolean;
  /** Présent seulement si le gérant a choisi d'afficher le stock exact. */
  stock?: number;
}

export interface PublicCatalog {
  store: { name: string; city?: string; address?: string; currency?: string };
  whatsapp_phone: string;
  show_stock: boolean;
  products: PublicCatalogProduct[];
}

export interface CatalogSettings {
  token: string;
  enabled: boolean;
  whatsapp_phone: string | null;
  show_stock: boolean;
}

/** Longueur max d'un message prérempli (les liens wa.me trop longs échouent sur Android). */
export const MAX_MESSAGE_LENGTH = 1500;
export const TOKEN_PATTERN = /^[0-9a-f]{20}$/;

export function catalogPath(token: string): string {
  return `/catalogue/${token}`;
}

export function catalogUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, "")}${catalogPath(token)}`;
}

/** Même règle que le serveur : chiffres seuls, « 00 » initial retiré, 8 à 15 chiffres. */
export function normalizeWhatsAppPhone(input: string | null | undefined): string | null {
  let digits = (input ?? "").replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (!digits) return null;
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
}

export function formatAmount(value: number, currency = "GNF"): string {
  const amount = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 })
    .format(value)
    .replace(/\u202f|\u00a0/g, " ");
  return `${amount} ${currency}`;
}

export interface OrderLine {
  product: PublicCatalogProduct;
  quantity: number;
}

export function orderTotal(lines: OrderLine[]): number {
  return lines.reduce((sum, line) => sum + line.product.price * line.quantity, 0);
}

/** Message prérempli : lisible par le gérant, recopiable tel quel au POS. */
export function buildOrderMessage(catalog: PublicCatalog, lines: OrderLine[]): string {
  const currency = catalog.store.currency ?? "GNF";
  const kept = lines.filter((l) => l.quantity > 0);
  const head = `Bonjour ${catalog.store.name}, je souhaite commander :`;
  const total = `Total estimé : ${formatAmount(orderTotal(kept), currency)}`;
  const foot = "Merci de me confirmer la disponibilité et le retrait ou la livraison.";
  const items = kept.map((l) => {
    const unit = l.product.unit ? ` ${l.product.unit}` : "";
    return `- ${l.quantity}${unit} × ${l.product.name} (${formatAmount(l.product.price, currency)})`;
  });
  // Coupe proprement si la commande est très longue : le gérant voit qu'il y a une suite.
  const fixed = [head, "", "", total, foot].join("\n").length;
  const shown: string[] = [];
  let used = fixed;
  for (const [index, item] of items.entries()) {
    const remaining = items.length - index;
    const note = `- … et ${remaining} autre(s) article(s)`;
    if (used + item.length + 1 + (remaining > 1 ? note.length + 1 : 0) > MAX_MESSAGE_LENGTH) {
      shown.push(note);
      break;
    }
    shown.push(item);
    used += item.length + 1;
  }
  return [head, ...shown, "", total, foot].join("\n");
}

export function whatsAppOrderUrl(catalog: PublicCatalog, lines: OrderLine[]): string {
  return `https://wa.me/${catalog.whatsapp_phone}?text=${encodeURIComponent(buildOrderMessage(catalog, lines))}`;
}

/** Lien de partage du catalogue lui-même (le gérant l'envoie à ses clients). */
export function whatsAppShareUrl(storeName: string, url: string): string {
  const text = `Découvrez les produits de ${storeName} et commandez sur WhatsApp : ${url}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/** Valide la réponse de get_public_catalog (donnée réseau : jamais supposée bien formée). */
export function parsePublicCatalog(value: unknown): PublicCatalog | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const store = raw.store as Record<string, unknown> | undefined;
  if (!store || typeof store.name !== "string") return null;
  if (typeof raw.whatsapp_phone !== "string" || !normalizeWhatsAppPhone(raw.whatsapp_phone)) return null;
  const products = Array.isArray(raw.products) ? raw.products : [];
  return {
    store: {
      name: store.name,
      city: typeof store.city === "string" ? store.city : undefined,
      address: typeof store.address === "string" ? store.address : undefined,
      currency: typeof store.currency === "string" ? store.currency : undefined,
    },
    whatsapp_phone: raw.whatsapp_phone,
    show_stock: raw.show_stock === true,
    products: products.flatMap((item): PublicCatalogProduct[] => {
      if (!item || typeof item !== "object") return [];
      const p = item as Record<string, unknown>;
      const price = Number(p.price);
      if (typeof p.id !== "string" || typeof p.name !== "string" || !Number.isFinite(price)) return [];
      return [{
        id: p.id,
        name: p.name,
        price,
        unit: typeof p.unit === "string" ? p.unit : undefined,
        image_url: typeof p.image_url === "string" && /^https:\/\//.test(p.image_url) ? p.image_url : undefined,
        category: typeof p.category === "string" ? p.category : undefined,
        available: p.available === true,
        stock: typeof p.stock === "number" ? p.stock : undefined,
      }];
    }),
  };
}
