import { describe, expect, it } from "vitest";
import { validatePurchaseLines } from "@/lib/purchaseOrderValidation";
const item = {product_name:"Riz",quantity_ordered:10,unit_cost:1000,tax_rate:18,line_total:1};
describe("purchase order validation", () => {
  it("recalculates line totals and tax instead of trusting form totals", () => {
    const result = validatePurchaseLines([item]);
    expect(result.items[0].line_total).toBe(10000);
    expect(result.subtotal).toBe(10000);
    expect(result.taxAmount).toBe(1800);
    expect(result.total).toBe(11800);
  });
  it("rejects empty orders", () => expect(() => validatePurchaseLines([])).toThrow());
  it.each([{product_name:" "},{quantity_ordered:0},{quantity_ordered:1.5},{unit_cost:-1},{unit_cost:10.5},{unit_cost:Infinity},{tax_rate:101},{tax_rate:-1},{tax_rate:1.5}])("rejects invalid line %j", patch => {
    expect(() => validatePurchaseLines([item,{...item,...patch}])).toThrow();
  });
  it("rejects a tax amount that is not an integer", () => {
    expect(() => validatePurchaseLines([{product_name:"Riz",quantity_ordered:1,unit_cost:1,tax_rate:1,line_total:0}])).toThrow(/non entier/);
  });
});
