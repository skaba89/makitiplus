import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OfflineSalesQueue from "@/pages/OfflineSalesQueue";

const state = vi.hoisted(() => ({
  userId: "u1", orgId: "o1", role: "manager", language: "fr", read: vi.fn(),
}));

vi.mock("@/components/dashboard/DashboardLayout", () => ({
  DashboardLayout: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: state.userId }, userRole: state.role }),
}));
vi.mock("@/hooks/useOrgSelector", () => ({ useOrgSelector: () => ({ effectiveOrgId: state.orgId }) }));
vi.mock("@/contexts/OfflineContext", () => ({ useOnlineStatus: () => ({ isOnline: true }) }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { language: state.language } }) }));
vi.mock("@/lib/offlineQueue", () => ({
  getPendingMutations: state.read, isStockConflict: () => false, rearmOneFailedMutation: vi.fn(),
}));

function sale(number: string) {
  return {
    id: number, userId: state.userId, organizationId: state.orgId, operation: "RPC",
    rpcName: "create_sale_with_limit", data: { p_sale_number: number },
    status: "pending", createdAt: new Date().toISOString(),
  };
}

function deferredRead() {
  let resolve!: (sales: ReturnType<typeof sale>[]) => void;
  state.read.mockReturnValueOnce(new Promise((done) => { resolve = done; }));
  return resolve;
}

describe("Local sales queue reads", () => {
  beforeEach(() => {
    Object.assign(state, { userId: "u1", orgId: "o1", role: "manager", language: "fr" });
    state.read.mockReset();
  });

  it("only reports an empty queue after a successful read", async () => {
    const finish = deferredRead();
    render(<OfflineSalesQueue />);
    expect(screen.getByRole("status")).toHaveTextContent("Lecture");
    expect(screen.queryByText(/Aucune vente/)).toBeNull();
    await act(async () => finish([]));
    expect(screen.getByText(/Aucune vente/)).toBeVisible();
  });

  it("hides stale entries on failure and recovers after manual refresh", async () => {
    state.language = "en";
    state.read.mockResolvedValueOnce([sale("A")]).mockRejectedValueOnce(new Error("storage")).mockResolvedValueOnce([]);
    render(<OfflineSalesQueue />);
    expect(await screen.findByText("A")).toBeVisible();
    fireEvent.click(screen.getByText("Refresh"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Do not clear browser data");
    expect(screen.queryByText("A")).toBeNull();
    expect(screen.queryByText(/No pending sales|Local queue \(0\)/)).toBeNull();
    expect(screen.getByText("CSV")).toBeDisabled();
    expect(screen.getByText("Synchronize all")).toBeDisabled();
    fireEvent.click(screen.getByText("Refresh"));
    expect(await screen.findByText(/No pending sales/)).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each(["userId", "orgId"] as const)("isolates pending reads when %s changes", async key => {
    const old = sale("A");
    state.read.mockResolvedValueOnce([old]);
    const finishOld = deferredRead();
    const finishNew = deferredRead();
    const view = render(<OfflineSalesQueue />);
    expect(await screen.findByText("A")).toBeVisible();
    fireEvent.click(screen.getByText("Actualiser"));
    state[key] = "other";
    view.rerender(<OfflineSalesQueue />);
    expect(screen.queryByText("A")).toBeNull();
    await act(async () => finishNew([old, sale("B")]));
    await act(async () => finishOld([old]));
    expect(screen.getByText("B")).toBeVisible();
    expect(screen.queryByText("A")).toBeNull();
  });

  it("ignores an older read that arrives after refresh", async () => {
    const finishOld = deferredRead();
    state.read.mockResolvedValueOnce([sale("B")]);
    render(<OfflineSalesQueue />);
    fireEvent.click(screen.getByText("Actualiser"));
    expect(await screen.findByText("B")).toBeVisible();
    await act(async () => finishOld([sale("A")]));
    expect(screen.getByText("B")).toBeVisible();
    expect(screen.queryByText("A")).toBeNull();
  });

  it("does not read storage for a restricted account", () => {
    state.role = "vendeur";
    render(<OfflineSalesQueue />);
    expect(screen.getByRole("alert")).toHaveTextContent("Accès restreint");
    expect(state.read).not.toHaveBeenCalled();
  });
});
