import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { paymentChartColor } from "@/components/shared/payment-methods";

describe("Sahel Pro — tableau de bord", () => {
  it("colore les séries de paiement avec les tokens --pay-*", () => {
    expect(paymentChartColor("orange_money")).toBe("hsl(var(--pay-orange))");
    expect(paymentChartColor("cash")).toBe("hsl(var(--pay-cash))");
    expect(paymentChartColor("inconnu")).toBe("hsl(var(--chart-muted))");
  });

  it("n'utilise plus de couleurs hexadécimales dans les graphiques des rapports", () => {
    const reports = fs.readFileSync(path.join(process.cwd(), "src/pages/Reports.tsx"), "utf-8");
    expect(reports).not.toMatch(/CHART_COLORS/);
    expect(reports).toMatch(/paymentChartColor\(entry\.method\)/);
  });
});
