import { describe, expect, it } from "vitest";
import { inventoryVariance } from "@/lib/inventoryVariance";
describe("physical count preview", () => {
  it("allows zero count", () => expect(inventoryVariance(12,0)).toEqual({difference:-12,status:"shortage"}));
  it("classifies surplus", () => expect(inventoryVariance(2,5)).toEqual({difference:3,status:"surplus"}));
  it("classifies exact match", () => expect(inventoryVariance(5,5)).toEqual({difference:0,status:"matched"}));
  it.each([-1,1.5,Infinity,2147483648])("rejects %s", n => expect(() => inventoryVariance(2,n)).toThrow());
});
