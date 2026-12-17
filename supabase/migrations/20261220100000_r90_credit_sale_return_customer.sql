-- R90-08 — un retour sur une vente à crédit était impossible.
-- create_credit_sale_atomic inscrit le client dans le journal de crédit
-- (customer_credits, type 'credit') sans renseigner sales.customer_id ;
-- create_sale_return exigeait ce champ et refusait donc tout retour d'une
-- vente à crédit (22023 « Client requis pour un remboursement de crédit »).
-- Constaté par la sonde PostgreSQL réelle scripts/test-sale-returns-real.mjs.
--
-- Correctif : la fonction est recréée à l'identique, sauf la résolution du
-- client, qui retombe sur l'écriture 'credit' de la vente quand
-- sales.customer_id est vide (un seul client distinct exigé). Aucune donnée
-- existante n'est modifiée ; les droits sont réappliqués à l'identique.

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
    -- R90-08: create_credit_sale_atomic records the customer in the credit
    -- ledger only (sales.customer_id stays NULL). Resolve it from the sale's
    -- 'credit' entry, and only when it names exactly one customer.
    IF v_customer_id IS NULL THEN
      SELECT CASE WHEN count(DISTINCT cc.customer_id) = 1 THEN (array_agg(cc.customer_id))[1] END
      INTO v_customer_id
      FROM public.customer_credits cc
      WHERE cc.sale_id = v_sale.id AND cc.organization_id = v_org AND cc.type = 'credit';
    END IF;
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
