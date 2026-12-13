import { z } from "zod";

const count = z.number().int().nonnegative();
const stats = z.object({
  totalSales: z.number(),
  totalTransactions: count,
  totalExpenses: z.number(),
  expenseCount: count,
  totalDiscount: z.number(),
  totalCost: z.number(),
  grossMargin: z.number(),
  grossMarginPct: z.number(),
  paymentBreakdown: z.array(z.object({ method: z.string(), value: z.number() })),
  dailySales: z.array(z.object({
    date: z.string().refine((value) => Number.isFinite(Date.parse(value))),
    sales: z.number(),
    transactions: count,
  })),
  topProducts: z.array(z.object({ name: z.string(), quantity: z.number(), revenue: z.number() })),
});

// Supabase may wrap the single JSON result in a one-row array.
export function parseReportStats(data: unknown) {
  const result = stats.parse(Array.isArray(data) && data.length === 1 ? data[0] : data);
  return {
    ...result,
    salesLessExpenses: result.totalSales - result.totalExpenses,
    operatingResult: result.grossMargin - result.totalExpenses,
  };
}