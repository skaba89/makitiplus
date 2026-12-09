import { describe, expect, it } from "vitest";
import { validateReturnQuantities } from "@/lib/returnQuantity";
const lines = [{id:"a",sold:10,alreadyReturned:3}];
describe("return quantity validation", () => {
  it("accepts partial return", () => expect(validateReturnQuantities(lines,[{saleLineId:"a",quantity:2}])[0].remainingAfterReturn).toBe(5));
  it("accepts all remaining units", () => expect(validateReturnQuantities(lines,[{saleLineId:"a",quantity:7}])[0].remainingAfterReturn).toBe(0));
  it.each([0,-1,1.5,8,NaN])("rejects invalid quantity %s", quantity => expect(() => validateReturnQuantities(lines,[{saleLineId:"a",quantity}])).toThrow());
  it("rejects duplicate requests", () => expect(() => validateReturnQuantities(lines,[{saleLineId:"a",quantity:4},{saleLineId:"a",quantity:4}])).toThrow());
  it("rejects foreign line", () => expect(() => validateReturnQuantities(lines,[{saleLineId:"b",quantity:1}])).toThrow());
  it("rejects empty returns", () => expect(() => validateReturnQuantities(lines,[])).toThrow());
});
