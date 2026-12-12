import i18n from "@/i18n/config";
import frStaffLimits from "@/i18n/locales/fr/staffLimits.json";
import enStaffLimits from "@/i18n/locales/en/staffLimits.json";
import { supabase } from "@/integrations/supabase/client";

export const STORE_STAFF_ROLES = ["admin", "manager", "vendeur", "comptable"] as const;
export type StoreStaffRole = (typeof STORE_STAFF_ROLES)[number];

const SECRET_KEY = /^(pin|pin_hash|seller_pin|clear_pin)$/i;
const ERROR_CODES = [
  "plafond_remise",
  "montant_remise_entier",
  "remboursement_interdit",
  "annulation_interdite",
  "pin_invalide",
  "pin_incorrect",
  "pin_verrouille",
  "acces_refuse",
  "montant_invalide",
  "montant_excessif",
  "magasin_invalide",
  "vente_introuvable",
  "role_invalide",
  "utilisateur_hors_organisation",
  "pin_material",
] as const;

let bundlesReady = false;

/** Registers the staff-limits catalogue without editing the shared i18n config. */
export function ensureStaffLimitsI18n(): void {
  if (bundlesReady) return;
  i18n.addResourceBundle("fr", "staffLimits", frStaffLimits, true, true);
  i18n.addResourceBundle("en", "staffLimits", enStaffLimits, true, true);
  bundlesReady = true;
}

/** Whole currency units only. Rejects blanks, signs, and any decimal separator. */
export function parseIntegerAmount(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^[0-9]+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value)) return null;
  return value;
}

export function parseBasisPoints(raw: string): number | null {
  const value = parseIntegerAmount(raw);
  if (value === null || value > 10000) return null;
  return value;
}

export function parseSellerPin(raw: string): string | null {
  const trimmed = raw.trim();
  return /^[0-9]{4,6}$/.test(trimmed) ? trimmed : null;
}

type RpcError = { message: string };
type RpcResponse = { data: unknown; error: RpcError | null };

function rpc(fn: string, args: Record<string, unknown>): PromiseLike<RpcResponse> {
  const client = supabase as unknown as {
    rpc: (name: string, params?: Record<string, unknown>) => PromiseLike<RpcResponse>;
  };
  return client.rpc(fn, args);
}

/** Throws when an API payload carries a PIN, a bcrypt hash, or a secret field. */
export function assertNoPinMaterial(value: unknown, clearPin?: string): void {
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (!node || typeof node !== "object") return;
    for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
      if (SECRET_KEY.test(key) || key.toLowerCase().includes("pin_hash")) {
        throw new Error("pin_material");
      }
      if (typeof child === "string") {
        if (clearPin && child === clearPin) throw new Error("pin_material");
        if (child.startsWith("$2")) throw new Error("pin_material");
      }
      walk(child);
    }
  };
  walk(value);
}

export function staffErrorCode(message: string | undefined): string | null {
  if (!message) return null;
  return ERROR_CODES.find((code) => message.includes(code)) ?? null;
}

export async function callStaffRpc(
  fn: string,
  args: Record<string, unknown>,
  clearPin?: string,
): Promise<unknown> {
  const { data, error } = await rpc(fn, args);
  if (error) {
    const code = staffErrorCode(error.message);
    throw new Error(code ?? "error");
  }
  assertNoPinMaterial(data, clearPin);
  return data;
}
