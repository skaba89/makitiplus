import { describe, expect, it, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import "@/i18n/config";
import { getCurrencyByCode } from "@/utils/currencies";
import {
  DataTable, EmptyState, MoneyText, PageHeader, PaymentMethodBadge, StatCard, StatusBadge,
  formatMoney, formatMoneyParts, sortPaymentMethods, type DataTableColumn,
} from "@/components/shared";
import { applyHighContrast, readHighContrast, setHighContrast, CONTRAST_STORAGE_KEY } from "@/lib/contrastMode";

const GNF = getCurrencyByCode("GNF")!;
const NBSP = " ";

describe("formatMoneyParts", () => {
  it("formats GNF without decimals and keeps the currency separate", () => {
    const p = formatMoneyParts(1250000, GNF);
    expect(p.value).toBe(`1${NBSP}250${NBSP}000`);
    expect(p.symbol).toBe("GNF");
    expect(p.position).toBe("after");
    expect(p.sign).toBe("");
  });

  it("uses a true minus sign for negatives and an optional plus", () => {
    expect(formatMoneyParts(-2500, GNF).sign).toBe("−");
    expect(formatMoneyParts(2500, GNF, { showPlus: true }).sign).toBe("+");
    expect(formatMoneyParts(0, GNF, { showPlus: true }).sign).toBe("");
  });

  it("compacts large values (1,2 M) only above the threshold", () => {
    expect(formatMoney(1_250_000, GNF, { compact: true })).toBe(`1,3${NBSP}M${NBSP}GNF`);
    expect(formatMoney(987_000_000, GNF, { compact: true })).toBe(`987${NBSP}M${NBSP}GNF`);
    expect(formatMoney(2_400_000_000, GNF, { compact: true })).toBe(`2,4${NBSP}Md${NBSP}GNF`);
    expect(formatMoney(950_000, GNF, { compact: true })).toBe(`950${NBSP}000${NBSP}GNF`);
  });

  it("never renders NaN", () => {
    expect(formatMoney(Number.NaN, GNF)).toBe(`0${NBSP}GNF`);
  });
});

describe("MoneyText", () => {
  it("renders tabular figures with a muted currency", () => {
    render(<MoneyText amount={317500} currency={GNF} data-testid="m" />);
    const el = screen.getByTestId("m");
    expect(el).toHaveClass("tabular-nums");
    expect(el.textContent?.replace(/ /g, " ")).toBe("317 500GNF");
    expect(within(el).getByText("GNF")).toHaveClass("text-muted-foreground");
  });

  it("colours by sign in auto tone", () => {
    render(<MoneyText amount={-100} currency={GNF} tone="auto" data-testid="neg" />);
    expect(screen.getByTestId("neg")).toHaveClass("text-destructive");
  });
});

describe("payment methods", () => {
  it("orders methods for the Guinean market with credit last", () => {
    expect(sortPaymentMethods(["credit", "card", "wave", "mtn_money", "orange_money", "cash"]))
      .toEqual(["cash", "orange_money", "mtn_money", "wave", "card", "credit"]);
  });

  it("always shows a text label next to the colour mark", () => {
    render(<PaymentMethodBadge method="orange_money" />);
    expect(screen.getByText("Orange Money")).toBeInTheDocument();
    render(<PaymentMethodBadge method="unknown_method" />);
    expect(screen.getByText("Autre")).toBeInTheDocument();
  });
});

describe("StatusBadge, EmptyState, PageHeader", () => {
  it("renders the status text", () => {
    render(<StatusBadge tone="warning" dot>Stock bas</StatusBadge>);
    expect(screen.getByText("Stock bas")).toHaveClass("bg-warning-soft");
  });

  it("renders the empty state action", () => {
    render(<EmptyState title="Aucun client" description="Ajoutez vos premiers clients" action={<button>Ajouter</button>} />);
    expect(screen.getByText("Aucun client")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ajouter" })).toBeInTheDocument();
  });

  it("renders title, actions and breadcrumbs", () => {
    render(
      <MemoryRouter>
        <PageHeader title="Clients" actions={<button>Nouveau</button>} breadcrumbs={[{ label: "Accueil", to: "/" }, { label: "Clients" }]} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Clients" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Accueil" })).toHaveAttribute("href", "/");
    expect(screen.getByText("Clients", { selector: "[aria-current=page]" })).toBeInTheDocument();
  });
});

describe("StatCard", () => {
  it("announces the trend direction and treats inverse metrics correctly", () => {
    const { rerender } = render(<StatCard label="CA du jour" value="4 870 500" change={12.4} />);
    expect(screen.getByText(/en hausse de 12,4/)).toBeInTheDocument();
    rerender(<StatCard label="Dépenses" value="10" change={8} inverse />);
    expect(screen.getByText(/en hausse de 8/).parentElement).toHaveClass("text-destructive");
  });
});

type Row = { id: string; name: string; amount: number };
const rows: Row[] = [
  { id: "1", name: "Riz", amount: 285000 },
  { id: "2", name: "Sucre", amount: 12500 },
  { id: "3", name: "Huile", amount: 98000 },
];
const columns: DataTableColumn<Row>[] = [
  { id: "name", header: "Produit", cell: (r) => r.name, sortValue: (r) => r.name },
  { id: "amount", header: "Prix", cell: (r) => String(r.amount), sortValue: (r) => r.amount, align: "end" },
];
const bodyNames = () => screen.getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[0].textContent);

describe("DataTable", () => {
  it("sorts on header click and right-aligns numeric columns", () => {
    render(<DataTable data={rows} columns={columns} getRowId={(r) => r.id} />);
    const header = screen.getByRole("columnheader", { name: /Prix/ });
    expect(header).toHaveClass("text-right");
    fireEvent.click(within(header).getByRole("button"));
    expect(bodyNames()).toEqual(["Sucre", "Huile", "Riz"]);
    expect(header).toHaveAttribute("aria-sort", "ascending");
    fireEvent.click(within(header).getByRole("button"));
    expect(bodyNames()).toEqual(["Riz", "Huile", "Sucre"]);
  });

  it("filters locally and shows the empty state", () => {
    render(<DataTable data={rows} columns={columns} getRowId={(r) => r.id} searchText={(r) => r.name} />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "suc" } });
    expect(bodyNames()).toEqual(["Sucre"]);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzz" } });
    expect(screen.getByText("Aucun résultat")).toBeInTheDocument();
  });

  it("paginates locally", () => {
    render(<DataTable data={rows} columns={columns} getRowId={(r) => r.id} pageSize={2} />);
    expect(bodyNames()).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Page suivante" }));
    expect(bodyNames()).toEqual(["Huile"]);
  });
});

describe("high contrast mode", () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove("hc");
  });

  it("persists per device and toggles the .hc class", () => {
    expect(readHighContrast()).toBe(false);
    setHighContrast(true);
    expect(localStorage.getItem(CONTRAST_STORAGE_KEY)).toBe("1");
    expect(document.documentElement).toHaveClass("hc");
    setHighContrast(false);
    expect(readHighContrast()).toBe(false);
    expect(document.documentElement).not.toHaveClass("hc");
    applyHighContrast(true);
    expect(document.documentElement).toHaveClass("hc");
  });
});
