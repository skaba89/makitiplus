import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

import { SellerSwitchControl } from "@/components/pos/SellerSwitchControl";
import { activeSellerName, parseRegisterSellers, parseRegisterSession, switchRegisterSeller } from "@/lib/registerSeller";

const STORE = "44444444-4444-4444-8444-444444444444";
const MOUSSA = "22222222-2222-4222-8222-222222222222";
const future = new Date(Date.now() + 3600_000).toISOString();

function respond(map: Record<string, unknown>) {
  rpc.mockImplementation(async (fn: string) => ({ data: map[fn] ?? null, error: null }));
}

describe("MKP-013 — règles du changement de vendeur", () => {
  beforeEach(() => rpc.mockReset());

  it("lit la liste et la session de façon défensive", () => {
    expect(parseRegisterSellers({ sellers: [{ user_id: MOUSSA, name: "Moussa", role: "vendeur", locked: false }, { user_id: "x" }] }))
      .toEqual([{ userId: MOUSSA, name: "Moussa", role: "vendeur", locked: false }]);
    expect(parseRegisterSession({ active: true, seller_user_id: MOUSSA, name: "Moussa", role: "vendeur", expires_at: future }))
      .toMatchObject({ active: true, name: "Moussa" });
    expect(parseRegisterSession({ active: true, seller_user_id: MOUSSA, name: "Moussa", expires_at: "2000-01-01T00:00:00Z" }))
      .toEqual({ active: false });
    expect(parseRegisterSession(null)).toEqual({ active: false });
  });

  it("inscrit le vendeur actif sur la vente, sinon le compte connecté", () => {
    const session = { active: true as const, sellerUserId: MOUSSA, name: "Moussa", role: "vendeur", expiresAt: future };
    expect(activeSellerName(session, "Awa")).toBe("Moussa");
    expect(activeSellerName({ active: false }, "Awa")).toBe("Awa");
    expect(activeSellerName({ ...session, expiresAt: "2000-01-01T00:00:00Z" }, "Awa")).toBe("Awa");
    expect(activeSellerName(undefined, null)).toBeUndefined();
  });

  it("refuse un PIN mal formé sans appeler le serveur", async () => {
    expect(await switchRegisterSeller(STORE, MOUSSA, "12a4")).toEqual({ ok: false, error: "pin_format" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("traduit PIN incorrect et PIN bloqué", async () => {
    respond({ verify_store_seller_pin: { ok: false, error: "pin_incorrect", store_id: STORE } });
    expect(await switchRegisterSeller(STORE, MOUSSA, "1234")).toEqual({ ok: false, error: "pin_incorrect" });
    respond({ verify_store_seller_pin: { ok: false, error: "pin_verrouille", store_id: STORE } });
    expect(await switchRegisterSeller(STORE, MOUSSA, "1234")).toEqual({ ok: false, error: "pin_verrouille" });
  });

  it("rejette une réponse serveur qui contiendrait le PIN", async () => {
    respond({ verify_store_seller_pin: { ok: true, echo: "909173" } });
    expect(await switchRegisterSeller(STORE, MOUSSA, "909173")).toEqual({ ok: false, error: "error" });
  });
});

describe("MKP-013 — bouton Vendeur de la caisse", () => {
  beforeEach(() => rpc.mockReset());

  const renderControl = (online = true) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <SellerSwitchControl storeId={STORE} online={online} operatorName="Awa" />
      </QueryClientProvider>,
    );
  };

  it("Moussa prend la caisse avec son PIN", async () => {
    let session: unknown = { active: false };
    rpc.mockImplementation(async (fn: string, args: Record<string, unknown>) => {
      if (fn === "get_register_seller_session") return { data: session, error: null };
      if (fn === "list_register_sellers") return { data: { sellers: [{ user_id: MOUSSA, name: "Moussa", role: "vendeur", locked: false }] }, error: null };
      if (fn === "verify_store_seller_pin") {
        expect(args).toEqual({ p_store_id: STORE, p_seller_user_id: MOUSSA, p_pin: "909173" });
        session = { active: true, seller_user_id: MOUSSA, name: "Moussa", role: "vendeur", expires_at: future };
        return { data: { ok: true, store_id: STORE, seller_user_id: MOUSSA, role: "vendeur" }, error: null };
      }
      return { data: null, error: null };
    });
    renderControl();
    await waitFor(() => expect(screen.getByTestId("seller-switch-button")).toHaveTextContent("Vendeur : Awa"));
    fireEvent.click(screen.getByTestId("seller-switch-button"));
    fireEvent.click(await screen.findByRole("radio", { name: "Moussa" }));
    fireEvent.change(screen.getByLabelText("PIN"), { target: { value: "909173" } });
    fireEvent.click(screen.getByTestId("seller-switch-confirm"));
    await waitFor(() => expect(screen.getByTestId("seller-switch-button")).toHaveTextContent("Vendeur : Moussa"));
  });

  it("affiche l'erreur et vide le champ quand le PIN est faux", async () => {
    respond({
      get_register_seller_session: { active: false },
      list_register_sellers: { sellers: [{ user_id: MOUSSA, name: "Moussa", role: "vendeur", locked: false }] },
      verify_store_seller_pin: { ok: false, error: "pin_incorrect", store_id: STORE },
    });
    renderControl();
    fireEvent.click(screen.getByTestId("seller-switch-button"));
    fireEvent.click(await screen.findByRole("radio", { name: "Moussa" }));
    fireEvent.change(screen.getByLabelText("PIN"), { target: { value: "1111" } });
    fireEvent.click(screen.getByTestId("seller-switch-confirm"));
    expect(await screen.findByRole("alert")).toHaveTextContent("PIN incorrect.");
    expect(screen.getByLabelText("PIN")).toHaveValue("");
  });

  it("hors connexion, le changement de vendeur est désactivé", () => {
    renderControl(false);
    expect(screen.getByTestId("seller-switch-button")).toBeDisabled();
    expect(rpc).not.toHaveBeenCalled();
  });
});
