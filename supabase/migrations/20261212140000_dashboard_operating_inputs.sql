-- Dashboard operating inputs for the current organization.
-- Sums run in the database, so a PostgREST max-rows cap cannot truncate them.
-- Revenue is the recorded sale total. Tax is not read and is not recomputed.
-- The result is not net profit: gross margin and the operating result are
-- derived in the client from these integers, and only when every cost is known.

CREATE OR REPLACE FUNCTION public.get_dashboard_operating_inputs(
  p_month_start TIMESTAMPTZ,
  p_month_end TIMESTAMPTZ,
  p_expense_start DATE,
  p_expense_end DATE
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id UUID;
  v_revenue NUMERIC;
  v_known_cost NUMERIC;
  v_sales_without_lines BIGINT;
  v_items_missing_cost BIGINT;
  v_lines_missing BIGINT;
  v_operating_expenses NUMERIC;
  v_cash_out NUMERIC;
  v_expenses_missing BIGINT;
  v_cash_collected NUMERIC;
  v_credit_payments NUMERIC;
  v_receivables NUMERIC;
  v_sale_count BIGINT;
  v_expense_count BIGINT;
  v_change_exceeds BOOLEAN;
BEGIN
  IF p_month_start IS NULL OR p_month_end IS NULL
     OR p_expense_start IS NULL OR p_expense_end IS NULL
     OR p_month_end < p_month_start
     OR p_expense_end < p_expense_start THEN
    RAISE EXCEPTION 'Période invalide';
  END IF;

  v_org_id := public.get_user_organization_id();
  IF v_org_id IS NULL THEN
    RETURN jsonb_build_object(
      'status', 'ok',
      'revenue', 0,
      'knownCostOfGoodsSold', 0,
      'linesMissingCost', 0,
      'operatingExpenses', 0,
      'cashOutAmount', 0,
      'expensesMissingPaymentMethod', 0,
      'cashCollectedOnSales', 0,
      'creditPaymentsReceived', 0,
      'customerReceivables', 0,
      'saleCount', 0,
      'expenseCount', 0
    );
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.sales
    WHERE organization_id = v_org_id
      AND created_at >= p_month_start
      AND created_at <= p_month_end
      AND COALESCE(change_amount, 0) > amount_paid
  ) INTO v_change_exceeds;

  SELECT
    COALESCE(SUM(total_amount), 0),
    COUNT(*),
    COALESCE(SUM(amount_paid - COALESCE(change_amount, 0)), 0)
  INTO v_revenue, v_sale_count, v_cash_collected
  FROM public.sales
  WHERE organization_id = v_org_id
    AND created_at >= p_month_start
    AND created_at <= p_month_end;

  SELECT COALESCE(SUM(si.quantity * si.cost_price), 0)
  INTO v_known_cost
  FROM public.sale_items si
  JOIN public.sales s ON s.id = si.sale_id
  WHERE s.organization_id = v_org_id
    AND s.created_at >= p_month_start
    AND s.created_at <= p_month_end
    AND si.cost_price IS NOT NULL;

  SELECT COUNT(*)
  INTO v_items_missing_cost
  FROM public.sale_items si
  JOIN public.sales s ON s.id = si.sale_id
  WHERE s.organization_id = v_org_id
    AND s.created_at >= p_month_start
    AND s.created_at <= p_month_end
    AND si.cost_price IS NULL;

  SELECT COUNT(*)
  INTO v_sales_without_lines
  FROM public.sales s
  WHERE s.organization_id = v_org_id
    AND s.created_at >= p_month_start
    AND s.created_at <= p_month_end
    AND NOT EXISTS (
      SELECT 1 FROM public.sale_items si WHERE si.sale_id = s.id
    );

  v_lines_missing := v_items_missing_cost + v_sales_without_lines;

  SELECT
    COALESCE(SUM(amount), 0),
    COUNT(*),
    COALESCE(SUM(amount) FILTER (
      WHERE payment_method IN (
        'cash', 'wave', 'orange_money', 'mtn_money', 'moov_money', 'mpesa', 'card'
      )
    ), 0),
    COUNT(*) FILTER (
      WHERE payment_method IS NULL
         OR payment_method NOT IN (
           'cash', 'wave', 'orange_money', 'mtn_money', 'moov_money', 'mpesa', 'card', 'credit'
         )
    )
  INTO v_operating_expenses, v_expense_count, v_cash_out, v_expenses_missing
  FROM public.expenses
  WHERE organization_id = v_org_id
    AND expense_date >= p_expense_start
    AND expense_date <= p_expense_end;

  SELECT COALESCE(SUM(amount), 0)
  INTO v_credit_payments
  FROM public.customer_credits
  WHERE organization_id = v_org_id
    AND type = 'payment'
    AND created_at >= p_month_start
    AND created_at <= p_month_end;

  SELECT COALESCE(SUM(total_credit), 0)
  INTO v_receivables
  FROM public.customers
  WHERE organization_id = v_org_id
    AND total_credit > 0;

  IF v_change_exceeds
     OR v_revenue IS NULL OR v_revenue = 'NaN'::numeric OR v_revenue <> trunc(v_revenue) OR v_revenue < 0
     OR v_known_cost IS NULL OR v_known_cost = 'NaN'::numeric OR v_known_cost <> trunc(v_known_cost) OR v_known_cost < 0
     OR v_operating_expenses IS NULL OR v_operating_expenses = 'NaN'::numeric
        OR v_operating_expenses <> trunc(v_operating_expenses) OR v_operating_expenses < 0
     OR v_cash_out IS NULL OR v_cash_out = 'NaN'::numeric OR v_cash_out <> trunc(v_cash_out) OR v_cash_out < 0
     OR v_cash_collected IS NULL OR v_cash_collected = 'NaN'::numeric
        OR v_cash_collected <> trunc(v_cash_collected) OR v_cash_collected < 0
     OR v_credit_payments IS NULL OR v_credit_payments = 'NaN'::numeric
        OR v_credit_payments <> trunc(v_credit_payments) OR v_credit_payments < 0
     OR v_receivables IS NULL OR v_receivables = 'NaN'::numeric
        OR v_receivables <> trunc(v_receivables) OR v_receivables < 0
     OR v_cash_out > v_operating_expenses THEN
    RETURN jsonb_build_object('status', 'withheld');
  END IF;

  RETURN jsonb_build_object(
    'status', 'ok',
    'revenue', v_revenue,
    'knownCostOfGoodsSold', v_known_cost,
    'linesMissingCost', v_lines_missing,
    'operatingExpenses', v_operating_expenses,
    'cashOutAmount', v_cash_out,
    'expensesMissingPaymentMethod', v_expenses_missing,
    'cashCollectedOnSales', v_cash_collected,
    'creditPaymentsReceived', v_credit_payments,
    'customerReceivables', v_receivables,
    'saleCount', v_sale_count,
    'expenseCount', v_expense_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_dashboard_operating_inputs(TIMESTAMPTZ, TIMESTAMPTZ, DATE, DATE) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_dashboard_operating_inputs(TIMESTAMPTZ, TIMESTAMPTZ, DATE, DATE) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_dashboard_operating_inputs(TIMESTAMPTZ, TIMESTAMPTZ, DATE, DATE) TO authenticated;
