import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BrandingProvider, useBranding } from "@/contexts/BrandingContext";
import { ThemeProvider } from "@/contexts/ThemeContext";

const state = vi.hoisted(() => ({
  user: "a", org: "alpha", store: "one",
  read: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: state.user ? { id: state.user } : null, profile: null }),
}));
vi.mock("@/hooks/useOrgSelector", () => ({ useOrgSelector: () => ({ effectiveOrgId: state.org }) }));
vi.mock("@/contexts/StoreContext", () => ({ useStoreId: () => state.store }));
vi.mock("@/lib/sentry", () => ({ reportError: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: (table: string) => ({
    select() { return this; },
    eq() { return this; },
    single: () => state.read(table),
    maybeSingle: () => state.read(table),
  }) },
}));

function Label() {
  const { branding } = useBranding();
  return <span>{branding.appName}|{branding.logoUrl}</span>;
}

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = () => (
    <QueryClientProvider client={client}>
      <BrandingProvider><ThemeProvider><Label /></ThemeProvider></BrandingProvider>
    </QueryClientProvider>
  );
  const view = render(tree());
  return () => view.rerender(tree());
}

const response = (name: string, table: string) => ({
  data: table === "organizations"
    ? { app_name: name, logo_url: "/" + name, font_family: name }
    : { store_name: name, favicon_url: "/" + name + ".png", primary_color: "90 40% 40%" },
  error: null,
});
beforeEach(() => {
  Object.assign(state, { user: "a", org: "alpha", store: "one" });
  state.read.mockReset();
  document.title = "Original";
});
afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute("style");
  document.head.querySelector("link[rel=icon]")?.remove();
});

describe("branding and store settings share the active account boundary", () => {
  it("clears the logo, title, icon and colors on logout even with a stale org selector", async () => {
    state.read.mockImplementation((table: string) => response("Alpha", table));
    const refresh = mount();
    await screen.findByText("Alpha|/Alpha");
    await waitFor(() => expect(document.title).toBe("Alpha — MakitiPlus"));
    expect(document.querySelector("link[rel=icon]")).toHaveAttribute("href", "/Alpha.png");
    state.user = "";
    refresh();
    expect(screen.getByText("MakitiPlus|")).toBeInTheDocument();
    expect(document.title).toBe("Original");
    expect(document.querySelector("link[rel=icon]")).toBeNull();
    expect(document.documentElement.style.getPropertyValue("--primary")).toBe("");
    expect(document.documentElement.style.fontFamily).not.toContain("Alpha");
  });

  it("ignores both late reads after a different organization becomes active", async () => {
    const complete: Array<() => void> = [];
    state.read.mockImplementation((table: string) => new Promise(resolve => {
      complete.push(() => resolve(response("Alpha", table)));
    }));
    const refresh = mount();
    await waitFor(() => expect(complete).toHaveLength(2));
    state.org = "beta";
    state.read.mockImplementation((table: string) => response("Beta", table));
    refresh();
    await screen.findByText("Beta|/Beta");
    await waitFor(() => expect(document.title).toBe("Beta — MakitiPlus"));
    await act(async () => { complete.forEach(finish => finish()); });
    expect(screen.getByText("Beta|/Beta")).toBeInTheDocument();
    expect(document.title).toBe("Beta — MakitiPlus");
    expect(document.querySelector("link[rel=icon]")).toHaveAttribute("href", "/Beta.png");
  });

  it.each(["user", "store"] as const)("resets on a %s switch when both reads fail", async key => {
    const icon = document.createElement("link");
    icon.rel = "icon";
    icon.href = "/original.png";
    document.head.append(icon);
    state.read.mockImplementation((table: string) => response("Alpha", table));
    const refresh = mount();
    await screen.findByText("Alpha|/Alpha");
    await waitFor(() => expect(document.title).toBe("Alpha — MakitiPlus"));
    state[key] = "second";
    state.read.mockResolvedValue({ data: null, error: { message: "offline" } });
    refresh();
    expect(screen.getByText("MakitiPlus|")).toBeInTheDocument();
    expect(icon).toHaveAttribute("href", "/original.png");
    await waitFor(() => expect(state.read).toHaveBeenCalledTimes(4));
    expect(document.title).toBe("Original");
  });
});
