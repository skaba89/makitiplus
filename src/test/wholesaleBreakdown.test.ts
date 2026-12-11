import { describe, expect, it } from "vitest";
import { wholesaleBreakdown } from "@/lib/wholesaleBreakdown";
describe("wholesale preview", () => {
  it("reconciles packages, units and total", () => expect(wholesaleBreakdown(10,24,180000)).toEqual({units:240,totalMinor:1800000,unitPriceMinor:7500}));
  it("rejects fractional quantities", () => expect(() => wholesaleBreakdown(1.5,24,180000)).toThrow());
  it("rejects total overflow", () => expect(() => wholesaleBreakdown(2,1,Number.MAX_SAFE_INTEGER)).toThrow());
  it("rejects zero pack size", () => expect(() => wholesaleBreakdown(2,0,100)).toThrow());
});
