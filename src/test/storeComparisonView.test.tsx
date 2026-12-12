import { describe, expect, it, afterEach, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import "@/i18n/config";
import i18n from "@/i18n/config";
import { StoreComparisonView } from "@/components/stores/StoreComparisonView";
import { compareAuthorizedStores } from "@/lib/storeComparison";

afterEach(async () => {
  await i18n.changeLanguage("fr");
});

const comparison = compareAuthorizedStores(
  [{ id: "store-kaloum", name: "Kaloum", currency: "GNF", isActive: true, isHeadquarters: true }],
  [{ storeId: "store-kaloum", amount: 1500 }, { storeId: null, amount: 20 }],
  [],
);

describe("Store comparison screen", () => {
  it("shows French figures and an empty period without inventing a store", () => {
    render(
      <StoreComparisonView
        screen={{ status: "ready", comparison }}
        period="month"
        onPeriodChange={() => {}}
        onRefresh={() => {}}
      />,
    );

    expect(screen.getByRole("heading", { name: "Comparaison des boutiques" })).toBeInTheDocument();
    expect(screen.getByTestId("boutique-sale-count")).toHaveTextContent("1 vente");
    expect(screen.getByText("Kaloum")).toBeInTheDocument();
    expect(screen.getByTestId("store-comparison-row")).toHaveAttribute("data-sales-total", "1500");
    expect(screen.getByTestId("unassigned-sales")).toHaveTextContent("20");
    expect(screen.queryByText("Hors périmètre")).not.toBeInTheDocument();
  });

  it("shows the French and English empty states", async () => {
    const { rerender } = render(
      <StoreComparisonView
        screen={{ status: "needs-org" }}
        period="month"
        onPeriodChange={() => {}}
        onRefresh={() => {}}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Choisissez une organisation pour afficher ses boutiques.");

    rerender(
      <StoreComparisonView
        screen={{ status: "ready", comparison: compareAuthorizedStores([], [], []) }}
        period="month"
        onPeriodChange={() => {}}
        onRefresh={() => {}}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Aucune boutique n'est visible pour cette organisation.");

    rerender(
      <StoreComparisonView
        screen={{ status: "error" }}
        period="month"
        onPeriodChange={() => {}}
        onRefresh={() => {}}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Le chargement a échoué. Actualisez pour afficher les chiffres.");
    expect(screen.queryByTestId("store-comparison-row")).not.toBeInTheDocument();

    await i18n.changeLanguage("en");
    rerender(
      <StoreComparisonView
        screen={{ status: "ready", comparison: compareAuthorizedStores(
          [{ id: "store-empty", name: "Madina", currency: "GNF", isActive: true, isHeadquarters: false }],
          [],
          [],
        ) }}
        period="month"
        onPeriodChange={() => {}}
        onRefresh={() => {}}
      />,
    );
    expect(screen.getByRole("heading", { name: "Store comparison" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("This period has no sales and no expenses. Each visible store is listed with a total of 0.");
    expect(screen.getByTestId("store-comparison-row")).toHaveAttribute("data-sales-total", "0");
    expect(screen.getByText("Madina")).toBeInTheDocument();
  });

  it("changes the period from the French control", () => {
    const onPeriodChange = vi.fn();
    render(
      <StoreComparisonView
        screen={{ status: "loading" }}
        period="month"
        onPeriodChange={onPeriodChange}
        onRefresh={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Aujourd'hui" }));
    expect(onPeriodChange).toHaveBeenCalledWith("today");
    expect(screen.getByRole("status")).toHaveTextContent("Chargement des chiffres…");
  });
});
