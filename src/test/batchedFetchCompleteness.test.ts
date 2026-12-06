import { describe, it, expect, vi, beforeEach } from "vitest";
const mocks = vi.hoisted(() => ({ range: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ select: () => ({ range: mocks.range }) }) },
}));
import { fetchAllRows } from "@/lib/batchedFetch";

describe("fetchAllRows completeness", () => {
  beforeEach(() => mocks.range.mockReset());
  it("continues after short pages caused by server limits", async () => {
    mocks.range.mockResolvedValueOnce({ data: [1,2], count: 5, error: null })
      .mockResolvedValueOnce({ data: [3,4], count: 5, error: null })
      .mockResolvedValueOnce({ data: [5], count: 5, error: null });
    expect(await fetchAllRows<number>("products", "*", { batchSize: 4 })).toEqual([1,2,3,4,5]);
    expect(mocks.range.mock.calls).toEqual([[0,3],[2,5],[4,7]]);
  });
  it("rejects a premature empty page", async () => {
    mocks.range.mockResolvedValueOnce({ data: [1], count: 2, error: null })
      .mockResolvedValueOnce({ data: [], count: 2, error: null });
    await expect(fetchAllRows("products")).rejects.toThrow("Pagination ended");
  });
  it("rejects unknown counts", async () => {
    mocks.range.mockResolvedValue({ data: [1], count: null, error: null });
    await expect(fetchAllRows("products")).rejects.toThrow("completeness");
  });
  it("accepts an empty verified result", async () => {
    mocks.range.mockResolvedValue({ data: [], count: 0, error: null });
    expect(await fetchAllRows("products")).toEqual([]);
  });
  it("rejects invalid batch sizes before querying", async () => {
    await expect(fetchAllRows("products", "*", { batchSize: 0 })).rejects.toThrow(RangeError);
    expect(mocks.range).not.toHaveBeenCalled();
  });
});
