import { describe, expect, it } from "vitest";
import { stockAdjustmentSchema } from "@/lib/schemas";
const base = { productId: "10000000-0000-4000-8000-000000000001", quantity: 0, reason: "Inventaire physique", previousQuantity: 5 };
describe("zero physical stock count", () => {
  it("accepts absolute count of zero", () => expect(stockAdjustmentSchema.safeParse({...base,type:"adjustment"}).success).toBe(true));
  it.each(["loss","restock"])("rejects zero %s", type => expect(stockAdjustmentSchema.safeParse({...base,type}).success).toBe(false));
  it("rejects a negative count", () => expect(stockAdjustmentSchema.safeParse({...base,type:"adjustment",quantity:-1}).success).toBe(false));
});
