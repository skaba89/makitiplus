import type { CommercialAlert, CommercialAlertReport } from "@/lib/commercialAlerts";

/**
 * Read-only narrative path. It stays off until a gateway URL is configured.
 * The request carries alert facts only and has no price, stock, payment, or journal write.
 */
export interface ReadOnlyCommercialAlertSummary {
  kind: CommercialAlert["kind"];
  productId: string | null;
  amountMinor: number | null;
  quantity: number | null;
}

export interface ReadOnlyCommercialAlertRequest {
  mode: "read_only_suggestion";
  summaries: ReadOnlyCommercialAlertSummary[];
}

export interface CommercialAlertAiGateway {
  complete(request: ReadOnlyCommercialAlertRequest): Promise<string>;
}

export function toReadOnlyRequest(report: CommercialAlertReport): ReadOnlyCommercialAlertRequest {
  return {
    mode: "read_only_suggestion",
    summaries: report.alerts.map((alert) => ({
      kind: alert.kind,
      productId: "productId" in alert ? alert.productId : null,
      amountMinor: "marginMinor" in alert ? alert.marginMinor : "changeMinor" in alert ? alert.changeMinor : null,
      quantity: alert.kind === "reorder_suggestion" ? alert.quantity : alert.kind === "stock_rotation" ? alert.soldQuantity : alert.kind === "stockout_risk" ? alert.stockQuantity : null,
    })),
  };
}

export async function requestCommercialAlertNarrative(
  report: CommercialAlertReport,
  gateway: CommercialAlertAiGateway | null,
): Promise<{ enabled: false } | { enabled: true; narrative: string }> {
  if (!gateway) return { enabled: false };
  const narrative = await gateway.complete(toReadOnlyRequest(report));
  if (typeof narrative !== "string" || !narrative.trim()) throw new RangeError("Invalid AI narrative");
  return { enabled: true, narrative };
}

export function commercialAlertAiGatewayFromEnv(
  env: { VITE_COMMERCIAL_ALERT_AI_GATEWAY_URL?: string },
  fetchImpl: typeof fetch = fetch,
): CommercialAlertAiGateway | null {
  const endpoint = env.VITE_COMMERCIAL_ALERT_AI_GATEWAY_URL?.trim();
  if (!endpoint) return null;
  return {
    async complete(request) {
      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify(request),
      });
      if (!response.ok) throw new Error("AI gateway request failed");
      const payload: unknown = await response.json();
      if (!payload || typeof payload !== "object" || typeof (payload as { narrative?: unknown }).narrative !== "string") {
        throw new Error("AI gateway returned no narrative");
      }
      return (payload as { narrative: string }).narrative;
    },
  };
}
