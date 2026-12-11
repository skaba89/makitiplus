import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CommercialAlertsPanel } from "@/components/commercial-alerts/CommercialAlertsPanel";
import { evaluateCommercialAlerts } from "@/lib/commercialAlerts";
import { commercialAlertFixture } from "@/test/commercialAlertFixture";

describe("CommercialAlertsPanel", () => {
  const report = evaluateCommercialAlerts(commercialAlertFixture);

  it("shows the fixture alerts and keeps the AI path off", () => {
    render(<CommercialAlertsPanel report={report} rejectedCount={0} ai={{ enabled: false }} />);
    expect(screen.getByText("Marge catalogue négative")).toBeTruthy();
    expect(screen.getByText("Riz cassé : marge -300.")).toBeTruthy();
    expect(screen.getByText("Rupture de stock")).toBeTruthy();
    expect(screen.getByText("Huile : stock 0, seuil 5.")).toBeTruthy();
    expect(screen.getByText("Rotation stable · vendus 15 · stock 30")).toBeTruthy();
    expect(screen.queryByText("Rotation lente")).toBeNull();
    expect(screen.queryByText("Rotation rapide")).toBeNull();
    expect(screen.getByText("Tendance stable")).toBeTruthy();
    expect(screen.getByText(/Aucune passerelle n'est configurée/)).toBeTruthy();
    for (const label of ["Tendance des ventes : actif", "Marge négative : actif", "Risque de rupture : actif", "Rotation de stock : actif", "Suggestion de réapprovisionnement : actif"]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
  });

  it("does not acknowledge a reorder until the human confirmation is checked", () => {
    const onAcknowledgeReorder = vi.fn();
    render(<CommercialAlertsPanel report={report} rejectedCount={0} ai={{ enabled: false }} onAcknowledgeReorder={onAcknowledgeReorder} />);
    expect(onAcknowledgeReorder).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirmer la suggestion pour Huile" }));
    const confirm = screen.getByRole("button", { name: "Enregistrer la confirmation" });
    expect(confirm).toBeDisabled();
    fireEvent.click(confirm);
    expect(onAcknowledgeReorder).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox", { name: "Je confirme explicitement cette suggestion de quantité." }));
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer la confirmation" }));
    expect(onAcknowledgeReorder).toHaveBeenCalledTimes(1);
    expect(onAcknowledgeReorder.mock.calls[0][0]).toMatchObject({ productId: "huile", quantity: 5, createsPurchaseOrder: false });
    expect(screen.getByText("Confirmation enregistrée pour Huile. Aucun bon de commande n'a été créé.")).toBeTruthy();
  });
});
