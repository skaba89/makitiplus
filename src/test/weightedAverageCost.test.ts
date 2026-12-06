import { describe, expect, it } from "vitest";
import { previewWeightedAverageCost } from "@/lib/weightedAverageCost";

describe("weighted average cost preview (GNF)", () => {
  it("weights successive receipts by quantity", () => {
    const first = previewWeightedAverageCost(10, 10000, 5, 16000);
    expect(first).toBe(12000);
    expect(previewWeightedAverageCost(15, first, 5, 20000)).toBe(14000);
  });
  it("initializes empty stock at receipt cost", () => expect(previewWeightedAverageCost(0, 0, 3, 15000)).toBe(15000));
  it("supports fractional quantities", () => expect(previewWeightedAverageCost(1.5, 10000, 0.5, 20000)).toBe(12500));
  it("rejects invalid quantities and costs", () => {
    for (const args of [[-1, 1, 1, 1], [1, -1, 1, 1], [1, 1, 0, 1], [1, 1, 1, -1], [1, 1, NaN, 1], [Infinity, 1, 1, 1]]) {
      expect(() => previewWeightedAverageCost(args[0], args[1], args[2], args[3])).toThrow(RangeError);
    }
  });
  it("rejects overflow", () => expect(() => previewWeightedAverageCost(Number.MAX_VALUE, 2, 1, 1)).toThrow(RangeError));
});
