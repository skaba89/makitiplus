/** MKP-018 — logique du catalogue public : numéro, message de commande, données réseau. */
import { describe, expect, it } from "vitest";
import {
  MAX_MESSAGE_LENGTH,
  buildOrderMessage,
  catalogUrl,
  normalizeWhatsAppPhone,
  parsePublicCatalog,
  whatsAppOrderUrl,
  whatsAppShareUrl,
  type PublicCatalog,
} from "@/lib/publicCatalog";

const catalog: PublicCatalog = {
  store: { name: "Siège Madina", city: "Conakry", currency: "GNF" },
  whatsapp_phone: "224620000000",
  show_stock: false,
  products: [
    { id: "a", name: "Riz 25 kg", price: 350000, unit: "sac", available: true },
    { id: "b", name: "Sucre 1 kg", price: 12000, unit: "kg", available: true },
  ],
};

describe("MKP-018 numéro WhatsApp", () => {
  it("suit la même règle que le serveur", () => {
    expect(normalizeWhatsAppPhone("+224 620 00 00 00")).toBe("224620000000");
    expect(normalizeWhatsAppPhone("00224-620-00-00-00")).toBe("224620000000");
    expect(normalizeWhatsAppPhone("620 00 00")).toBeNull();
    expect(normalizeWhatsAppPhone("0620000000")).toBeNull();
    expect(normalizeWhatsAppPhone("")).toBeNull();
    expect(normalizeWhatsAppPhone(null)).toBeNull();
  });
});

describe("MKP-018 message de commande", () => {
  it("liste les articles, les quantités et le total", () => {
    const message = buildOrderMessage(catalog, [
      { product: catalog.products[0], quantity: 2 },
      { product: catalog.products[1], quantity: 0 },
      { product: catalog.products[1], quantity: 5 },
    ]);
    expect(message).toContain("Bonjour Siège Madina, je souhaite commander :");
    expect(message).toContain("- 2 sac × Riz 25 kg (350 000 GNF)");
    expect(message).toContain("- 5 kg × Sucre 1 kg (12 000 GNF)");
    expect(message).toContain("Total estimé : 760 000 GNF");
    expect(message).not.toContain("0 kg ×");
  });

  it("reste sous la limite des liens wa.me pour une très grosse commande", () => {
    const many = Array.from({ length: 200 }, (_, i) => ({
      product: { id: `p${i}`, name: `Produit numéro ${i} au nom assez long`, price: 1000, available: true },
      quantity: 1,
    }));
    const message = buildOrderMessage(catalog, many);
    expect(message.length).toBeLessThanOrEqual(MAX_MESSAGE_LENGTH);
    expect(message).toMatch(/… et \d+ autre\(s\) article\(s\)/);
    expect(message).toContain("Total estimé : 200 000 GNF");
  });

  it("construit des liens wa.me encodés", () => {
    const url = whatsAppOrderUrl(catalog, [{ product: catalog.products[0], quantity: 1 }]);
    expect(url.startsWith("https://wa.me/224620000000?text=")).toBe(true);
    expect(decodeURIComponent(url.split("text=")[1])).toContain("1 sac × Riz 25 kg");
    const share = whatsAppShareUrl("Siège & Co", "https://app.test/catalogue/abc");
    expect(share).toContain("%26");
    expect(catalogUrl("https://app.test/", "0123456789abcdef0123")).toBe(
      "https://app.test/catalogue/0123456789abcdef0123",
    );
  });
});

describe("MKP-018 réponse réseau", () => {
  it("rejette une réponse vide ou mal formée", () => {
    expect(parsePublicCatalog(null)).toBeNull();
    expect(parsePublicCatalog({ store: { name: "X" }, whatsapp_phone: "12" })).toBeNull();
    expect(parsePublicCatalog({ whatsapp_phone: "224620000000" })).toBeNull();
  });

  it("garde les produits valides et ignore les images non https", () => {
    const parsed = parsePublicCatalog({
      store: { name: "X", currency: "GNF" },
      whatsapp_phone: "224620000000",
      show_stock: true,
      products: [
        { id: "a", name: "Riz", price: "350000", available: true, stock: 4, image_url: "javascript:alert(1)" },
        { id: "b", name: "Sans prix", price: "abc", available: true },
        { id: "c", name: "Huile", price: 120000, available: false, image_url: "https://cdn.test/h.png" },
        "n'importe quoi",
      ],
    });
    expect(parsed?.products.map((p) => p.id)).toEqual(["a", "c"]);
    expect(parsed?.products[0]).toMatchObject({ price: 350000, stock: 4, image_url: undefined });
    expect(parsed?.products[1].image_url).toBe("https://cdn.test/h.png");
  });
});
