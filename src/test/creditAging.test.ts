import { describe, expect, it } from "vitest";
import { creditAgingBucket } from "@/lib/creditAging";
describe("credit aging boundaries", () => {
  it.each([[-1,"current"],[0,"current"],[1,"1-30"],[30,"1-30"],[31,"31-60"],[60,"31-60"],[61,"61-90"],[90,"61-90"],[91,"90+"]] as const)("classifies %s", (days, expected) => expect(creditAgingBucket(days)).toBe(expected));
  it("rejects invalid days", () => { for (const n of [NaN, Infinity, 1.5]) expect(() => creditAgingBucket(n)).toThrow(RangeError); });
});
