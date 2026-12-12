import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const { toast, rpc } = vi.hoisted(() => ({
  toast: vi.fn(),
  rpc: vi.fn(async (fn: string) => {
    if (fn === "list_store_staff") return { data: { ok: true, staff: [] }, error: null };
    if (fn === "list_staff_action_log") return { data: { ok: true, entries: [] }, error: null };
    return { data: { ok: true }, error: null };
  }),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            order: () => Promise.resolve({
              data: [{ id: "store-1", name: "Caisse" }],
              error: null,
            }),
          }),
        }),
      }),
    }),
    rpc,
  },
}));

vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/contexts/DemoContext", () => ({
  useDemo: () => ({ isDemo: false, blockMutation: () => false }),
}));

import i18n from "@/i18n/config";
import { StaffLimitsPanel } from "@/components/users/StaffLimitsPanel";

describe("StaffLimitsPanel", () => {
  beforeEach(async () => {
    toast.mockClear();
    rpc.mockClear();
    await i18n.changeLanguage("fr");
  });

  it("shows the French screen and refuses a decimal ceiling before calling the server", async () => {
    render(
      <StaffLimitsPanel
        organizationId="org-1"
        users={[{ user_id: "user-1", owner_name: "Awa" }]}
      />,
    );
    expect(await screen.findByText("Rôles, PIN et plafonds")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("staff-ceiling"), { target: { value: "10.5" } });
    fireEvent.click(screen.getByTestId("staff-save-ceiling"));
    await waitFor(() => {
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({
        description: "Saisissez un montant entier, sans décimale.",
      }));
    });
    expect(rpc.mock.calls.some((call) => call[0] === "set_store_role_limit")).toBe(false);
  });

  it("shows the English screen", async () => {
    await i18n.changeLanguage("en");
    render(
      <StaffLimitsPanel
        organizationId="org-1"
        users={[{ user_id: "user-1", owner_name: "Awa" }]}
      />,
    );
    expect(await screen.findByText("Roles, PIN and ceilings")).toBeInTheDocument();
  });
});
