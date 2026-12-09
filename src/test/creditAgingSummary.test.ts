import { describe, expect, it } from "vitest";
import { summarizeCreditAging } from "@/lib/creditAgingSummary";
describe("credit aging totals", () => {
  it("reconciles all buckets and preserves missing due dates", () => {
    const result = summarizeCreditAging([
      {dueDate:"2026-12-10",outstandingMinor:100},
      {dueDate:"2026-12-01",outstandingMinor:200},
      {dueDate:"2026-08-01",outstandingMinor:300},
      {dueDate:null,outstandingMinor:400}
    ],"2026-12-09");
    expect(result).toEqual({total:1000,buckets:{current:100,"1-30":200,"31-60":0,"61-90":0,"90+":300,unknown:400}});
  });
  it.each([-1,1.5,NaN,Infinity])("rejects invalid amount %s", outstandingMinor => {
    expect(() => summarizeCreditAging([{dueDate:null,outstandingMinor}],"2026-12-09")).toThrow();
  });
  it("rejects overflow", () => expect(() => summarizeCreditAging([{dueDate:null,outstandingMinor:Number.MAX_SAFE_INTEGER},{dueDate:null,outstandingMinor:1}],"2026-12-09")).toThrow());
});
