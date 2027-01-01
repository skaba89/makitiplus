import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SUSPENSION_KEY } from "@/hooks/useSaasBilling";

const online = vi.hoisted(() => ({ value: false }));
const rpcMock = vi.fn();
const receiptRead = vi.fn();
const clearCart = vi.fn();
const enqueueMock = vi.fn().mockResolvedValue(undefined);

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...args: unknown[]) => {
      rpcMock(...args);
      return Promise.reject(new TypeError("Failed to fetch"));
    },
    from: () => ({
      select: () => ({ eq: () => ({ single: () => receiptRead() }) }),
    }),
  },
}));

vi.mock("@/lib/sentry", () => ({ reportError: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "test-user-id" },
    userRole: "admin",
    profile: { organization_id: "org-1", owner_name: "Test User" },
    loading: false,
  }),
}));
vi.mock("@/contexts/DemoContext", () => ({ useDemo: () => ({ blockMutation: () => false }) }));
vi.mock("@/contexts/CurrencyContext", () => ({
  useCurrency: () => ({
    currency: { symbol: "GNF", displaySymbol: "GNF", position: "after" },
    formatPrice: (p: number) => `${p} GNF`,
  }),
}));
vi.mock("@/contexts/BrandingContext", () => ({
  useBranding: () => ({ branding: { logoUrl: "", receiptTemplate: "default" } }),
}));
vi.mock("@/contexts/ThemeContext", () => ({
  useThemeSettings: () => ({ settings: null }),
}));
vi.mock("@/contexts/OfflineContext", () => ({ useOnlineStatus: () => ({ isOnline: online.value }) }));
vi.mock("@/contexts/StoreContext", () => ({
  useStore: () => ({
    currentStore: { id: "store-test-1", name: "Magasin Test" },
    stores: [{ id: "store-test-1", name: "Magasin Test" }],
    isLoading: false,
    setCurrentStore: vi.fn(),
    refreshStores: vi.fn(),
  }),
}));
vi.mock("@/hooks/useOrgTaxRate", () => ({ useOrgTaxRate: () => 0 }));
vi.mock("@/hooks/useOrgSelector", () => ({ useOrgSelector: () => ({ effectiveOrgId: "org-1" }) }));
vi.mock("@/hooks/useCurrency", () => ({ useCurrency: () => ({ currency: { symbol: "GNF", position: "after" } }) }));
vi.mock("@/contexts/POSCartContext", () => ({
  usePOSCartStore: (selector: (state: unknown) => unknown) => selector({ items: [{ product: { id: "p1", name: "Riz", price: 5000 }, quantity: 1 }], clearCart }),
  useCartTotal: () => 5000,
  useCartSubtotal: () => 5000,
  useCartDiscount: () => 0,
}));
vi.mock("@/lib/offlineQueue", () => ({
  enqueueRPCMutation: (...args: unknown[]) => enqueueMock(...args),
  enqueueMutation: vi.fn().mockResolvedValue(undefined),
  cacheData: vi.fn().mockResolvedValue(undefined),
  decrementLocalStock: vi.fn().mockResolvedValue(undefined),
  OFFLINE_STORES: { SALE_CACHE: "sale_cache" },
}));

// ─── Import AFTER mocks ─────────────────────────────────────
import { useOfflineSale } from "@/hooks/useOfflineSale";

async function sell(suspended: boolean | undefined) {
  const client = new QueryClient();
  if (suspended !== undefined) client.setQueryData([SUSPENSION_KEY, "test-user-id"], suspended);
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useOfflineSale(), { wrapper });
  let error: unknown = null;
  await act(async () => {
    error = await result.current.mutateAsync({ paymentMethod: "cash", amountPaid: 5000 }).then(() => null, (e) => e);
  });
  return error;
}

describe("Vente sans réseau d'un client suspendu", () => {
  beforeEach(() => {
    enqueueMock.mockClear();
    online.value = false;
  });

  it("est refusée avant d'entrer dans la file", async () => {
    expect(await sell(true)).toMatchObject({ message: expect.stringContaining("suspendu") });
    expect(enqueueMock).not.toHaveBeenCalled();
  });

  it.each([false, undefined])("reste possible sinon (%s)", async (suspended) => {
    expect(await sell(suspended)).toBeNull();
    expect(enqueueMock).toHaveBeenCalledTimes(1);
  });

  it("garde une vente déjà envoyée quand le réseau coupe", async () => {
    online.value = true;
    expect(await sell(true)).toBeNull();
    expect(enqueueMock).toHaveBeenCalledTimes(1);
  });
});
