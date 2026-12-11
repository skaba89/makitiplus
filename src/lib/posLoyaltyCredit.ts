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
