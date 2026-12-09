import { describe, expect, it } from "vitest";
import { classifyCreditDueDate } from "@/lib/creditDueDate";
describe("credit due date", () => {
  it("does not mark today's or future debt overdue", () => {
    expect(classifyCreditDueDate("2026-12-09","2026-12-09")).toEqual({daysOverdue:0,bucket:"current"});
    expect(classifyCreditDueDate("2026-12-10","2026-12-09").bucket).toBe("current");
  });
  it("handles year and leap-day boundaries", () => {
    expect(classifyCreditDueDate("2025-12-31","2026-01-01").daysOverdue).toBe(1);
    expect(classifyCreditDueDate("2024-02-28","2024-03-01").daysOverdue).toBe(2);
  });
  it("handles 30/31 and 90/91 day thresholds", () => {
    expect(classifyCreditDueDate("2026-01-01","2026-01-31").bucket).toBe("1-30");
    expect(classifyCreditDueDate("2026-01-01","2026-02-01").bucket).toBe("31-60");
    expect(classifyCreditDueDate("2026-01-01","2026-04-01").bucket).toBe("61-90");
    expect(classifyCreditDueDate("2026-01-01","2026-04-02").bucket).toBe("90+");
  });
  it.each(["2026-02-30","2026-13-01","2026-1-01","invalid"])("rejects %s", date => {
    expect(() => classifyCreditDueDate(date,"2026-12-09")).toThrow(RangeError);
  });
});
