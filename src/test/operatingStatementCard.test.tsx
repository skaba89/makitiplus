import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { OperatingStatementCard } from "@/components/dashboard/OperatingStatementCard";
import { buildOperatingStatement, type OperatingStatement } from "@/lib/dashboardOperatingStatement";
import fr from "@/i18n/locales/fr/dashboard.json";
import en from "@/i18n/locales/en/dashboard.json";

const sales = [
  { totalAmount: 10000, amountPaid: 12000, changeAmount: 2000, lines: [{ quantity: 2, costPrice: 3000 }] },
  { totalAmount: 5000, amountPaid: 0, changeAmount: 0, lines: [{ quantity: 1, costPrice: 2000 }] },
  { totalAmount: 4000, amountPaid: 4000, changeAmount: 0, lines: [{ quantity: 4, costPrice: 500 }] },
];
const expenses = [
  { amount: 3000, paymentMethod: "cash" },
  { amount: 700, paymentMethod: "orange_money" },
  { amount: 500, paymentMethod: "credit" },
];

function labelsFor(statement: OperatingStatement, locale: typeof fr) {
  const note = locale.operatingStatement.currencyNote.replace("{{currency}}", statement.currency);
  const costIncomplete = locale.operatingStatement.costIncomplete.replace(
    "{{count}}",
    String(statement.linesMissingCost),
  );
  const cashIncomplete = locale.operatingStatement.cashIncomplete.replace(
    "{{count}}",
    String(statement.expensesMissingPaymentMethod),
  );
  return {
    title: locale.operatingStatement.title,
    currencyNote: note,
    revenue: locale.operatingStatement.revenue,
    costOfGoodsSold: locale.operatingStatement.costOfGoodsSold,
    grossMargin: locale.operatingStatement.grossMargin,
    operatingExpenses: locale.operatingStatement.operatingExpenses,
    operatingResult: locale.operatingStatement.operatingResult,
    cashIn: locale.operatingStatement.cashIn,
    cashOut: locale.operatingStatement.cashOut,
    customerReceivables: locale.operatingStatement.customerReceivables,
    unavailable: locale.operatingStatement.unavailable,
    costIncomplete,
    cashIncomplete,
    withheld: locale.operatingStatement.withheld,
    formula: locale.operatingStatement.formula,
  };
}

function renderStatement(currency: "GNF" | "XOF", locale: typeof fr) {
  const statement = buildOperatingStatement({
    currency,
    sales,
    expenses,
    creditPayments: [1500],
    receivableBalances: [8000],
  });
  render(
    <OperatingStatementCard
      statement={statement}
      withheld={false}
      formatAmount={(amount) => String(amount)}
      labels={labelsFor(statement, locale)}
    />,
  );
  return statement;
}

describe("OperatingStatementCard", () => {
  it("shows the GNF fixture as separate integers", () => {
    renderStatement("GNF", fr);
    expect(screen.getByTestId("operating-currency")).toHaveTextContent("GNF");
    expect(screen.getByTestId("operating-revenue")).toHaveTextContent("19000");
    expect(screen.getByTestId("operating-cogs")).toHaveTextContent("10000");
    expect(screen.getByTestId("operating-gross-margin")).toHaveTextContent("9000");
    expect(screen.getByTestId("operating-expenses")).toHaveTextContent("4200");
    expect(screen.getByTestId("operating-result")).toHaveTextContent("4800");
    expect(screen.getByTestId("operating-cash-in")).toHaveTextContent("15500");
    expect(screen.getByTestId("operating-cash-out")).toHaveTextContent("3700");
    expect(screen.getByTestId("operating-receivables")).toHaveTextContent("8000");
    expect(screen.getAllByText(/Résultat d'exploitation/).length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(/bénéfice net|net profit|résultat net|net result/i);
  });

  it("shows the same integers in XOF", () => {
    renderStatement("XOF", en);
    expect(screen.getByTestId("operating-currency")).toHaveTextContent("XOF");
    expect(screen.getByTestId("operating-result")).toHaveTextContent("4800");
    expect(screen.getAllByText(/Operating result/).length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(/net profit|bénéfice net/i);
  });

  it("does not show a zero margin when cost is missing", () => {
    const statement = buildOperatingStatement({
      currency: "GNF",
      sales: [{ totalAmount: 10000, amountPaid: 10000, changeAmount: 0, lines: [{ quantity: 1, costPrice: null }] }],
      expenses: [],
      creditPayments: [],
      receivableBalances: [],
    });
    render(
      <OperatingStatementCard
        statement={statement}
        withheld={false}
        formatAmount={(amount) => String(amount)}
        labels={labelsFor(statement, fr)}
      />,
    );
    expect(screen.getByTestId("operating-revenue")).toHaveTextContent("10000");
    expect(screen.getByTestId("operating-cogs")).toHaveTextContent("—");
    expect(screen.getByTestId("operating-gross-margin")).toHaveTextContent("—");
    expect(screen.getByTestId("operating-result")).toHaveTextContent("—");
  });
});
