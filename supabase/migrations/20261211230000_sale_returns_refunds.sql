-- G08 / MKP-009 — retours liés à la vente d'origine.
-- Aucune donnée de commerce n'est écrite : tables, permission et RPC seulement.
-- Les montants sont des entiers (mineurs) calculés sur l'historique, jamais sur
-- un prix renvoyé par le client. Un rejeu du même client_request_id est sans
-- effet ; un contenu différent répond 23505. Les lignes de vente sont verrouillées
-- pour qu'un retour concurrent ne dépasse pas la quantité restante.

CREATE OR REPLACE FUNCTION public.allocate_historical_minor(
  p_total bigint,
  p_sold bigint,
  p_previous bigint,
  p_quantity bigint
)
RETURNS bigint
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
BEGIN
  IF p_total IS NULL OR p_sold IS NULL OR p_previous IS NULL OR p_quantity IS NULL
     OR p_total < 0 OR p_sold <= 0 OR p_previous < 0 OR p_quantity <= 0
     OR p_previous > p_sold OR p_quantity > (p_sold - p_previous) THEN
    RAISE EXCEPTION 'Invalid refund allocation' USING ERRCODE = '22023';
  END IF;
  RETURN (p_total * (p_previous + p_quantity) / p_sold) - (p_total * p_previous / p_sold);
END;
$$;

REVOKE ALL ON FUNCTION public.allocate_historical_minor(bigint, bigint, bigint, bigint) FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.sale_return_permission_overrides (
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  granted boolean NOT NULL,
  PRIMARY KEY (organization_id, role)
);

CREATE TABLE IF NOT EXISTS public.sale_returns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  store_id uuid REFERENCES public.stores(id),
  sale_id uuid NOT NULL REFERENCES public.sales(id),
  return_number text NOT NULL,
  client_request_id uuid NOT NULL,
  settlement text NOT NULL CHECK (settlement IN ('cash', 'customer_credit', 'tender')),
  payment_method text NOT NULL,
  total_refund_minor bigint NOT NULL CHECK (total_refund_minor >= 0),
  request_fingerprint jsonb NOT NULL,
  receipt jsonb NOT NULL,
  user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, client_request_id),
  UNIQUE (organization_id, return_number)
);

CREATE TABLE IF NOT EXISTS public.sale_return_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  return_id uuid NOT NULL REFERENCES public.sale_returns(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  sale_id uuid NOT NULL REFERENCES public.sales(id),
  sale_item_id uuid NOT NULL REFERENCES public.sale_items(id),
  product_id uuid REFERENCES public.products(id),
  product_name text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  refund_minor bigint NOT NULL CHECK (refund_minor >= 0),
  restock boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (return_id, sale_item_id)
);

CREATE INDEX IF NOT EXISTS idx_sale_returns_org_created ON public.sale_returns (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sale_return_lines_sale_item ON public.sale_return_lines (organization_id, sale_item_id);
CREATE INDEX IF NOT EXISTS idx_sale_return_lines_sale ON public.sale_return_lines (organization_id, sale_id);

-- Étend le journal de crédit sans réécrire les lignes existantes.
DO $$
DECLARE
  v_name text;
BEGIN
  FOR v_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'customer_credits'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%payment%'
      AND pg_get_constraintdef(con.oid) ILIKE '%credit%'
  LOOP
    EXECUTE format('ALTER TABLE public.customer_credits DROP CONSTRAINT %I', v_name);
  END LOOP;
END $$;

ALTER TABLE public.customer_credits
  ADD CONSTRAINT customer_credits_type_check
  CHECK (type IN ('credit', 'payment', 'refund'));

CREATE OR REPLACE FUNCTION public.has_sale_return_permission(p_organization_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    auth.uid() IS NOT NULL
    AND p_organization_id IS NOT NULL
    AND p_organization_id = public.get_user_organization_id()
    AND public.is_member_of_organization(p_organization_id)
    AND EXISTS (
      SELECT 1
      FROM public.user_roles ur
      WHERE ur.user_id = auth.uid()
        AND (
          EXISTS (
            SELECT 1
            FROM public.sale_return_permission_overrides o
            WHERE o.organization_id = p_organization_id
              AND o.role = ur.role
              AND o.granted
          )
          OR (
            NOT EXISTS (
              SELECT 1
              FROM public.sale_return_permission_overrides o
              WHERE o.organization_id = p_organization_id
                AND o.role = ur.role
            )
            AND ur.role IN ('super_admin', 'admin', 'manager')
          )
        )
    );
$$;

REVOKE ALL ON FUNCTION public.has_sale_return_permission(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_sale_return_permission(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_sale_return_permission(p_role public.app_role, p_granted boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org uuid;
  v_actor text;
BEGIN
  v_org := public.get_user_organization_id();
  IF auth.uid() IS NULL OR v_org IS NULL OR NOT public.is_member_of_organization(v_org) THEN
    RAISE EXCEPTION 'Accès refusé' USING ERRCODE = '42501';
  END IF;
  IF p_granted IS NULL OR NOT (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_role(auth.uid(), 'super_admin'::public.app_role)
  ) THEN
    RAISE EXCEPTION 'Permission sales.return réservée à un administrateur' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.sale_return_permission_overrides (organization_id, role, granted)
  VALUES (v_org, p_role, p_granted)
  ON CONFLICT (organization_id, role) DO UPDATE SET granted = EXCLUDED.granted;
  SELECT owner_name INTO v_actor FROM public.profiles WHERE user_id = auth.uid() LIMIT 1;
  INSERT INTO public.user_audit_log (actor_id, actor_name, action, details)
  VALUES (
    auth.uid(), v_actor, 'sale.return.permission',
    jsonb_build_object('organization_id', v_org, 'permission', 'sales.return', 'role', p_role, 'granted', p_granted)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.set_sale_return_permission(public.app_role, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_sale_return_permission(public.app_role, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.find_sale_for_return(p_sale_number text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org uuid;
  v_sale public.sales%ROWTYPE;
  v_lines jsonb;
BEGIN
  v_org := public.get_user_organization_id();
  IF auth.uid() IS NULL OR v_org IS NULL OR NOT public.is_member_of_organization(v_org) THEN
    RAISE EXCEPTION 'Accès refusé' USING ERRCODE = '42501';
  END IF;
  IF p_sale_number IS NULL OR btrim(p_sale_number) = '' THEN
    RAISE EXCEPTION 'Demande de retour invalide' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_sale
  FROM public.sales
  WHERE organization_id = v_org AND sale_number = btrim(p_sale_number);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Vente introuvable' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.has_sale_return_permission(v_org) THEN
    RAISE EXCEPTION 'Permission sales.return requise' USING ERRCODE = '42501';
  END IF;
  IF v_sale.total_amount IS NULL OR v_sale.total_amount < 0
     OR v_sale.total_amount <> trunc(v_sale.total_amount)
     OR EXISTS (
       SELECT 1 FROM public.sale_items i
       WHERE i.sale_id = v_sale.id AND i.organization_id = v_org
         AND (i.total_price IS NULL OR i.total_price < 0 OR i.total_price <> trunc(i.total_price) OR i.quantity <= 0)
     ) THEN
    RAISE EXCEPTION 'Montant historique non entier' USING ERRCODE = '22023';
  END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'sale_item_id', item.id,
    'product_id', item.product_id,
    'product_name', item.product_name,
    'sold', item.quantity,
    'total_minor', item.total_price::bigint,
    'returned', item.returned_qty,
    'remaining', item.quantity - item.returned_qty
  ) ORDER BY item.id), '[]'::jsonb)
  INTO v_lines
  FROM (
    SELECT i.id, i.product_id, i.product_name, i.quantity, i.total_price,
      COALESCE((
        SELECT SUM(l.quantity) FROM public.sale_return_lines l
        WHERE l.sale_item_id = i.id AND l.organization_id = v_org AND l.sale_id = v_sale.id
      ), 0)::integer AS returned_qty
    FROM public.sale_items i
    WHERE i.sale_id = v_sale.id AND i.organization_id = v_org
  ) item;
  RETURN jsonb_build_object(
    'sale_id', v_sale.id,
    'sale_number', v_sale.sale_number,
    'payment_method', v_sale.payment_method,
    'total_minor', v_sale.total_amount::bigint,
    'customer_id', v_sale.customer_id,
    'store_id', v_sale.store_id,
    'lines', v_lines
  );
END;
$$;

REVOKE ALL ON FUNCTION public.find_sale_for_return(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.find_sale_for_return(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_sale_returns(p_limit integer DEFAULT 20)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org uuid;
  v_limit integer;
BEGIN
  v_org := public.get_user_organization_id();
  IF auth.uid() IS NULL OR v_org IS NULL OR NOT public.is_member_of_organization(v_org) THEN
    RAISE EXCEPTION 'Accès refusé' USING ERRCODE = '42501';
  END IF;
  IF NOT public.has_sale_return_permission(v_org) THEN
    RAISE EXCEPTION 'Permission sales.return requise' USING ERRCODE = '42501';
  END IF;
  v_limit := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);
  RETURN COALESCE((
    SELECT jsonb_agg(r.receipt ORDER BY r.created_at DESC)
    FROM (
      SELECT receipt, created_at
      FROM public.sale_returns
      WHERE organization_id = v_org
      ORDER BY created_at DESC
      LIMIT v_limit
    ) r
  ), '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.list_sale_returns(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_sale_returns(integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.create_sale_return(
  p_sale_id uuid,
  p_client_request_id uuid,
  p_lines jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org uuid;
  v_actor text;
  v_sale public.sales%ROWTYPE;
  v_existing public.sale_returns%ROWTYPE;
  v_line jsonb;
  v_item_id uuid;
  v_qty_num numeric;
  v_restock boolean;
  v_seen uuid[] := '{}'::uuid[];
  v_requests jsonb := '[]'::jsonb;
  v_fingerprint jsonb;
  v_item record;
  v_weight bigint := 0;
  v_sale_total bigint;
  v_prev_weight bigint := 0;
  v_line_total bigint;
  v_net bigint;
  v_nets jsonb := '{}'::jsonb;
  v_prepared jsonb := '[]'::jsonb;
  v_already integer;
  v_qty integer;
  v_refund bigint;
  v_total bigint := 0;
  v_return_id uuid;
  v_return_number text;
  v_settlement text;
  v_method text;
  v_receipt jsonb;
  v_receipt_lines jsonb := '[]'::jsonb;
  v_created timestamptz;
  v_product_id uuid;
  v_prev_stock integer;
  v_customer_id uuid;
BEGIN
  v_org := public.get_user_organization_id();
  IF auth.uid() IS NULL OR v_org IS NULL OR NOT public.is_member_of_organization(v_org) THEN
    RAISE EXCEPTION 'Accès refusé' USING ERRCODE = '42501';
  END IF;
  IF p_sale_id IS NULL OR p_client_request_id IS NULL OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lines) = 0 THEN
    RAISE EXCEPTION 'Demande de retour invalide' USING ERRCODE = '22023';
  END IF;

  FOR v_line IN SELECT value FROM jsonb_array_elements(p_lines)
  LOOP
    BEGIN
      v_item_id := (v_line->>'sale_item_id')::uuid;
      v_qty_num := (v_line->>'quantity')::numeric;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'Demande de retour invalide' USING ERRCODE = '22023';
    END;
    IF v_qty_num IS NULL OR v_qty_num <> trunc(v_qty_num) OR v_qty_num <= 0 OR v_qty_num > 2147483647 THEN
      RAISE EXCEPTION 'Quantité de retour invalide' USING ERRCODE = '22023';
    END IF;
    IF v_line ? 'restock' AND jsonb_typeof(v_line->'restock') IS DISTINCT FROM 'boolean' THEN
      RAISE EXCEPTION 'Option de stock invalide' USING ERRCODE = '22023';
    END IF;
    IF v_item_id = ANY (v_seen) THEN
      RAISE EXCEPTION 'Ligne de vente en double' USING ERRCODE = '22023';
    END IF;
    v_seen := v_seen || v_item_id;
    v_restock := COALESCE((v_line->>'restock')::boolean, true);
    v_requests := v_requests || jsonb_build_array(jsonb_build_object(
      'sale_item_id', v_item_id, 'quantity', v_qty_num::integer, 'restock', v_restock
    ));
  END LOOP;

  SELECT COALESCE(jsonb_agg(jsonb_build_array(
    (elem->>'sale_item_id')::uuid, (elem->>'quantity')::integer, (elem->>'restock')::boolean
  ) ORDER BY elem->>'sale_item_id'), '[]'::jsonb)
  INTO v_fingerprint
  FROM jsonb_array_elements(v_requests) elem;
  v_fingerprint := jsonb_build_object('sale_id', p_sale_id, 'lines', v_fingerprint);

  SELECT * INTO v_sale
  FROM public.sales
  WHERE id = p_sale_id AND organization_id = v_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Vente introuvable' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.has_sale_return_permission(v_org) THEN
    RAISE EXCEPTION 'Permission sales.return requise' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_existing
  FROM public.sale_returns
  WHERE organization_id = v_org AND client_request_id = p_client_request_id
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.request_fingerprint = v_fingerprint THEN
      RETURN v_existing.receipt;
    END IF;
    RAISE EXCEPTION 'Conflit de rejeu de retour' USING ERRCODE = '23505';
  END IF;

  PERFORM 1 FROM public.sale_items
  WHERE sale_id = p_sale_id AND organization_id = v_org
  ORDER BY id
  FOR UPDATE;
  PERFORM 1 FROM public.sale_return_lines
  WHERE sale_id = p_sale_id AND organization_id = v_org
  ORDER BY id
  FOR UPDATE;

  IF v_sale.total_amount IS NULL OR v_sale.total_amount < 0
     OR v_sale.total_amount <> trunc(v_sale.total_amount)
     OR v_sale.total_amount > 9223372036854775807 THEN
    RAISE EXCEPTION 'Montant historique non entier' USING ERRCODE = '22023';
  END IF;
  v_sale_total := v_sale.total_amount::bigint;

  FOR v_item IN
    SELECT id, product_id, product_name, quantity, total_price
    FROM public.sale_items
    WHERE sale_id = p_sale_id AND organization_id = v_org
    ORDER BY id
  LOOP
    IF v_item.quantity <= 0 OR v_item.total_price IS NULL OR v_item.total_price < 0
       OR v_item.total_price <> trunc(v_item.total_price)
       OR v_item.total_price > 9223372036854775807 THEN
      RAISE EXCEPTION 'Montant historique non entier' USING ERRCODE = '22023';
    END IF;
    v_weight := v_weight + v_item.total_price::bigint;
  END LOOP;
  IF v_weight = 0 AND v_sale_total <> 0 THEN
    RAISE EXCEPTION 'Historique de vente incohérent' USING ERRCODE = '22023';
  END IF;

  v_prev_weight := 0;
  FOR v_item IN
    SELECT id, quantity, total_price
    FROM public.sale_items
    WHERE sale_id = p_sale_id AND organization_id = v_org
    ORDER BY id
  LOOP
    v_line_total := v_item.total_price::bigint;
    IF v_weight = v_sale_total OR v_line_total = 0 THEN
      v_net := v_line_total;
    ELSE
      v_net := public.allocate_historical_minor(v_sale_total, v_weight, v_prev_weight, v_line_total);
      v_prev_weight := v_prev_weight + v_line_total;
    END IF;
    v_nets := v_nets || jsonb_build_object(v_item.id::text, v_net);
  END LOOP;

  FOR v_line IN SELECT value FROM jsonb_array_elements(v_requests)
  LOOP
    v_item_id := (v_line->>'sale_item_id')::uuid;
    v_qty := (v_line->>'quantity')::integer;
    v_restock := (v_line->>'restock')::boolean;
    SELECT i.product_id, i.product_name, i.quantity
    INTO v_item
    FROM public.sale_items i
    WHERE i.id = v_item_id AND i.sale_id = p_sale_id AND i.organization_id = v_org;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Ligne hors de la vente' USING ERRCODE = '22023';
    END IF;
    SELECT COALESCE(SUM(quantity), 0)::integer INTO v_already
    FROM public.sale_return_lines
    WHERE sale_item_id = v_item_id AND organization_id = v_org AND sale_id = p_sale_id;
    IF v_qty > v_item.quantity - v_already THEN
      RAISE EXCEPTION 'Quantité retournée supérieure au maximum retournable' USING ERRCODE = '22023';
    END IF;
    v_net := (v_nets->>v_item_id::text)::bigint;
    v_refund := public.allocate_historical_minor(v_net, v_item.quantity::bigint, v_already::bigint, v_qty::bigint);
    v_total := v_total + v_refund;
    v_prepared := v_prepared || jsonb_build_array(jsonb_build_object(
      'sale_item_id', v_item_id,
      'product_id', v_item.product_id,
      'product_name', v_item.product_name,
      'quantity', v_qty,
      'refund_minor', v_refund,
      'restock', v_restock
    ));
  END LOOP;

  v_method := v_sale.payment_method::text;
  v_settlement := CASE v_method WHEN 'cash' THEN 'cash' WHEN 'credit' THEN 'customer_credit' ELSE 'tender' END;
  v_return_id := gen_random_uuid();
  v_created := now();
  v_return_number := 'RMB-' || to_char(v_created AT TIME ZONE 'UTC', 'YYMMDD') || '-' || upper(substr(replace(v_return_id::text, '-', ''), 1, 8));

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'sale_item_id', elem->>'sale_item_id',
    'product_name', elem->>'product_name',
    'quantity', (elem->>'quantity')::integer,
    'refund_minor', (elem->>'refund_minor')::bigint,
    'restock', (elem->>'restock')::boolean
  ) ORDER BY elem->>'sale_item_id'), '[]'::jsonb)
  INTO v_receipt_lines
  FROM jsonb_array_elements(v_prepared) elem;

  v_receipt := jsonb_build_object(
    'kind', 'refund',
    'return_id', v_return_id,
    'return_number', v_return_number,
    'sale_id', v_sale.id,
    'sale_number', v_sale.sale_number,
    'organization_id', v_org,
    'settlement', v_settlement,
    'payment_method', v_method,
    'total_minor', v_total,
    'lines', v_receipt_lines,
    'created_at', v_created
  );

  BEGIN
    INSERT INTO public.sale_returns (
      id, organization_id, store_id, sale_id, return_number, client_request_id,
      settlement, payment_method, total_refund_minor, request_fingerprint, receipt, user_id, created_at
    ) VALUES (
      v_return_id, v_org, v_sale.store_id, v_sale.id, v_return_number, p_client_request_id,
      v_settlement, v_method, v_total, v_fingerprint, v_receipt, auth.uid(), v_created
    );
  EXCEPTION WHEN unique_violation THEN
    SELECT * INTO v_existing
    FROM public.sale_returns
    WHERE organization_id = v_org AND client_request_id = p_client_request_id;
    IF FOUND AND v_existing.request_fingerprint = v_fingerprint THEN
      RETURN v_existing.receipt;
    END IF;
    RAISE EXCEPTION 'Conflit de rejeu de retour' USING ERRCODE = '23505';
  END;

  INSERT INTO public.sale_return_lines (
    return_id, organization_id, sale_id, sale_item_id, product_id, product_name, quantity, refund_minor, restock
  )
  SELECT v_return_id, v_org, v_sale.id, (elem->>'sale_item_id')::uuid, NULLIF(elem->>'product_id', '')::uuid,
    elem->>'product_name', (elem->>'quantity')::integer, (elem->>'refund_minor')::bigint, (elem->>'restock')::boolean
  FROM jsonb_array_elements(v_prepared) elem;

  FOR v_line IN
    SELECT value FROM jsonb_array_elements(v_prepared)
    WHERE (value->>'restock')::boolean
    ORDER BY value->>'product_id', value->>'sale_item_id'
  LOOP
    v_product_id := NULLIF(v_line->>'product_id', '')::uuid;
    v_qty := (v_line->>'quantity')::integer;
    IF v_product_id IS NULL THEN
      RAISE EXCEPTION 'Produit hors magasin pour réintégration' USING ERRCODE = '22023';
    END IF;
    SELECT stock_quantity INTO v_prev_stock
    FROM public.products
    WHERE id = v_product_id AND organization_id = v_org AND store_id IS NOT DISTINCT FROM v_sale.store_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Produit hors magasin pour réintégration' USING ERRCODE = '22023';
    END IF;
    UPDATE public.products
    SET stock_quantity = stock_quantity + v_qty, updated_at = now()
    WHERE id = v_product_id AND organization_id = v_org AND store_id IS NOT DISTINCT FROM v_sale.store_id;
    INSERT INTO public.stock_movements (
      user_id, product_id, type, quantity, previous_quantity, new_quantity, reason, reference_id, organization_id, store_id
    ) VALUES (
      auth.uid(), v_product_id, 'restock', v_qty, v_prev_stock, v_prev_stock + v_qty,
      'sale_return:' || v_return_number, v_sale.id, v_org, v_sale.store_id
    );
  END LOOP;

  IF v_settlement = 'customer_credit' AND v_total > 0 THEN
    v_customer_id := v_sale.customer_id;
    IF v_customer_id IS NULL THEN
      RAISE EXCEPTION 'Client requis pour un remboursement de crédit' USING ERRCODE = '22023';
    END IF;
    UPDATE public.customers
    SET total_credit = total_credit - v_total::numeric, updated_at = now()
    WHERE id = v_customer_id AND organization_id = v_org AND total_credit >= v_total::numeric;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Crédit client insuffisant pour ce remboursement' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.customer_credits (
      user_id, organization_id, customer_id, sale_id, amount, type, description
    ) VALUES (
      auth.uid(), v_org, v_customer_id, v_sale.id, v_total::numeric, 'refund', 'Remboursement ' || v_return_number
    );
  END IF;

  SELECT owner_name INTO v_actor FROM public.profiles WHERE user_id = auth.uid() LIMIT 1;
  INSERT INTO public.user_audit_log (actor_id, actor_name, action, details)
  VALUES (
    auth.uid(), v_actor, 'sale.return',
    jsonb_build_object(
      'organization_id', v_org,
      'sale_id', v_sale.id,
      'sale_number', v_sale.sale_number,
      'return_id', v_return_id,
      'return_number', v_return_number,
      'settlement', v_settlement,
      'total_refund_minor', v_total,
      'permission', 'sales.return',
      'lines', v_receipt_lines
    )
  );

  RETURN v_receipt;
END;
$$;

REVOKE ALL ON FUNCTION public.create_sale_return(uuid, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_sale_return(uuid, uuid, jsonb) TO authenticated;

ALTER TABLE public.sale_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_return_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_return_permission_overrides ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sale_returns_select_permission ON public.sale_returns;
CREATE POLICY sale_returns_select_permission ON public.sale_returns
  FOR SELECT TO authenticated
  USING (
    organization_id = public.get_user_organization_id()
    AND public.has_sale_return_permission(organization_id)
  );

DROP POLICY IF EXISTS sale_return_lines_select_permission ON public.sale_return_lines;
CREATE POLICY sale_return_lines_select_permission ON public.sale_return_lines
  FOR SELECT TO authenticated
  USING (
    organization_id = public.get_user_organization_id()
    AND public.has_sale_return_permission(organization_id)
  );

DROP POLICY IF EXISTS sale_return_permission_overrides_select ON public.sale_return_permission_overrides;
CREATE POLICY sale_return_permission_overrides_select ON public.sale_return_permission_overrides
  FOR SELECT TO authenticated
  USING (
    organization_id = public.get_user_organization_id()
    AND (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'super_admin'::public.app_role)
    )
  );

REVOKE ALL ON TABLE public.sale_returns FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.sale_return_lines FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.sale_return_permission_overrides FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.sale_returns TO authenticated;
GRANT SELECT ON TABLE public.sale_return_lines TO authenticated;
GRANT SELECT ON TABLE public.sale_return_permission_overrides TO authenticated;

-- La caisse attendue retire les remboursements espèces de la session.
-- Les ventes et les dépenses ne sont pas modifiées.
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
    SELECT id, total_amount, payment_method, user_id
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
  )
  SELECT jsonb_build_object(
    'total_sales', COALESCE(SUM(qs.total_amount), 0),
    'cash_sales', COALESCE(SUM(qs.total_amount) FILTER (WHERE qs.payment_method = 'cash'), 0),
    'wave_sales', COALESCE(SUM(qs.total_amount) FILTER (WHERE qs.payment_method = 'wave'), 0),
    'orange_money_sales', COALESCE(SUM(qs.total_amount) FILTER (WHERE qs.payment_method = 'orange_money'), 0),
    'mtn_money_sales', COALESCE(SUM(qs.total_amount) FILTER (WHERE qs.payment_method = 'mtn_money'), 0),
    'moov_money_sales', COALESCE(SUM(qs.total_amount) FILTER (WHERE qs.payment_method = 'moov_money'), 0),
    'mpesa_sales', COALESCE(SUM(qs.total_amount) FILTER (WHERE qs.payment_method = 'mpesa'), 0),
    'card_sales', COALESCE(SUM(qs.total_amount) FILTER (WHERE qs.payment_method = 'card'), 0),
    'credit_sales', COALESCE(SUM(qs.total_amount) FILTER (WHERE qs.payment_method = 'credit'), 0),
    'transaction_count', COUNT(qs.id),
    'products_sold', COALESCE((
      SELECT SUM(si.quantity) FROM public.sale_items si WHERE si.sale_id IN (SELECT id FROM qualifying_sales)
    ), 0)
  ) INTO v_sales
  FROM qualifying_sales qs;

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
