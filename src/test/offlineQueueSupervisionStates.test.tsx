/**
 * MKP-UX45: a failed read of the consolidated supervision view must not look
 * like an organization whose devices have simply not reported. These tests
 * render the screen against the three real outcomes of that read: the view
 * is unavailable, the view is empty, and the view has a live store row.
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const EMPTY_FR = "Aucun appareil n'a encore publié pour cette organisation.";
const EMPTY_EN = "No device has reported yet for this organization.";
const UNAVAILABLE_FR = "Lecture de la vue de supervision consolidée impossible.";
const UNAVAILABLE_EN = "Unable to read the consolidated supervision view.";

const harness = vi.hoisted(() => {
  const i18n = { language: "fr" };
  const query: {
    mode: "ok" | "error" | "reject";
    data: unknown[] | null;
    message: string;
  } = { mode: "ok", data: [], message: "" };
  const calls: Array<{ view: string; columns: string; orgId: unknown }> = [];
  return { i18n, query, calls, org: "org-1", role: "manager", pending: [] as Promise<unknown>[] };
});

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from(view: string) {
      let columns = "";
      let orgId: unknown;
      const builder = {
        select(cols: string) {
          columns = cols;
          return builder;
        },
        eq(column: string, value: unknown) {
          if (column === "organization_id") orgId = value;
          return builder;
        },
        order() {
          harness.calls.push({ view, columns, orgId });
          if (harness.pending.length) return harness.pending.shift();
          if (harness.query.mode === "reject") {
            return Promise.reject(new Error(harness.query.message || "network down"));
          }
          if (harness.query.mode === "error") {
            return Promise.resolve({
              data: null,
              error: { message: harness.query.message || "view missing" },
            });
          }
          return Promise.resolve({ data: harness.query.data, error: null });
        },
      };
      return builder;
    },
  },
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "manager-1" },
    profile: { organization_id: "org-1" },
    userRole: harness.role,
  }),
}));

vi.mock("@/hooks/useOrgSelector", () => ({
  useOrgSelector: () => ({ effectiveOrgId: harness.org }),
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ i18n: harness.i18n, t: (key: string) => key }),
}));

vi.mock("@/components/dashboard/DashboardLayout", () => ({
  DashboardLayout: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

import OfflineQueueSupervision from "@/pages/OfflineQueueSupervision";

function liveRow() {
  const now = new Date().toISOString();
  return {
    store_id: "store-1",
    store_name: "Magasin Kaloum",
    devices_known: 2,
    devices_reporting_24h: 2,
    pending_mutations_total: 3,
    oldest_pending_mutation_at: now,
    last_report_at: now,
  };
}

function renderScreen() {
  return render(<OfflineQueueSupervision />);
}

beforeEach(() => {
  harness.i18n.language = "fr";
  harness.query.mode = "ok";
  harness.query.data = [];
  harness.query.message = "";
  harness.calls.length = 0;
  harness.org = "org-1";
  harness.role = "manager";
  harness.pending.length = 0;
});

describe("offline supervision distinguishes an unavailable view from an empty queue", () => {
  it("reads the tenant-scoped consolidated view for the selected organization", async () => {
    renderScreen();
    await screen.findByText(EMPTY_FR);
    expect(harness.calls[0]).toMatchObject({
      view: "offline_queue_supervision",
      orgId: "org-1",
    });
    expect(harness.calls[0].columns).toContain("pending_mutations_total");
    expect(harness.calls[0].columns).toContain("last_report_at");
  });

  it.each([
    ["error", "fr", UNAVAILABLE_FR, EMPTY_FR],
    ["reject", "fr", UNAVAILABLE_FR, EMPTY_FR],
    ["error", "en", UNAVAILABLE_EN, EMPTY_EN],
    ["reject", "en", UNAVAILABLE_EN, EMPTY_EN],
  ] as const)(
    "a %s read in %s shows the unavailable alert and not the empty-queue sentence",
    async (mode, language, unavailable, empty) => {
      harness.i18n.language = language;
      harness.query.mode = mode;
      harness.query.message = mode === "reject" ? "network down" : "relation offline_queue_supervision does not exist";
      renderScreen();

      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(unavailable);
      expect(screen.queryByText(empty)).not.toBeInTheDocument();
      expect(screen.queryByText(language === "fr" ? EMPTY_EN : EMPTY_FR)).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "CSV" })).toBeDisabled();
    }
  );

  it.each([
    ["fr", EMPTY_FR, UNAVAILABLE_FR],
    ["en", EMPTY_EN, UNAVAILABLE_EN],
  ] as const)(
    "a successful empty read in %s is an empty queue, not an outage",
    async (language, empty, unavailable) => {
      harness.i18n.language = language;
      harness.query.mode = "ok";
      harness.query.data = [];
      renderScreen();

      expect(await screen.findByText(empty)).toBeInTheDocument();
      expect(screen.queryByText(unavailable)).not.toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    }
  );

  it("treats a null successful payload as an empty queue", async () => {
    harness.query.data = null;
    renderScreen();
    expect(await screen.findByText(EMPTY_FR)).toBeInTheDocument();
    expect(screen.queryByText(UNAVAILABLE_FR)).not.toBeInTheDocument();
  });

  it("shows a live store row without the empty-queue sentence or the unavailable alert", async () => {
    harness.query.data = [liveRow()];
    renderScreen();

    expect(await screen.findByText("Magasin Kaloum")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText("2 / 2")).toBeInTheDocument();
    expect(screen.getByText("OK")).toBeInTheDocument();
    expect(screen.queryByText(EMPTY_FR)).not.toBeInTheDocument();
    expect(screen.queryByText(UNAVAILABLE_FR)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "CSV" })).toBeEnabled();
  });

  it("replaces an unavailable view with the empty-queue sentence after the view recovers empty", async () => {
    harness.query.mode = "error";
    renderScreen();
    expect(await screen.findByRole("alert")).toHaveTextContent(UNAVAILABLE_FR);

    harness.query.mode = "ok";
    harness.query.data = [];
    fireEvent.click(screen.getByRole("button", { name: "Actualiser" }));

    await waitFor(() => {
      expect(screen.getByText(EMPTY_FR)).toBeInTheDocument();
    });
    expect(screen.queryByText(UNAVAILABLE_FR)).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("replaces an empty queue with the unavailable alert when the next read fails", async () => {
    harness.query.mode = "ok";
    harness.query.data = [];
    renderScreen();
    expect(await screen.findByText(EMPTY_FR)).toBeInTheDocument();

    harness.query.mode = "reject";
    harness.query.message = "network down";
    fireEvent.click(screen.getByRole("button", { name: "Actualiser" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(UNAVAILABLE_FR);
    });
    expect(screen.queryByText(EMPTY_FR)).not.toBeInTheDocument();
  });

  it("replaces an unavailable view with the reported store when the next read succeeds", async () => {
    harness.query.mode = "error";
    renderScreen();
    expect(await screen.findByRole("alert")).toHaveTextContent(UNAVAILABLE_FR);

    harness.query.mode = "ok";
    harness.query.data = [liveRow()];
    fireEvent.click(screen.getByRole("button", { name: "Actualiser" }));

    expect(await screen.findByText("Magasin Kaloum")).toBeInTheDocument();
    expect(screen.queryByText(UNAVAILABLE_FR)).not.toBeInTheDocument();
    expect(screen.queryByText(EMPTY_FR)).not.toBeInTheDocument();
  });
});

describe("supervision scope changes", () => {
  it("removes old rows and CSV immediately and ignores a late refresh", async () => {
    harness.query.data = [liveRow()];
    const view = renderScreen();
    await screen.findByText("Magasin Kaloum");
    let finish!: (value: unknown) => void;
    let next!: (value: unknown) => void;
    harness.pending.push(new Promise(resolve => { finish = resolve; }),
      new Promise(resolve => { next = resolve; }));
    fireEvent.click(screen.getByRole("button", { name: /Actualiser/ }));
    harness.org = "org-2";
    view.rerender(<OfflineQueueSupervision />);
    expect(screen.queryByText("Magasin Kaloum")).toBeNull();
    expect(screen.queryByText(EMPTY_FR)).toBeNull();
    expect(screen.getByRole("button", { name: /CSV/ })).toBeDisabled();
    await act(async () => next({ data: [], error: null }));
    await screen.findByText(EMPTY_FR);
    await act(async () => finish({ data: [liveRow()], error: null }));
    expect(screen.queryByText("Magasin Kaloum")).toBeNull();
    expect(screen.getByRole("button", { name: /CSV/ })).toBeDisabled();
  });

  it("does not start a read for a seller", () => {
    harness.role = "vendeur";
    renderScreen();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(harness.calls).toHaveLength(0);
  });
});
