import { describe, expect, it } from "vitest";
import { previewReturnRefund } from "@/lib/returnRefundPreview";
describe("historical refund allocation", () => {
  it("reconciles all partial returns", () => expect([0,1,2].reduce((sum,p) => sum + previewReturnRefund(100,3,p,1),0)).toBe(100));
  it("preserves full historical total", () => expect(previewReturnRefund(999,7,0,7)).toBe(999));
  it("supports safe large minor-unit amounts", () => expect(previewReturnRefund(Number.MAX_SAFE_INTEGER,3,0,3)).toBe(Number.MAX_SAFE_INTEGER));
  it.each([0,-1,1.5,4])("rejects invalid quantities %s", q => expect(() => previewReturnRefund(100,3,0,q)).toThrow());
});
