import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getCurrencyByCode } from "@/utils/currencies";
const mocks = vi.hoisted(() => ({ convert: vi.fn() }));
vi.mock("@/hooks/useCurrency", async () => {
  const { getCurrencyByCode } = await import("@/utils/currencies");
  return { useCurrency: () => ({ currency: getCurrencyByCode("GNF"), convert: mocks.convert, exchangeRates: null, exchangeRatesLoading: false }) };
});
import { useDisplayCurrency } from "@/hooks/useDisplayCurrency";
describe("display currency integrity", () => {
  beforeEach(() => { localStorage.clear(); mocks.convert.mockReset(); });
  it("ignores unsupported persisted currency", () => {
    localStorage.setItem("makitiplus_display_currency", "ZZZ");
    const { result } = renderHook(() => useDisplayCurrency());
    expect(result.current.displayCurrencyCode).toBe("GNF");
  });
  it("rejects unsupported selection", () => {
    const { result } = renderHook(() => useDisplayCurrency());
    act(() => result.current.setDisplayCurrency("ZZZ"));
    expect(result.current.displayCurrencyCode).toBe("GNF");
  });
  it("flags unavailable exchange rates for arbitrary source currencies", () => {
    mocks.convert.mockReturnValue(null);
    const { result } = renderHook(() => useDisplayCurrency());
    expect(result.current.formatFromCurrency(100, "XOF")).toContain("taux indisponible");
  });
  it("rejects non-finite converted values", () => {
    mocks.convert.mockReturnValue(Infinity);
    const { result } = renderHook(() => useDisplayCurrency());
    act(() => result.current.setDisplayCurrency("XOF"));
    expect(getCurrencyByCode("XOF")).toBeTruthy();
    expect(result.current.formatDisplayPrice(100)).toContain("taux indisponible");
  });
  it("does not need a rate for the same currency", () => {
    const { result } = renderHook(() => useDisplayCurrency());
    expect(result.current.formatFromCurrency(100, "GNF")).not.toContain("taux indisponible");
    expect(mocks.convert).not.toHaveBeenCalled();
  });
});
