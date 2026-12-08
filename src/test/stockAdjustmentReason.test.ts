import { describe, it, expect } from "vitest";
import { stockAdjustmentSchema } from "@/lib/schemas";
const base = { productId: "10000000-0000-4000-8000-000000000001", type: "restock", quantity: 3 };
describe("stock adjustment audit reason", () => {
  it.each(["", "   ", "\t\n"])("rejects blank reason %j", (reason) => {
    expect(stockAdjustmentSchema.safeParse({ ...base, reason }).success).toBe(false);
  });
  it("normalizes a valid reason", () => {
    expect(stockAdjustmentSchema.parse({ ...base, reason: "  Réception fournisseur  " }).reason).toBe("Réception fournisseur");
  });
});
