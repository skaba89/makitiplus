import { describe, expect, it } from "vitest";
import { recommendReorder } from "@/lib/reorderRecommendation";
describe("reorder advisory", () => {
  it("covers lead time and safety stock", () => expect(recommendReorder(10, 5, 4, 3)).toBe(13));
  it("deducts confirmed incoming stock", () => expect(recommendReorder(10, 5, 4, 3, 10)).toBe(3));
  it("never recommends negative purchases", () => expect(recommendReorder(100, 5, 4, 3)).toBe(0));
  it("rounds upward to units", () => expect(recommendReorder(0, 1.1, 2, 0)).toBe(3));
  it("rejects invalid inputs", () => expect(() => recommendReorder(-1, 5, 4, 3)).toThrow(RangeError));
  it("does not order an extra unit at decimal boundaries", () => {
    expect(recommendReorder(0.3, 0.1, 3, 0)).toBe(0);
    expect(recommendReorder(0, 1.1, 100, 0)).toBe(110);
    expect(recommendReorder(0, 0.1, 2, 0.1, 0.3)).toBe(0);
  });
  it("preserves genuine fractional shortages, including exponential notation", () => {
    expect(recommendReorder(0, 1, 1, 1e-16)).toBe(2);
    expect(recommendReorder(0, 1e-7, 1e7, 0)).toBe(1);
    expect(recommendReorder(2, 2.5, 1.2, 0, 0.1)).toBe(1);
  });
  it("rejects unsafe inputs and results", () => {
    expect(() => recommendReorder(Infinity, 1, 1, 0)).toThrow(RangeError);
    expect(() => recommendReorder(0, Number.MAX_SAFE_INTEGER, 1, 0.1)).toThrow(RangeError);
  });
});
