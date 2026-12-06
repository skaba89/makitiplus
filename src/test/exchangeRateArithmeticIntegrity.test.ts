import { describe, expect, it } from "vitest";
import { convertAmount } from "@/hooks/useExchangeRates";
describe("exchange-rate arithmetic integrity", () => {
  it("converts using positive finite rates", () => expect(convertAmount(100,"GNF","XOF",{GNF:10000,XOF:500})).toBe(5));
  it("rejects negative, zero and non-finite rates", () => {
    for (const bad of [-1,0,NaN,Infinity]) {
      expect(convertAmount(100,"GNF","XOF",{GNF:bad,XOF:500})).toBeNull();
      expect(convertAmount(100,"GNF","XOF",{GNF:10000,XOF:bad})).toBeNull();
    }
  });
  it("rejects non-finite amounts", () => expect(convertAmount(Infinity,"GNF","GNF",null)).toBeNull());
  it("rejects overflow", () => expect(convertAmount(Number.MAX_VALUE,"GNF","XOF",{GNF:1,XOF:2})).toBeNull());
  it("preserves same-currency amounts without a rate", () => expect(convertAmount(100,"GNF","GNF",null)).toBe(100));
});
