import { supabase } from "@/integrations/supabase/client";

export type PosLoyaltyDecision =
  | { action: "defer_offline" }
  | { action: "skip"; reason: "no_customer_phone" | "non_integer_amount" }
  | { action: "earn"; saleId: string; saleNumber: string };

export interface LoyaltyEarnRpcResult {
  idempotent_replay: boolean;
  points: number;
  reason: string;
  balance?: number;
}

/** Online POS only. Offline replay stays in the reserved sale queue. */
export function decidePosLoyaltyCredit(input: {
  offline: boolean;
  saleId: string;
  saleNumber: string;
  customerPhone: string | null;
  totalAmount: number;
}): PosLoyaltyDecision {
  if (input.offline) return { action: "defer_offline" };
  if (!input.saleId.trim() || !input.saleNumber.trim()) return { action: "skip", reason: "non_integer_amount" };
  if (!input.customerPhone?.trim()) return { action: "skip", reason: "no_customer_phone" };
  if (!Number.isSafeInteger(input.totalAmount) || input.totalAmount <= 0) {
    return { action: "skip", reason: "non_integer_amount" };
  }
  return { action: "earn", saleId: input.saleId, saleNumber: input.saleNumber };
}

export async function requestPosLoyaltyCredit(saleId: string, saleNumber: string): Promise<LoyaltyEarnRpcResult> {
  const { data, error } = await supabase.rpc("earn_loyalty_points_for_sale", {
    p_sale_id: saleId,
    p_sale_number: saleNumber,
  });
  if (error) throw error;
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("invalid_loyalty_response");
  const record = data as Record<string, unknown>;
  const points = record.points;
  const replay = record.idempotent_replay;
  const reason = record.reason;
  if (typeof points !== "number" || !Number.isSafeInteger(points) || points < 0) throw new Error("invalid_loyalty_response");
  if (typeof replay !== "boolean" || typeof reason !== "string") throw new Error("invalid_loyalty_response");
  return {
    points,
    idempotent_replay: replay,
    reason,
    balance: typeof record.balance === "number" && Number.isSafeInteger(record.balance) ? record.balance : undefined,
  };
}

const SALE_RPCS = new Set(["create_sale_with_limit", "create_credit_sale_atomic", "create_sale_redeeming_loyalty"]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * MKP-011 : une vente hors-ligne rejouée à la synchro gagne ses points comme
 * une vente en ligne. Décision pure (testable) à partir de la mutation rejouée
 * et de l'identifiant de vente renvoyé par la RPC.
 */
export function decideSyncedSaleLoyalty(
  rpcName: string | undefined,
  args: unknown,
  rpcResult: unknown,
): PosLoyaltyDecision {
  if (!rpcName || !SALE_RPCS.has(rpcName)) return { action: "skip", reason: "non_integer_amount" };
  if (!args || typeof args !== "object" || Array.isArray(args)) return { action: "skip", reason: "non_integer_amount" };
  const a = args as Record<string, unknown>;
  const saleId = typeof rpcResult === "string" && UUID_RE.test(rpcResult) ? rpcResult : "";
  const saleNumber = typeof a.p_sale_number === "string" ? a.p_sale_number : "";
  const phone = typeof a.p_customer_phone === "string" ? a.p_customer_phone : null;
  const total = typeof a.p_total_amount === "number" ? a.p_total_amount : Number.NaN;
  return decidePosLoyaltyCredit({ offline: false, saleId, saleNumber, customerPhone: phone, totalAmount: total });
}

/** Best effort : une erreur de fidélité ne doit jamais faire échouer la synchro d'une vente déjà enregistrée. */
export async function creditLoyaltyAfterSync(
  rpcName: string | undefined,
  args: unknown,
  rpcResult: unknown,
  onError: (error: unknown) => void = () => {},
): Promise<LoyaltyEarnRpcResult | null> {
  const decision = decideSyncedSaleLoyalty(rpcName, args, rpcResult);
  if (decision.action !== "earn") return null;
  try {
    return await requestPosLoyaltyCredit(decision.saleId, decision.saleNumber);
  } catch (error) {
    onError(error);
    return null;
  }
}
