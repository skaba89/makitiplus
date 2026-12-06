import { describe, expect, it } from "vitest";
import { recommendReorder } from "@/lib/reorderRecommendation";
describe("reorder advisory", () => {
  it("covers lead time and safety stock", () => expect(recommendReorder(10, 5, 4, 3)).toBe(13));
  it("deducts confirmed incoming stock", () => expect(recommendReorder(10, 5, 4, 3, 10)).toBe(3));
  it("never recommends negative purchases", () => expect(recommendReorder(100, 5, 4, 3)).toBe(0));
  it("rounds upward to units", () => expect(recommendReorder(0, 1.1, 2, 0)).toBe(3));
  it("rejects invalid inputs", () => expect(() => recommendReorder(-1, 5, 4, 3)).toThrow(RangeError));
});
