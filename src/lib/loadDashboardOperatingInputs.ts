import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/batchedFetch";
import {
  mapExpenseRow,
  mapSaleRow,
  readIntegerAmount,
  totalsFromActivity,
  type OperatingTotals,
} from "@/lib/dashboardOperatingStatement";

export interface OperatingLoadOk {
  status: "ok";
  totals: OperatingTotals;
  saleCount: number;
  expenseCount: number;
}

export interface OperatingLoadWithheld {
  status: "withheld";
}

export type OperatingLoad = OperatingLoadOk | OperatingLoadWithheld;

interface LoadParams {
  monthStart: string;
  monthEnd: string;
  expenseStart: string;
  expenseEnd: string;
  organizationId: string | null;
  /** False for a super admin viewing a selected organization. */
  useCallerOrganization: boolean;
}

const RPC_NAME = "get_dashboard_operating_inputs";

function orgFilters(organizationId: string) {
  return [{ column: "organization_id", operator: "eq" as const, value: organizationId }];
}

function isMissingRpc(error: { code?: string; message?: string }): boolean {
  return error.code === "PGRST202" || (error.message ?? "").includes(RPC_NAME);
}

function totalsFromRpc(data: unknown): OperatingLoad {
  if (data == null || typeof data !== "object" || Array.isArray(data)) {
    throw new RangeError("Operating inputs are missing");
  }
  const record = data as Record<string, unknown>;
  if (record.status === "withheld") return { status: "withheld" };
  if (record.status !== "ok") throw new RangeError("Operating inputs are missing");
  if ("netProfit" in record || "net_profit" in record) {
    throw new RangeError("Operating inputs must not include net profit");
  }
  const totals: OperatingTotals = {
    revenue: readIntegerAmount(record.revenue, "Revenue"),
    knownCostOfGoodsSold: readIntegerAmount(record.knownCostOfGoodsSold, "Cost of goods sold"),
    linesMissingCost: readIntegerAmount(record.linesMissingCost, "Lines missing cost"),
    operatingExpenses: readIntegerAmount(record.operatingExpenses, "Operating expenses"),
    cashOutAmount: readIntegerAmount(record.cashOutAmount, "Cash out"),
    expensesMissingPaymentMethod: readIntegerAmount(
      record.expensesMissingPaymentMethod,
      "Expenses missing a payment method",
    ),
    cashCollectedOnSales: readIntegerAmount(record.cashCollectedOnSales, "Cash collected"),
    creditPaymentsReceived: readIntegerAmount(record.creditPaymentsReceived, "Credit payments"),
    customerReceivables: readIntegerAmount(record.customerReceivables, "Customer receivables"),
  };
  return {
    status: "ok",
    totals,
    saleCount: readIntegerAmount(record.saleCount, "Sale count"),
    expenseCount: readIntegerAmount(record.expenseCount, "Expense count"),
  };
}

async function loadFromPages(params: LoadParams & { organizationId: string }): Promise<OperatingLoadOk> {
  const { organizationId, monthStart, monthEnd, expenseStart, expenseEnd } = params;
  const scope = orgFilters(organizationId);
  const [sales, expenses, payments, receivables] = await Promise.all([
    fetchAllRows<{
      total_amount: unknown;
      amount_paid: unknown;
      change_amount: unknown;
      sale_items: unknown;
    }>("sales", "id, total_amount, amount_paid, change_amount, sale_items(quantity, cost_price)", {
      filters: [
        ...scope,
        { column: "created_at", operator: "gte", value: monthStart },
        { column: "created_at", operator: "lte", value: monthEnd },
      ],
      orderBy: { column: "id", ascending: true },
    }),
    fetchAllRows<{ amount: unknown; payment_method: unknown }>(
      "expenses",
      "id, amount, payment_method",
      {
        filters: [
          ...scope,
          { column: "expense_date", operator: "gte", value: expenseStart },
          { column: "expense_date", operator: "lte", value: expenseEnd },
        ],
        orderBy: { column: "id", ascending: true },
      },
    ),
    fetchAllRows<{ amount: unknown }>("customer_credits", "id, amount", {
      filters: [
        ...scope,
        { column: "type", operator: "eq", value: "payment" },
        { column: "created_at", operator: "gte", value: monthStart },
        { column: "created_at", operator: "lte", value: monthEnd },
      ],
      orderBy: { column: "id", ascending: true },
    }),
    fetchAllRows<{ total_credit: unknown }>("customers", "id, total_credit", {
      filters: [...scope, { column: "total_credit", operator: "gt", value: 0 }],
      orderBy: { column: "id", ascending: true },
    }),
  ]);

  return {
    status: "ok",
    totals: totalsFromActivity({
      sales: sales.map(mapSaleRow),
      expenses: expenses.map(mapExpenseRow),
      creditPayments: payments.map((row) => readIntegerAmount(row.amount, "Credit payment")),
      receivableBalances: receivables.map((row) =>
        readIntegerAmount(row.total_credit, "Customer receivable"),
      ),
    }),
    saleCount: sales.length,
    expenseCount: expenses.length,
  };
}

/**
 * Server sums when the caller is in their own organization. Otherwise, and
 * when that function is not deployed yet, every page is read. A single
 * PostgREST response is never treated as the whole month.
 */
export async function loadDashboardOperatingInputs(params: LoadParams): Promise<OperatingLoad> {
  if (params.useCallerOrganization) {
    const { data, error } = await supabase.rpc("get_dashboard_operating_inputs", {
      p_month_start: params.monthStart,
      p_month_end: params.monthEnd,
      p_expense_start: params.expenseStart,
      p_expense_end: params.expenseEnd,
    });
    if (!error) return totalsFromRpc(data);
    if (!isMissingRpc(error)) throw error;
  }
  if (!params.organizationId) {
    throw new RangeError("Organization is required to read every page");
  }
  return loadFromPages({ ...params, organizationId: params.organizationId });
}
