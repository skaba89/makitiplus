import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { LayoutDashboard, Wallet, Users } from "lucide-react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { DashboardNavigation, type DashboardMenuGroup } from "@/components/dashboard/DashboardNavigation";

const groups: DashboardMenuGroup[] = [
  { id: "overview", label: "Vue d’ensemble", items: [{ name: "Tableau de bord", href: "/dashboard", icon: LayoutDashboard }] },
  { id: "finance", label: "Finance", items: [{ name: "Rapports", href: "/dashboard/reports", icon: Wallet }] },
  { id: "team", label: "Équipe et boutiques", items: [{ name: "Utilisateurs", href: "/dashboard/users", icon: Users }] },
];

function renderNavigation(pathname = "/dashboard", search = "") {
  const onSearchChange = vi.fn();
  const onNavigate = vi.fn();
  function Harness() {
    const [value, setValue] = useState(search);
    return (
      <MemoryRouter>
        <DashboardNavigation
          groups={groups}
          pathname={pathname}
          search={value}
          onSearchChange={(next) => { onSearchChange(next); setValue(next); }}
          onNavigate={onNavigate}
          searchLabel="Rechercher dans le menu"
          searchPlaceholder="Rechercher un module"
          clearSearchLabel="Effacer la recherche"
          navLabel="Navigation principale"
          emptyLabel="Aucun module trouvé."
          expandLabel={(group) => `Afficher les modules de ${group}`}
          collapseLabel={(group) => `Masquer les modules de ${group}`}
        />
      </MemoryRouter>
    );
  }
  render(<Harness />);
  return { onSearchChange, onNavigate };
}

describe("dashboard navigation", () => {
  it("organizes links into collapsible categories and opens the active category", () => {
    renderNavigation("/dashboard/reports");
    expect(screen.getByRole("navigation", { name: "Navigation principale" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Rapports" })).toHaveAttribute("aria-current", "page");

    fireEvent.click(screen.getByRole("button", { name: "Masquer les modules de Finance" }));
    expect(screen.queryByRole("link", { name: "Rapports" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Afficher les modules de Finance" })).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(screen.getByRole("button", { name: "Afficher les modules de Finance" }));
    expect(screen.getByRole("link", { name: "Rapports" })).toBeVisible();
  });

  it("searches category headings without accents and expands matching modules", () => {
    renderNavigation("/dashboard");
    const search = screen.getByRole("searchbox", { name: "Rechercher dans le menu" });
    fireEvent.change(search, { target: { value: "equipe" } });

    expect(screen.getByRole("link", { name: "Utilisateurs" })).toBeVisible();
    expect(screen.queryByRole("link", { name: "Rapports" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Équipe et boutiques" })).toBeDisabled();
  });

  it("searches item names and offers an accessible clear action", () => {
    const { onSearchChange } = renderNavigation("/dashboard", "rapport");
    expect(screen.getByRole("link", { name: "Rapports" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Effacer la recherche" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Effacer la recherche" }));
    expect(onSearchChange).toHaveBeenCalledWith("");
  });

  it("announces the current route and closes the mobile drawer after navigation", () => {
    const { onNavigate } = renderNavigation("/dashboard/users");
    fireEvent.click(screen.getByRole("link", { name: "Utilisateurs" }));
    expect(onNavigate).toHaveBeenCalledOnce();
    expect(screen.getByRole("link", { name: "Utilisateurs" })).toHaveAttribute("aria-current", "page");
  });
});