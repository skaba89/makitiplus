/**
 * MKP-013 — changement de vendeur sur une caisse partagée (PIN).
 * Le PIN ne sort jamais de cet appel : ni stockage local, ni journal, ni
 * cache. Les réponses serveur sont contrôlées par assertNoPinMaterial.
 */
import { callStaffRpc, parseSellerPin } from "@/lib/staffLimits";

export interface RegisterSeller {
  userId: string;
  name: string;
  role: string;
  locked: boolean;
}

export type RegisterSession =
  | { active: false }
  | { active: true; sellerUserId: string; name: string; role: string; expiresAt: string };

export const registerSessionKey = (storeId: string | null | undefined) => ["register-seller-session", storeId ?? null] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

export function parseRegisterSellers(data: unknown): RegisterSeller[] {
  const sellers = record(data)?.sellers;
  if (!Array.isArray(sellers)) return [];
  return sellers.flatMap((row) => {
    const r = record(row);
    if (!r || typeof r.user_id !== "string" || !UUID.test(r.user_id)) return [];
    return [{
      userId: r.user_id,
      name: typeof r.name === "string" && r.name.trim() ? r.name.trim() : "Vendeur",
      role: typeof r.role === "string" ? r.role : "vendeur",
      locked: r.locked === true,
    }];
  });
}

export function parseRegisterSession(data: unknown, now: number = Date.now()): RegisterSession {
  const r = record(data);
  if (!r || r.active !== true) return { active: false };
  const expiresAt = typeof r.expires_at === "string" ? r.expires_at : "";
  const expires = Date.parse(expiresAt);
  if (typeof r.seller_user_id !== "string" || !UUID.test(r.seller_user_id) || !Number.isFinite(expires) || expires <= now) {
    return { active: false };
  }
  return {
    active: true,
    sellerUserId: r.seller_user_id,
    name: typeof r.name === "string" && r.name.trim() ? r.name.trim() : "Vendeur",
    role: typeof r.role === "string" ? r.role : "vendeur",
    expiresAt,
  };
}

/** Nom à inscrire sur la vente : le vendeur actif s'il y en a un (même hors ligne, session en cache). */
export function activeSellerName(session: RegisterSession | undefined | null, fallback: string | null | undefined, now: number = Date.now()): string | undefined {
  if (session?.active && Date.parse(session.expiresAt) > now) return session.name;
  return fallback || undefined;
}

export async function fetchRegisterSellers(storeId: string): Promise<RegisterSeller[]> {
  return parseRegisterSellers(await callStaffRpc("list_register_sellers", { p_store_id: storeId }));
}

export async function fetchRegisterSession(storeId: string): Promise<RegisterSession> {
  return parseRegisterSession(await callStaffRpc("get_register_seller_session", { p_store_id: storeId }));
}

export type SwitchResult = { ok: true } | { ok: false; error: "pin_format" | "pin_incorrect" | "pin_verrouille" | "error" };

export async function switchRegisterSeller(storeId: string, sellerUserId: string, rawPin: string): Promise<SwitchResult> {
  const pin = parseSellerPin(rawPin);
  if (!pin) return { ok: false, error: "pin_format" };
  let data: unknown;
  try {
    data = await callStaffRpc("verify_store_seller_pin", { p_store_id: storeId, p_seller_user_id: sellerUserId, p_pin: pin }, pin);
  } catch {
    return { ok: false, error: "error" };
  }
  const r = record(data);
  if (r?.ok === true) return { ok: true };
  if (r?.error === "pin_verrouille") return { ok: false, error: "pin_verrouille" };
  if (r?.error === "pin_incorrect") return { ok: false, error: "pin_incorrect" };
  return { ok: false, error: "error" };
}

export async function endRegisterSession(storeId: string): Promise<void> {
  await callStaffRpc("end_register_seller_session", { p_store_id: storeId });
}

export const SWITCH_ERROR_MESSAGES: Record<Exclude<SwitchResult, { ok: true }>["error"], string> = {
  pin_format: "Le PIN compte 4 à 6 chiffres.",
  pin_incorrect: "PIN incorrect.",
  pin_verrouille: "Trop d'essais : PIN bloqué 15 minutes. Un gérant peut le réinitialiser.",
  error: "Changement de vendeur impossible pour le moment.",
};
