import { fireEvent, render, screen } from "@testing-library/react";
import { LayoutDashboard, ShoppingCart, Users, Wallet } from "lucide-react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { DashboardNavigation, type DashboardMenuGroup } from "@/components/dashboard/DashboardNavigation";
import CommandPalette from "@/components/dashboard/CommandPalette";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ userRole: "vendeur" }) }));

beforeAll(() => {
  // cmdk s'appuie sur ResizeObserver / scrollIntoView, absents de jsdom.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= () => {};
});

const groups: DashboardMenuGroup[] = [
  { id: "overview", label: "Vue d’ensemble", items: [{ name: "Tableau de bord", href: "/dashboard", icon: LayoutDashboard }] },
  { id: "sales", label: "Vendre", items: [{ name: "Point de vente", href: "/dashboard/pos", icon: ShoppingCart }] },
  { id: "insights", label: "Pilotage", items: [{ name: "Rapports", href: "/dashboard/reports", icon: Wallet }] },
];

const navProps = {
  search: "",
  onSearchChange: () => {},
  onNavigate: () => {},
  searchLabel: "Filtrer la navigation",
  searchPlaceholder: "Rechercher un module",
  clearSearchLabel: "Effacer la recherche",
  navLabel: "Navigation principale",
  emptyLabel: "Aucun module trouvé.",
  expandLabel: (group: string) => `Afficher les modules de ${group}`,
  collapseLabel: (group: string) => `Masquer les modules de ${group}`,
};

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname}</output>;
}

describe("app shell — sidebar rail", () => {
  it("keeps every link reachable with its accessible name in rail mode", () => {
    render(
      <MemoryRouter>
        <DashboardNavigation {...navProps} groups={groups} pathname="/dashboard/reports" collapsed />
      </MemoryRouter>,
    );
    for (const name of ["Tableau de bord", "Point de vente", "Rapports"]) {
      expect(screen.getByRole("link", { name })).toBeInTheDocument();
    }
    expect(screen.getByRole("link", { name: "Rapports" })).toHaveAttribute("aria-current", "page");
    // le libellé reste lu par les lecteurs d'écran, masqué visuellement sur desktop
    expect(screen.getByText("Rapports")).toHaveClass("lg:sr-only");
  });
});

describe("app shell — command palette", () => {
  const items = [
    { name: "Tableau de bord", href: "/dashboard", icon: LayoutDashboard, group: "overview" },
    { name: "Clients", href: "/dashboard/customers", icon: Users, group: "customers" },
    { name: "Rapports", href: "/dashboard/reports", icon: Wallet, group: "insights" },
  ];
  const paletteGroups = [
    { id: "overview", label: "Vue d’ensemble" },
    { id: "customers", label: "Clients" },
    { id: "insights", label: "Pilotage" },
  ];

  function renderPalette(canSell = true) {
    const onOpenChange = vi.fn();
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <Routes>
          <Route
            path="*"
            element={
              <>
                <CommandPalette open onOpenChange={onOpenChange} items={items} groups={paletteGroups} canSell={canSell} />
                <LocationProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    );
    return { onOpenChange };
  }

  it("lists only the pages it receives, grouped, with the sell action for cashier roles", () => {
    renderPalette();
    expect(screen.getByRole("dialog", { name: "shell.palette.title" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /shell.palette.newSale/ })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Rapports/ })).toBeInTheDocument();
  });

  it("hides the sell action for roles without cashier access", () => {
    renderPalette(false);
    expect(screen.queryByRole("option", { name: /shell.palette.newSale/ })).not.toBeInTheDocument();
  });

  it("filters without accents and navigates on selection", () => {
    const { onOpenChange } = renderPalette();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "rapport" } });
    expect(screen.queryByRole("option", { name: /Clients/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("option", { name: /Rapports/ }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(screen.getByTestId("location")).toHaveTextContent("/dashboard/reports");
  });
});
