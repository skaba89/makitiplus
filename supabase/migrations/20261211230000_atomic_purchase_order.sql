-- G05 — one transaction for a purchase order and its lines.
--
-- The client used to insert the header, then the lines. A failure on the
-- second request left a header with no lines. This function writes both in
-- one PL/pgSQL body. Any error, including a product outside the caller's
-- organization or store, raises and PostgreSQL rolls the statement back.
-- There is no compensating DELETE.
--
-- The organization is the caller's, never a client argument. The store,
-- supplier and products must belong to that organization, and the products
-- to that store. Quantities and amounts are integers. Totals are computed
-- here. The order number is allocated under a per-organization lock, and
-- (organization_id, idempotency_key) replays the same order.

ALTER TABLE public.purchase_orders
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

COMMENT ON COLUMN public.purchase_orders.idempotency_key IS
  'Client retry key. Unique per organization. NULL on orders created before G05.';

CREATE UNIQUE INDEX IF NOT EXISTS purchase_orders_org_idempotency_key
  ON public.purchase_orders (organization_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- Direct inserts can commit a header without lines. Authenticated clients
-- create orders only through create_purchase_order_atomic.
DROP POLICY IF EXISTS "po_insert_admin" ON public.purchase_orders;
DROP POLICY IF EXISTS "poi_insert_admin" ON public.purchase_order_items;

CREATE OR REPLACE FUNCTION public.create_purchase_order_atomic(
  p_store_id UUID,
  p_supplier_id UUID,
  p_items JSONB,
  p_idempotency_key TEXT,
  p_notes TEXT DEFAULT NULL,
  p_expected_delivery DATE DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID;
  v_org_id UUID;
  v_profile_id UUID;
  v_currency TEXT;
  v_notes TEXT;
  v_item JSONB;
  v_lines JSONB := '[]'::jsonb;
  v_product_id UUID;
  v_product_name TEXT;
  v_qty BIGINT;
  v_unit_cost BIGINT;
  v_tax_rate BIGINT;
  v_line_total BIGINT;
  v_line_tax BIGINT;
  v_subtotal BIGINT := 0;
  v_tax BIGINT := 0;
  v_total BIGINT;
  v_requested JSONB;
  v_saved JSONB;
  v_existing public.purchase_orders%ROWTYPE;
  v_order_id UUID;
  v_order_number TEXT;
  v_next BIGINT;
  v_attempt INTEGER;
  v_constraint TEXT;
BEGIN
  -- Authorize before the idempotency lookup or any write.
  v_user_id := auth.uid();
  v_org_id := public.get_user_organization_id();
  IF v_user_id IS NULL
     OR v_org_id IS NULL
     OR NOT public.is_member_of_organization(v_org_id)
     OR NOT EXISTS (
       SELECT 1 FROM public.user_roles ur
       WHERE ur.user_id = v_user_id
         AND ur.role IN ('admin', 'manager', 'super_admin')
     ) THEN
    RAISE EXCEPTION 'Accès refusé à cette organisation' USING ERRCODE = '42501';
  END IF;

  IF p_store_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.stores
    WHERE id = p_store_id
      AND organization_id = v_org_id
      AND is_active = true
  ) THEN
    RAISE EXCEPTION 'Magasin hors organisation ou inactif' USING ERRCODE = '42501';
  END IF;

  IF p_supplier_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.suppliers
    WHERE id = p_supplier_id
      AND organization_id = v_org_id
      AND is_active = true
      AND (store_id IS NULL OR store_id = p_store_id)
  ) THEN
    RAISE EXCEPTION 'Fournisseur hors organisation ou inactif' USING ERRCODE = '42501';
  END IF;

  IF p_idempotency_key IS NULL
     OR p_idempotency_key !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$' THEN
    RAISE EXCEPTION 'Clé d''idempotence invalide' USING ERRCODE = '22023';
  END IF;

  IF p_items IS NULL
     OR jsonb_typeof(p_items) <> 'array'
     OR jsonb_array_length(p_items) < 1
     OR jsonb_array_length(p_items) > 200 THEN
    RAISE EXCEPTION 'Au moins une ligne est requise' USING ERRCODE = '22023';
  END IF;

  v_notes := NULLIF(btrim(COALESCE(p_notes, '')), '');
  IF v_notes IS NOT NULL AND length(v_notes) > 2000 THEN
    RAISE EXCEPTION 'Notes trop longues' USING ERRCODE = '22023';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) AS t(value)
  LOOP
    IF jsonb_typeof(v_item) <> 'object'
       OR COALESCE(v_item->>'product_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       OR COALESCE(v_item->>'quantity', '') !~ '^[0-9]{1,10}$'
       OR COALESCE(v_item->>'unit_cost', '') !~ '^[0-9]{1,10}$'
       OR COALESCE(v_item->>'tax_rate', '0') !~ '^[0-9]{1,3}$' THEN
      RAISE EXCEPTION 'Ligne de commande invalide' USING ERRCODE = '22023';
    END IF;

    v_product_id := (v_item->>'product_id')::uuid;
    v_qty := (v_item->>'quantity')::bigint;
    v_unit_cost := (v_item->>'unit_cost')::bigint;
    v_tax_rate := COALESCE(v_item->>'tax_rate', '0')::bigint;

    IF v_qty < 1 OR v_qty > 2147483647
       OR v_unit_cost < 0 OR v_unit_cost > 9999999999
       OR v_tax_rate < 0 OR v_tax_rate > 100 THEN
      RAISE EXCEPTION 'Ligne de commande invalide' USING ERRCODE = '22023';
    END IF;
    IF v_unit_cost > 0 AND v_qty > 9999999999 / v_unit_cost THEN
      RAISE EXCEPTION 'Montant de commande trop élevé' USING ERRCODE = '22023';
    END IF;

    v_line_total := v_qty * v_unit_cost;
    IF (v_line_total * v_tax_rate) % 100 <> 0 THEN
      RAISE EXCEPTION 'Montant de taxe non entier' USING ERRCODE = '22023';
    END IF;
    v_line_tax := (v_line_total * v_tax_rate) / 100;
    IF v_subtotal > 9999999999 - v_line_total
       OR v_tax > 9999999999 - v_line_tax THEN
      RAISE EXCEPTION 'Montant de commande trop élevé' USING ERRCODE = '22023';
    END IF;
    v_subtotal := v_subtotal + v_line_total;
    v_tax := v_tax + v_line_tax;

    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'product_id', v_product_id,
      'quantity', v_qty,
      'unit_cost', v_unit_cost,
      'tax_rate', v_tax_rate
    ));
  END LOOP;

  v_total := v_subtotal + v_tax;
  IF v_total > 9999999999 THEN
    RAISE EXCEPTION 'Montant de commande trop élevé' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(jsonb_agg(line ORDER BY line), '[]'::jsonb) INTO v_requested
  FROM (
    SELECT jsonb_build_array(
      (elem->>'product_id')::uuid,
      (elem->>'quantity')::bigint,
      (elem->>'unit_cost')::bigint,
      (elem->>'tax_rate')::bigint
    ) AS line
    FROM jsonb_array_elements(v_lines) AS t(elem)
  ) requested;

  SELECT * INTO v_existing
  FROM public.purchase_orders
  WHERE organization_id = v_org_id
    AND idempotency_key = p_idempotency_key
  FOR UPDATE;

  IF v_existing.id IS NULL THEN
    SELECT COALESCE(NULLIF(btrim(currency), ''), 'GNF') INTO v_currency
    FROM public.organizations WHERE id = v_org_id;
    v_currency := COALESCE(v_currency, 'GNF');

    SELECT id INTO v_profile_id
    FROM public.profiles
    WHERE user_id = v_user_id AND organization_id = v_org_id
    ORDER BY created_at
    LIMIT 1;

    -- Serialize number allocation for this organization only.
    PERFORM pg_advisory_xact_lock(hashtextextended('mkp-purchase-order:' || v_org_id::text, 0));
    SELECT COALESCE(MAX(SUBSTRING(order_number FROM '^CMD-([0-9]+)$')::bigint), 0) + 1
      INTO v_next
    FROM public.purchase_orders
    WHERE organization_id = v_org_id
      AND order_number ~ '^CMD-[0-9]+$';

    FOR v_attempt IN 1..8 LOOP
      v_order_number := 'CMD-' || LPAD(v_next::text, GREATEST(6, length(v_next::text)), '0');
      BEGIN
        INSERT INTO public.purchase_orders (
          organization_id, store_id, supplier_id, order_number, status,
          order_date, expected_delivery, notes, subtotal, tax_amount,
          total_amount, currency, created_by, idempotency_key
        ) VALUES (
          v_org_id, p_store_id, p_supplier_id, v_order_number, 'draft',
          current_date, p_expected_delivery, v_notes, v_subtotal, v_tax,
          v_total, v_currency, v_profile_id, p_idempotency_key
        ) RETURNING id INTO v_order_id;
        EXIT;
      EXCEPTION WHEN unique_violation THEN
        GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
        IF v_constraint = 'purchase_orders_org_idempotency_key' THEN
          SELECT * INTO v_existing
          FROM public.purchase_orders
          WHERE organization_id = v_org_id
            AND idempotency_key = p_idempotency_key;
          IF v_existing.id IS NULL THEN
            RAISE;
          END IF;
          EXIT;
        ELSIF v_constraint = 'purchase_orders_organization_id_order_number_key' THEN
          v_next := v_next + 1;
          IF v_attempt = 8 THEN
            RAISE;
          END IF;
        ELSE
          RAISE;
        END IF;
      END;
    END LOOP;
  END IF;

  IF v_existing.id IS NOT NULL THEN
    SELECT COALESCE(jsonb_agg(line ORDER BY line), '[]'::jsonb) INTO v_saved
    FROM (
      SELECT jsonb_build_array(
        product_id,
        quantity_ordered::bigint,
        unit_cost::bigint,
        tax_rate::bigint
      ) AS line
      FROM public.purchase_order_items
      WHERE purchase_order_id = v_existing.id
    ) saved;

    IF v_existing.store_id IS DISTINCT FROM p_store_id
       OR v_existing.supplier_id IS DISTINCT FROM p_supplier_id
       OR v_existing.notes IS DISTINCT FROM v_notes
       OR v_existing.expected_delivery IS DISTINCT FROM p_expected_delivery
       OR v_existing.subtotal IS DISTINCT FROM v_subtotal
       OR v_existing.tax_amount IS DISTINCT FROM v_tax
       OR v_existing.total_amount IS DISTINCT FROM v_total
       OR v_requested IS DISTINCT FROM v_saved THEN
      RAISE EXCEPTION 'Conflit de rejeu de commande' USING ERRCODE = '23505';
    END IF;
    RETURN v_existing.id;
  END IF;

  IF v_order_id IS NULL THEN
    RAISE EXCEPTION 'Commande non créée' USING ERRCODE = '40001';
  END IF;

  -- Product scope is checked after the header insert. A miss raises, and
  -- PostgreSQL undoes the header and any lines already written.
  FOR v_item IN
    SELECT value
    FROM jsonb_array_elements(v_lines) AS t(value)
    ORDER BY (value->>'product_id')
  LOOP
    v_product_id := (v_item->>'product_id')::uuid;
    v_qty := (v_item->>'quantity')::bigint;
    v_unit_cost := (v_item->>'unit_cost')::bigint;
    v_tax_rate := (v_item->>'tax_rate')::bigint;
    v_line_total := v_qty * v_unit_cost;

    SELECT name INTO v_product_name
    FROM public.products
    WHERE id = v_product_id
      AND organization_id = v_org_id
      AND store_id IS NOT DISTINCT FROM p_store_id
      AND COALESCE(is_active, true)
    FOR UPDATE;

    IF NOT FOUND OR v_product_name IS NULL OR btrim(v_product_name) = '' THEN
      RAISE EXCEPTION 'Produit hors organisation ou inexistant' USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.purchase_order_items (
      purchase_order_id, product_id, product_name,
      quantity_ordered, quantity_received, unit_cost, tax_rate, line_total
    ) VALUES (
      v_order_id, v_product_id, btrim(v_product_name),
      v_qty::integer, 0, v_unit_cost, v_tax_rate, v_line_total
    );
  END LOOP;

  RETURN v_order_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_purchase_order_atomic(
  UUID, UUID, JSONB, TEXT, TEXT, DATE
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_purchase_order_atomic(
  UUID, UUID, JSONB, TEXT, TEXT, DATE
) TO authenticated;
