import { beforeEach, describe, expect, it, vi } from "vitest";
import "fake-indexeddb/auto";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc,
    from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: { organization_id: "org-1" }, error: null }) }) }) }),
    auth: { getUser: async () => ({ data: { user: { id: "user-1" } } }) },
  },
}));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/sentry", () => ({ reportError: vi.fn() }));
vi.mock("@/lib/posLoyaltyCredit", () => ({ creditLoyaltyAfterSync: vi.fn() }));

import { enqueueRPCMutation, flushQueue, getFailedCount, getPendingMutations, retryFailedMutations } from "@/lib/offlineQueue";

const SUSPENDED = { data: null, error: { code: "MKSUS", message: "Abonnement suspendu" } };
const OK = { data: "sale-1", error: null };
const LATE = "record_sale_before_suspension";
const names = () => rpc.mock.calls.map(([name]) => name);
const enqueue = (rpcName: string) =>
  enqueueRPCMutation({ rpcName, data: { p_sale_number: "V1" }, userId: "user-1", organizationId: "org-1" });

describe("File hors ligne d'un client suspendu", () => {
  beforeEach(async () => {
    rpc.mockReset().mockResolvedValue(OK);
    await retryFailedMutations();
    await flushQueue(); // vide la file
    rpc.mockReset();
  });

  it("repasse la vente avec son heure d'origine", async () => {
    await enqueue("create_sale_with_limit");
    const [{ createdAt }] = await getPendingMutations();
    rpc.mockResolvedValueOnce(SUSPENDED).mockResolvedValueOnce(OK);
    expect(await flushQueue()).toMatchObject({ synced: 1, failed: 0 });
    expect(rpc).toHaveBeenLastCalledWith(LATE, {
      p_rpc: "create_sale_with_limit", p_args: { p_sale_number: "V1" }, p_queued_at: createdAt });
  });

  it("garde une vente refusée, et l'enregistre une fois la facture réglée", async () => {
    await enqueue("create_credit_sale_atomic");
    rpc.mockResolvedValue(SUSPENDED);
    expect(await flushQueue()).toMatchObject({ synced: 0, failed: 1 });
    expect((await getFailedCount()).count).toBe(1);
    rpc.mockResolvedValue(OK);
    await retryFailedMutations();
    expect(await flushQueue()).toMatchObject({ synced: 1, failed: 0 });
  });

  it("ne détourne pas une autre erreur", async () => {
    await enqueue("create_sale_with_limit");
    rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "Stock insuffisant" } });
    await flushQueue();
    expect(names()).not.toContain(LATE);
  });
});
