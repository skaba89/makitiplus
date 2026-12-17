-- R90-06 : paiements fractionnés (modèle « standard caisse » validé par le métier).
--
-- Une vente peut être réglée avec plusieurs moyens immédiats (espèces, Mobile
-- Money, carte). La vente garde payment_method = 'mixed' ; le détail est dans
-- sale_payments. Règles, vérifiées côté serveur :
--   * 2 à 4 lignes, moyens distincts, jamais 'credit' ni 'mixed' ;
--   * montants strictement positifs, au plus 2 décimales ;
--   * somme des lignes = montant reçu ; montant reçu - total = monnaie ;
--   * la monnaie ne se rend qu'en espèces : elle ne dépasse pas la part espèces ;
--   * la référence Mobile Money est portée par sa ligne, pas par la vente.
-- Le crédit client n'entre pas dans une vente fractionnée (décision métier).
-- Les ventes à un seul moyen et la file hors ligne existante sont inchangées :
-- p_payments est facultatif et vaut NULL pour elles.

CREATE TABLE IF NOT EXISTS public.sale_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id uuid NOT NULL REFERENCES public.sales(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  store_id uuid REFERENCES public.stores(id),
  position smallint NOT NULL CHECK (position BETWEEN 1 AND 4),
  method public.payment_method NOT NULL CHECK (method::text NOT IN ('credit', 'mixed')),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  reference text CHECK (reference IS NULL OR char_length(reference) BETWEEN 1 AND 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sale_id, position),
  UNIQUE (sale_id, method)
);

CREATE INDEX IF NOT EXISTS sale_payments_org_idx ON public.sale_payments (organization_id, created_at);

ALTER TABLE public.sale_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_payments FORCE ROW LEVEL SECURITY;

-- Lecture : même visibilité que la vente parente (la sous-requête passe par
-- la RLS de public.sales), et jamais hors de l'organisation de l'utilisateur.
DROP POLICY IF EXISTS sale_payments_select_with_sale ON public.sale_payments;
CREATE POLICY sale_payments_select_with_sale ON public.sale_payments
  FOR SELECT TO authenticated
  USING (
    (organization_id = public.get_user_organization_id() OR public.is_super_admin())
    AND EXISTS (SELECT 1 FROM public.sales s WHERE s.id = sale_payments.sale_id)
  );

-- Écriture uniquement par la RPC de vente (SECURITY DEFINER).
REVOKE ALL ON TABLE public.sale_payments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.sale_payments TO authenticated;

-- Forme canonique des lignes de paiement : contrôle et normalisation.
-- Lève 22023 sur toute règle métier non respectée.
CREATE OR REPLACE FUNCTION public.normalize_split_payments(
  p_payments jsonb,
  p_total_amount numeric,
  p_amount_paid numeric,
  p_change_amount numeric
)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_line jsonb;
  v_method text;
  v_amount numeric;
  v_reference text;
  v_out jsonb := '[]'::jsonb;
  v_seen text[] := ARRAY[]::text[];
  v_sum numeric := 0;
  v_cash numeric := 0;
  v_position integer := 0;
BEGIN
  IF jsonb_typeof(p_payments) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_payments) < 2 OR jsonb_array_length(p_payments) > 4 THEN
    RAISE EXCEPTION 'Un paiement fractionné compte de 2 à 4 moyens' USING ERRCODE = '22023';
  END IF;
  IF p_total_amount IS NULL OR p_total_amount <= 0 THEN
    RAISE EXCEPTION 'Montant total positif requis' USING ERRCODE = '22023';
  END IF;

  FOR v_line IN SELECT value FROM jsonb_array_elements(p_payments)
  LOOP
    v_position := v_position + 1;
    IF jsonb_typeof(v_line) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'Ligne de paiement invalide' USING ERRCODE = '22023';
    END IF;
    v_method := v_line->>'method';
    IF v_method IS NULL OR v_method NOT IN ('cash', 'wave', 'orange_money', 'mtn_money', 'moov_money', 'mpesa', 'card') THEN
      RAISE EXCEPTION 'Moyen non autorisé dans un paiement fractionné' USING ERRCODE = '22023';
    END IF;
    IF v_method = ANY (v_seen) THEN
      RAISE EXCEPTION 'Chaque moyen ne peut apparaître qu''une fois' USING ERRCODE = '22023';
    END IF;
    v_seen := v_seen || v_method;

    IF jsonb_typeof(v_line->'amount') IS DISTINCT FROM 'number' THEN
      RAISE EXCEPTION 'Montant de paiement invalide' USING ERRCODE = '22023';
    END IF;
    v_amount := (v_line->>'amount')::numeric;
    IF v_amount <= 0 OR v_amount > 100000000 OR v_amount <> round(v_amount, 2) THEN
      RAISE EXCEPTION 'Montant de paiement invalide' USING ERRCODE = '22023';
    END IF;

    v_reference := NULLIF(btrim(COALESCE(v_line->>'reference', '')), '');
    IF v_reference IS NOT NULL THEN
      IF v_method NOT IN ('wave', 'orange_money', 'mtn_money', 'moov_money', 'mpesa') THEN
        RAISE EXCEPTION 'Référence réservée au Mobile Money' USING ERRCODE = '22023';
      END IF;
      IF char_length(v_reference) > 100 THEN
        RAISE EXCEPTION 'Référence trop longue' USING ERRCODE = '22023';
      END IF;
    END IF;

    v_sum := v_sum + v_amount;
    IF v_method = 'cash' THEN v_cash := v_amount; END IF;
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'position', v_position, 'method', v_method, 'amount', v_amount, 'reference', v_reference
    ));
  END LOOP;

  -- Tolérance d'un demi-centime : les montants viennent de nombres JavaScript.
  IF abs(v_sum - COALESCE(p_amount_paid, -1)) >= 0.005 THEN
    RAISE EXCEPTION 'La somme des paiements diffère du montant reçu' USING ERRCODE = '22023';
  END IF;
  IF v_sum + 0.005 < p_total_amount THEN
    RAISE EXCEPTION 'Paiement insuffisant' USING ERRCODE = '22023';
  END IF;
  IF p_change_amount IS NULL OR p_change_amount < 0
     OR abs((v_sum - p_total_amount) - p_change_amount) >= 0.005 THEN
    RAISE EXCEPTION 'Monnaie incohérente' USING ERRCODE = '22023';
  END IF;
  IF p_change_amount > v_cash + 0.005 THEN
    RAISE EXCEPTION 'La monnaie se rend uniquement en espèces' USING ERRCODE = '22023';
  END IF;

  RETURN v_out;
END;
$$;

REVOKE ALL ON FUNCTION public.normalize_split_payments(jsonb, numeric, numeric, numeric) FROM PUBLIC, anon, authenticated;

-- Nouvelle signature : p_payments en dernier, facultatif. L'ancienne est
-- supprimée pour éviter deux surcharges ambiguës pour PostgREST ; les appels
-- existants (en ligne ou rejoués depuis la file) restent valides.
DROP FUNCTION IF EXISTS public.create_sale_with_limit(
  TEXT, NUMERIC, NUMERIC, JSONB, NUMERIC, TEXT, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, NUMERIC, UUID, TEXT
);

CREATE OR REPLACE FUNCTION public.create_sale_with_limit(
  p_sale_number TEXT,
  p_subtotal NUMERIC,
  p_total_amount NUMERIC,
  p_items JSONB,
  p_tax_amount NUMERIC DEFAULT 0,
  p_payment_method TEXT DEFAULT 'cash',
  p_amount_paid NUMERIC DEFAULT 0,
  p_change_amount NUMERIC DEFAULT 0,
  p_customer_name TEXT DEFAULT NULL,
  p_customer_phone TEXT DEFAULT NULL,
  p_seller_name TEXT DEFAULT NULL,
  p_discount_amount NUMERIC DEFAULT 0,
  p_store_id UUID DEFAULT NULL,
  p_payment_reference TEXT DEFAULT NULL,
  p_payments JSONB DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_org_id UUID;
  v_user_id UUID;
  v_limit_ok BOOLEAN;
  v_plan_check JSONB;
  v_sale_id UUID;
  v_sale public.sales%ROWTYPE;
  v_payments JSONB;
  v_saved JSONB;
  v_requested JSONB;
BEGIN
  v_org_id := public.get_user_organization_id();
  v_user_id := auth.uid();
  IF v_org_id IS NULL THEN RAISE EXCEPTION 'Organisation introuvable'; END IF;
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Utilisateur non authentifié'; END IF;

  -- Un moyen 'mixed' exige le détail, et le détail exige 'mixed'.
  IF p_payments IS NOT NULL AND jsonb_typeof(p_payments) <> 'null' THEN
    IF p_payment_method IS DISTINCT FROM 'mixed' THEN
      RAISE EXCEPTION 'Le détail des paiements exige le moyen mixte' USING ERRCODE = '22023';
    END IF;
    IF NULLIF(btrim(COALESCE(p_payment_reference, '')), '') IS NOT NULL THEN
      RAISE EXCEPTION 'Les références se saisissent par ligne de paiement' USING ERRCODE = '22023';
    END IF;
    v_payments := public.normalize_split_payments(p_payments, p_total_amount, p_amount_paid, p_change_amount);
  ELSIF p_payment_method = 'mixed' THEN
    RAISE EXCEPTION 'Paiement mixte sans détail des moyens' USING ERRCODE = '22023';
  END IF;

  v_plan_check := public.check_plan_limit('sales_this_month');
  v_limit_ok := COALESCE((v_plan_check->>'allowed')::boolean, false);
  IF NOT v_limit_ok THEN
    RAISE EXCEPTION 'Limite de ventes mensuelles atteinte';
  END IF;

  -- create_full_sale garde toute l'idempotence existante (rejeu à l'identique
  -- par sale_number, conflit 23505 si un champ ou le panier diffère).
  v_sale_id := public.create_full_sale(
    v_user_id, v_org_id, p_sale_number, p_subtotal, p_total_amount, p_items,
    p_tax_amount, p_payment_method, p_amount_paid, p_change_amount,
    p_customer_name, p_customer_phone, p_seller_name, p_discount_amount, p_store_id,
    p_payment_reference
  );

  IF v_payments IS NULL THEN
    RETURN v_sale_id;
  END IF;

  -- Verrou de la vente : deux rejeux simultanés ne peuvent pas écrire deux fois
  -- le détail des paiements.
  SELECT * INTO v_sale FROM public.sales WHERE id = v_sale_id FOR UPDATE;

  SELECT COALESCE(jsonb_agg(jsonb_build_array(method::text, amount, reference) ORDER BY position), '[]'::jsonb)
    INTO v_saved
    FROM public.sale_payments WHERE sale_id = v_sale_id;

  IF jsonb_array_length(v_saved) > 0 THEN
    SELECT jsonb_agg(jsonb_build_array(e->>'method', (e->>'amount')::numeric(14,2), e->>'reference')
                     ORDER BY (e->>'position')::integer)
      INTO v_requested
      FROM jsonb_array_elements(v_payments) e;
    IF v_requested IS DISTINCT FROM v_saved THEN
      RAISE EXCEPTION 'Conflit de rejeu des paiements' USING ERRCODE = '23505';
    END IF;
    RETURN v_sale_id;
  END IF;

  INSERT INTO public.sale_payments (sale_id, organization_id, store_id, position, method, amount, reference)
  SELECT v_sale_id, v_sale.organization_id, v_sale.store_id, (e->>'position')::smallint,
         (e->>'method')::public.payment_method, (e->>'amount')::numeric, e->>'reference'
    FROM jsonb_array_elements(v_payments) e;

  RETURN v_sale_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_sale_with_limit(
  TEXT, NUMERIC, NUMERIC, JSONB, NUMERIC, TEXT, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, NUMERIC, UUID, TEXT, JSONB
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_sale_with_limit(
  TEXT, NUMERIC, NUMERIC, JSONB, NUMERIC, TEXT, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, NUMERIC, UUID, TEXT, JSONB
) TO authenticated;

-- Clôture de caisse : chaque vente mixte est répartie sur ses moyens. La part
-- espèces est nette de la monnaie rendue, si bien que la caisse attendue reste
-- juste. Pour les ventes à un seul moyen, le calcul est identique à avant.
CREATE OR REPLACE FUNCTION public.get_cash_closing_summary(p_session_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_session RECORD;
  v_org_id UUID;
  v_period_end TIMESTAMPTZ;
  v_sales JSONB;
  v_by_seller JSONB;
  v_expenses_cash NUMERIC := 0;
  v_expenses_total NUMERIC := 0;
  v_cash_refunds NUMERIC := 0;
  v_expected NUMERIC;
BEGIN
  SELECT * INTO v_session FROM public.cash_register_sessions WHERE id = p_session_id;
  IF v_session IS NULL THEN
    RAISE EXCEPTION 'Session de caisse introuvable';
  END IF;

  v_org_id := public.get_user_organization_id();
  IF NOT public.is_super_admin() AND v_session.organization_id <> v_org_id THEN
    RAISE EXCEPTION 'Session hors de votre organisation';
  END IF;

  IF NOT (
    public.is_super_admin()
    OR public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'manager'::app_role)
    OR public.has_role(auth.uid(), 'comptable'::app_role)
    OR v_session.opened_by = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Accès refusé à cette session';
  END IF;

  v_period_end := COALESCE(v_session.closed_at, now());

  WITH qualifying_sales AS (
    SELECT id, total_amount, payment_method, change_amount, user_id
    FROM public.sales
    WHERE organization_id = v_session.organization_id
      AND (v_session.store_id IS NULL OR store_id = v_session.store_id)
      AND (
        public.has_role(auth.uid(), 'admin'::app_role)
        OR public.has_role(auth.uid(), 'manager'::app_role)
        OR public.has_role(auth.uid(), 'comptable'::app_role)
        OR public.is_super_admin()
        OR user_id = v_session.opened_by
      )
      AND created_at >= v_session.opened_at
      AND created_at <= v_period_end
  ),
  tenders AS (
    SELECT qs.payment_method::text AS method, qs.total_amount AS amount
    FROM qualifying_sales qs
    WHERE qs.payment_method::text <> 'mixed'
    UNION ALL
    SELECT sp.method::text,
           sp.amount - CASE WHEN sp.method::text = 'cash' THEN COALESCE(qs.change_amount, 0) ELSE 0 END
    FROM qualifying_sales qs
    JOIN public.sale_payments sp ON sp.sale_id = qs.id AND sp.organization_id = v_session.organization_id
    WHERE qs.payment_method::text = 'mixed'
  )
  SELECT jsonb_build_object(
    'total_sales', COALESCE((SELECT SUM(total_amount) FROM qualifying_sales), 0),
    'cash_sales', COALESCE(SUM(t.amount) FILTER (WHERE t.method = 'cash'), 0),
    'wave_sales', COALESCE(SUM(t.amount) FILTER (WHERE t.method = 'wave'), 0),
    'orange_money_sales', COALESCE(SUM(t.amount) FILTER (WHERE t.method = 'orange_money'), 0),
    'mtn_money_sales', COALESCE(SUM(t.amount) FILTER (WHERE t.method = 'mtn_money'), 0),
    'moov_money_sales', COALESCE(SUM(t.amount) FILTER (WHERE t.method = 'moov_money'), 0),
    'mpesa_sales', COALESCE(SUM(t.amount) FILTER (WHERE t.method = 'mpesa'), 0),
    'card_sales', COALESCE(SUM(t.amount) FILTER (WHERE t.method = 'card'), 0),
    'credit_sales', COALESCE(SUM(t.amount) FILTER (WHERE t.method = 'credit'), 0),
    'mixed_sales', COALESCE((SELECT SUM(total_amount) FROM qualifying_sales WHERE payment_method::text = 'mixed'), 0),
    'transaction_count', (SELECT COUNT(*) FROM qualifying_sales),
    'products_sold', COALESCE((
      SELECT SUM(si.quantity) FROM public.sale_items si WHERE si.sale_id IN (SELECT id FROM qualifying_sales)
    ), 0)
  ) INTO v_sales
  FROM tenders t;

  IF public.has_role(auth.uid(), 'admin'::app_role)
     OR public.has_role(auth.uid(), 'manager'::app_role)
     OR public.has_role(auth.uid(), 'comptable'::app_role)
     OR public.is_super_admin() THEN
    SELECT jsonb_agg(jsonb_build_object('user_id', user_id, 'total', total, 'count', cnt))
    INTO v_by_seller
    FROM (
      SELECT user_id, SUM(total_amount) AS total, COUNT(*) AS cnt
      FROM public.sales
      WHERE organization_id = v_session.organization_id
        AND (v_session.store_id IS NULL OR store_id = v_session.store_id)
        AND created_at >= v_session.opened_at
        AND created_at <= v_period_end
      GROUP BY user_id
    ) s;
  END IF;

  SELECT COALESCE(SUM(amount), 0), COALESCE(SUM(amount) FILTER (WHERE payment_method = 'cash'), 0)
  INTO v_expenses_total, v_expenses_cash
  FROM public.expenses
  WHERE organization_id = v_session.organization_id
    AND (v_session.store_id IS NULL OR store_id = v_session.store_id)
    AND created_at >= v_session.opened_at
    AND created_at <= v_period_end;

  SELECT COALESCE(SUM(r.total_refund_minor), 0)
  INTO v_cash_refunds
  FROM public.sale_returns r
  WHERE r.organization_id = v_session.organization_id
    AND r.settlement = 'cash'
    AND (v_session.store_id IS NULL OR r.store_id = v_session.store_id)
    AND r.created_at >= v_session.opened_at
    AND r.created_at <= v_period_end
    AND (
      public.has_role(auth.uid(), 'admin'::app_role)
      OR public.has_role(auth.uid(), 'manager'::app_role)
      OR public.has_role(auth.uid(), 'comptable'::app_role)
      OR public.is_super_admin()
      OR r.user_id = v_session.opened_by
    );

  v_expected := v_session.opening_cash + COALESCE((v_sales->>'cash_sales')::numeric, 0) - v_expenses_cash - v_cash_refunds;

  RETURN jsonb_build_object(
    'session_id', v_session.id,
    'organization_id', v_session.organization_id,
    'store_id', v_session.store_id,
    'opened_by', v_session.opened_by,
    'closed_by', v_session.closed_by,
    'approved_by', v_session.approved_by,
    'status', v_session.status,
    'opened_at', v_session.opened_at,
    'closed_at', v_session.closed_at,
    'approved_at', v_session.approved_at,
    'opening_cash', v_session.opening_cash,
    'total_sales', v_sales->'total_sales',
    'cash_sales', v_sales->'cash_sales',
    'wave_sales', v_sales->'wave_sales',
    'orange_money_sales', v_sales->'orange_money_sales',
    'mtn_money_sales', v_sales->'mtn_money_sales',
    'moov_money_sales', v_sales->'moov_money_sales',
    'mpesa_sales', v_sales->'mpesa_sales',
    'card_sales', v_sales->'card_sales',
    'credit_sales', v_sales->'credit_sales',
    'mixed_sales', v_sales->'mixed_sales',
    'transaction_count', v_sales->'transaction_count',
    'products_sold', v_sales->'products_sold',
    'by_seller', v_by_seller,
    'cash_expenses', v_expenses_cash,
    'total_expenses', v_expenses_total,
    'cash_refunds', v_cash_refunds,
    'expected_cash', v_expected,
    'actual_cash', v_session.actual_cash,
    'cash_difference', v_session.cash_difference,
    'notes', v_session.notes,
    'manager_notes', v_session.manager_notes
  );
END;
$$;
