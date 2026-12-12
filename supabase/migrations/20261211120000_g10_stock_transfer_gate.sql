-- G10 — stock transfers between stores of the same organization.
--
-- Audit of public.create/send/receive/cancel_stock_transfer (20260702160000):
--   * live labels were draft, pending, in_transit, partial, received, cancelled;
--     nothing ever set in_transit, and a partial transfer could not be received again;
--   * receive_stock_transfer wrote quantity_received as an absolute value and also
--     added that same absolute value to destination stock, so a second receipt of
--     the same quantity increased stock again;
--   * no row lock, so two receipts could pass the status check together;
--   * quantities were cast with ::integer, which truncates 1.9 to 1;
--   * no role check and no audit row; a store was checked on create only;
--   * the destination insert omitted user_id and used ON CONFLICT DO NOTHING,
--     which can drop the received units;
--   * created_by stored auth.uid() while the column references profiles.id.
--
-- Finished states: draft, shipped (was pending), in_transit, partial_receipt
-- (was partial), complete_receipt (was received), cancelled.
-- Receipt quantities are cumulative integers. Submitting the same
-- quantity_received again is rejected (23505) and does not move stock.
-- The whole RPC is one transaction: a failing line rolls the rest back.

ALTER TYPE public.transfer_status RENAME VALUE 'pending' TO 'shipped';
ALTER TYPE public.transfer_status RENAME VALUE 'partial' TO 'partial_receipt';
ALTER TYPE public.transfer_status RENAME VALUE 'received' TO 'complete_receipt';

COMMENT ON TYPE public.transfer_status IS
  'draft, shipped, in_transit, partial_receipt, complete_receipt, cancelled';

ALTER TABLE public.stock_transfer_items
  ADD COLUMN IF NOT EXISTS destination_product_id uuid REFERENCES public.products(id);

COMMENT ON COLUMN public.stock_transfer_items.destination_product_id IS
  'Destination catalog row used by later receipts of the same line.';

CREATE TABLE IF NOT EXISTS public.stock_transfer_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  transfer_id uuid NOT NULL REFERENCES public.stock_transfers(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL,
  action text NOT NULL,
  from_status public.transfer_status,
  to_status public.transfer_status NOT NULL,
  product_id uuid,
  quantity integer,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stock_transfer_audit_action_chk CHECK (
    action IN ('created', 'shipped', 'in_transit', 'receipt', 'cancelled')
  ),
  CONSTRAINT stock_transfer_audit_receipt_chk CHECK (
    action <> 'receipt' OR (product_id IS NOT NULL AND quantity IS NOT NULL AND quantity > 0)
  ),
  CONSTRAINT stock_transfer_audit_quantity_chk CHECK (quantity IS NULL OR quantity > 0)
);

CREATE INDEX IF NOT EXISTS stock_transfer_audit_transfer_idx
  ON public.stock_transfer_audit (transfer_id, created_at);

CREATE UNIQUE INDEX IF NOT EXISTS stock_transfer_audit_receipt_qty_uidx
  ON public.stock_transfer_audit (transfer_id, product_id, quantity)
  WHERE action = 'receipt';

ALTER TABLE public.stock_transfer_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_transfer_audit FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS stock_transfer_audit_select_org ON public.stock_transfer_audit;
CREATE POLICY stock_transfer_audit_select_org
  ON public.stock_transfer_audit
  FOR SELECT
  TO authenticated
  USING (organization_id = public.get_user_organization_id());

REVOKE ALL ON public.stock_transfer_audit FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.stock_transfer_audit TO authenticated;

CREATE OR REPLACE FUNCTION public.stock_transfer_positive_integer(p_raw text)
RETURNS integer
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public'
AS $function$
BEGIN
  IF p_raw IS NULL OR p_raw !~ '^[1-9][0-9]*$' OR p_raw::numeric > 2147483647 THEN
    RAISE EXCEPTION 'La quantité doit être un entier positif' USING ERRCODE = '22P02';
  END IF;
  RETURN p_raw::integer;
END;
$function$;

REVOKE ALL ON FUNCTION public.stock_transfer_positive_integer(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.generate_transfer_number()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor uuid;
  v_org uuid;
  v_count integer;
BEGIN
  v_actor := auth.uid();
  v_org := public.get_user_organization_id();
  IF v_actor IS NULL OR v_org IS NULL THEN
    RAISE EXCEPTION 'Transfert non autorisé' USING ERRCODE = '42501';
  END IF;
  IF NOT (
    public.is_super_admin()
    OR public.has_role(v_actor, 'admin'::public.app_role)
    OR public.has_role(v_actor, 'manager'::public.app_role)
  ) THEN
    RAISE EXCEPTION 'Transfert non autorisé' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('makitiplus-stock-transfer'), hashtext(v_org::text));

  SELECT COALESCE(MAX(substring(st.transfer_number FROM 5)::integer), 0) + 1
    INTO v_count
  FROM public.stock_transfers st
  WHERE st.organization_id = v_org
    AND substring(st.transfer_number FROM 5) ~ '^[0-9]+$';

  RETURN 'TRF-' || lpad(v_count::text, 6, '0');
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_stock_transfer(
  p_from_store_id uuid,
  p_to_store_id uuid,
  p_items jsonb,
  p_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor uuid;
  v_org uuid;
  v_profile uuid;
  v_transfer_id uuid;
  v_number text;
  v_item jsonb;
  v_product_id uuid;
  v_qty integer;
  v_name text;
  v_cost numeric;
  v_seen uuid[] := ARRAY[]::uuid[];
BEGIN
  v_actor := auth.uid();
  v_org := public.get_user_organization_id();
  IF v_actor IS NULL OR v_org IS NULL THEN
    RAISE EXCEPTION 'Transfert non autorisé' USING ERRCODE = '42501';
  END IF;
  IF NOT (
    public.is_super_admin()
    OR public.has_role(v_actor, 'admin'::public.app_role)
    OR public.has_role(v_actor, 'manager'::public.app_role)
  ) THEN
    RAISE EXCEPTION 'Transfert non autorisé' USING ERRCODE = '42501';
  END IF;

  SELECT p.id INTO v_profile
  FROM public.profiles p
  WHERE p.user_id = v_actor
    AND p.organization_id = v_org
    AND p.is_active = true
  ORDER BY p.created_at, p.id
  LIMIT 1;
  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'Transfert non autorisé' USING ERRCODE = '42501';
  END IF;

  IF p_from_store_id IS NULL OR p_to_store_id IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM public.stores s
       WHERE s.id = p_from_store_id AND s.organization_id = v_org
     )
     OR NOT EXISTS (
       SELECT 1 FROM public.stores s
       WHERE s.id = p_to_store_id AND s.organization_id = v_org
     ) THEN
    RAISE EXCEPTION 'Boutique hors organisation' USING ERRCODE = '42501';
  END IF;
  IF p_from_store_id = p_to_store_id THEN
    RAISE EXCEPTION 'Les boutiques source et destination doivent être différentes' USING ERRCODE = '22023';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Le transfert doit contenir au moins une ligne' USING ERRCODE = '22023';
  END IF;

  v_number := public.generate_transfer_number();

  INSERT INTO public.stock_transfers (
    organization_id, transfer_number, from_store_id, to_store_id,
    status, notes, created_by
  ) VALUES (
    v_org, v_number, p_from_store_id, p_to_store_id,
    'draft', p_notes, v_profile
  ) RETURNING id INTO v_transfer_id;

  FOR v_item IN
    SELECT elem FROM jsonb_array_elements(p_items) elem ORDER BY elem->>'product_id'
  LOOP
    v_product_id := (v_item->>'product_id')::uuid;
    v_qty := public.stock_transfer_positive_integer(v_item->>'quantity');
    IF v_product_id = ANY (v_seen) THEN
      RAISE EXCEPTION 'Produit en double dans le transfert' USING ERRCODE = '22023';
    END IF;
    v_seen := v_seen || v_product_id;

    SELECT pr.name INTO v_name
    FROM public.products pr
    WHERE pr.id = v_product_id
      AND pr.organization_id = v_org
      AND pr.store_id = p_from_store_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Produit hors boutique source' USING ERRCODE = '42501';
    END IF;

    v_cost := 0;
    IF coalesce(v_item->>'unit_cost', '') <> '' THEN
      IF v_item->>'unit_cost' !~ '^[0-9]+(\.[0-9]{1,2})?$' THEN
        RAISE EXCEPTION 'Le coût unitaire est invalide' USING ERRCODE = '22P02';
      END IF;
      v_cost := (v_item->>'unit_cost')::numeric;
    END IF;

    INSERT INTO public.stock_transfer_items (
      transfer_id, product_id, product_name, quantity, unit_cost, notes
    ) VALUES (
      v_transfer_id, v_product_id, v_name, v_qty, v_cost, v_item->>'notes'
    );
  END LOOP;

  INSERT INTO public.stock_transfer_audit (
    organization_id, transfer_id, actor_id, action, from_status, to_status, metadata
  ) VALUES (
    v_org, v_transfer_id, v_actor, 'created', NULL, 'draft',
    jsonb_build_object('transfer_number', v_number, 'lines', jsonb_array_length(p_items))
  );

  INSERT INTO public.user_activity_logs (user_id, organization_id, action, description, metadata)
  VALUES (
    v_actor, v_org, 'stock_transfer'::public.app_activity_action,
    'Création du transfert ' || v_number,
    jsonb_build_object('transfer_id', v_transfer_id, 'event', 'created', 'status', 'draft')
  );

  RETURN v_transfer_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.send_stock_transfer(p_transfer_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor uuid;
  v_org uuid;
  v_profile uuid;
  v_transfer public.stock_transfers%ROWTYPE;
  v_item record;
  v_prev integer;
  v_new integer;
  v_lines integer := 0;
BEGIN
  v_actor := auth.uid();
  v_org := public.get_user_organization_id();
  IF v_actor IS NULL OR v_org IS NULL THEN
    RAISE EXCEPTION 'Transfert non autorisé' USING ERRCODE = '42501';
  END IF;
  IF NOT (
    public.is_super_admin()
    OR public.has_role(v_actor, 'admin'::public.app_role)
    OR public.has_role(v_actor, 'manager'::public.app_role)
  ) THEN
    RAISE EXCEPTION 'Transfert non autorisé' USING ERRCODE = '42501';
  END IF;
  SELECT p.id INTO v_profile
  FROM public.profiles p
  WHERE p.user_id = v_actor AND p.organization_id = v_org AND p.is_active = true
  ORDER BY p.created_at, p.id
  LIMIT 1;
  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'Transfert non autorisé' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_transfer
  FROM public.stock_transfers
  WHERE id = p_transfer_id AND organization_id = v_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transfert non autorisé' USING ERRCODE = '42501';
  END IF;
  IF v_transfer.status <> 'draft' THEN
    RAISE EXCEPTION 'Statut de transfert invalide' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.stores s WHERE s.id = v_transfer.from_store_id AND s.organization_id = v_org
  ) OR NOT EXISTS (
    SELECT 1 FROM public.stores s WHERE s.id = v_transfer.to_store_id AND s.organization_id = v_org
  ) THEN
    RAISE EXCEPTION 'Boutique hors organisation' USING ERRCODE = '42501';
  END IF;

  FOR v_item IN
    SELECT sti.product_id, sti.quantity, sti.product_name
    FROM public.stock_transfer_items sti
    WHERE sti.transfer_id = p_transfer_id
    ORDER BY sti.product_id
  LOOP
    v_lines := v_lines + 1;
    SELECT pr.stock_quantity INTO v_prev
    FROM public.products pr
    WHERE pr.id = v_item.product_id
      AND pr.organization_id = v_org
      AND pr.store_id = v_transfer.from_store_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Produit hors boutique source' USING ERRCODE = '42501';
    END IF;
    IF v_item.quantity IS NULL OR v_item.quantity <= 0 OR v_prev < v_item.quantity THEN
      RAISE EXCEPTION 'Stock insuffisant pour "%": disponible %, demandé %',
        v_item.product_name, coalesce(v_prev, 0), v_item.quantity
        USING ERRCODE = '22023';
    END IF;
    v_new := v_prev - v_item.quantity;
    UPDATE public.products
    SET stock_quantity = v_new, updated_at = now()
    WHERE id = v_item.product_id
      AND organization_id = v_org
      AND store_id = v_transfer.from_store_id;
    INSERT INTO public.stock_movements (
      user_id, product_id, type, quantity, previous_quantity, new_quantity,
      reason, organization_id, store_id
    ) VALUES (
      v_actor, v_item.product_id, 'transfer_out', v_new - v_prev, v_prev, v_new,
      'Transfert ' || v_transfer.transfer_number || ' expédition',
      v_org, v_transfer.from_store_id
    );
  END LOOP;
  IF v_lines = 0 THEN
    RAISE EXCEPTION 'Le transfert doit contenir au moins une ligne' USING ERRCODE = '22023';
  END IF;

  UPDATE public.stock_transfers
  SET status = 'shipped', sent_at = now(), updated_at = now()
  WHERE id = p_transfer_id AND organization_id = v_org;

  INSERT INTO public.stock_transfer_audit (
    organization_id, transfer_id, actor_id, action, from_status, to_status, metadata
  ) VALUES (
    v_org, p_transfer_id, v_actor, 'shipped', 'draft', 'shipped',
    jsonb_build_object('transfer_number', v_transfer.transfer_number, 'lines', v_lines)
  );
  INSERT INTO public.user_activity_logs (user_id, organization_id, action, description, metadata)
  VALUES (
    v_actor, v_org, 'stock_transfer'::public.app_activity_action,
    'Expédition du transfert ' || v_transfer.transfer_number,
    jsonb_build_object('transfer_id', p_transfer_id, 'event', 'shipped', 'status', 'shipped')
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.mark_stock_transfer_in_transit(p_transfer_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor uuid;
  v_org uuid;
  v_transfer public.stock_transfers%ROWTYPE;
BEGIN
  v_actor := auth.uid();
  v_org := public.get_user_organization_id();
  IF v_actor IS NULL OR v_org IS NULL THEN
    RAISE EXCEPTION 'Transfert non autorisé' USING ERRCODE = '42501';
  END IF;
  IF NOT (
    public.is_super_admin()
    OR public.has_role(v_actor, 'admin'::public.app_role)
    OR public.has_role(v_actor, 'manager'::public.app_role)
  ) THEN
    RAISE EXCEPTION 'Transfert non autorisé' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.user_id = v_actor AND p.organization_id = v_org AND p.is_active = true
  ) THEN
    RAISE EXCEPTION 'Transfert non autorisé' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_transfer
  FROM public.stock_transfers
  WHERE id = p_transfer_id AND organization_id = v_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transfert non autorisé' USING ERRCODE = '42501';
  END IF;
  IF v_transfer.status <> 'shipped' THEN
    RAISE EXCEPTION 'Statut de transfert invalide' USING ERRCODE = '22023';
  END IF;

  UPDATE public.stock_transfers
  SET status = 'in_transit', updated_at = now()
  WHERE id = p_transfer_id AND organization_id = v_org;

  INSERT INTO public.stock_transfer_audit (
    organization_id, transfer_id, actor_id, action, from_status, to_status, metadata
  ) VALUES (
    v_org, p_transfer_id, v_actor, 'in_transit', 'shipped', 'in_transit',
    jsonb_build_object('transfer_number', v_transfer.transfer_number)
  );
  INSERT INTO public.user_activity_logs (user_id, organization_id, action, description, metadata)
  VALUES (
    v_actor, v_org, 'stock_transfer'::public.app_activity_action,
    'Transfert ' || v_transfer.transfer_number || ' en transit',
    jsonb_build_object('transfer_id', p_transfer_id, 'event', 'in_transit', 'status', 'in_transit')
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.receive_stock_transfer(
  p_transfer_id uuid,
  p_received_items jsonb DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor uuid;
  v_org uuid;
  v_profile uuid;
  v_transfer public.stock_transfers%ROWTYPE;
  v_payload jsonb;
  v_item jsonb;
  v_line record;
  v_src record;
  v_product_id uuid;
  v_cumulative integer;
  v_delta integer;
  v_prev integer;
  v_new integer;
  v_dest_id uuid;
  v_seen uuid[] := ARRAY[]::uuid[];
  v_applied integer := 0;
  v_complete boolean;
  v_next public.transfer_status;
BEGIN
  v_actor := auth.uid();
  v_org := public.get_user_organization_id();
  IF v_actor IS NULL OR v_org IS NULL THEN
    RAISE EXCEPTION 'Transfert non autorisé' USING ERRCODE = '42501';
  END IF;
  IF NOT (
    public.is_super_admin()
    OR public.has_role(v_actor, 'admin'::public.app_role)
    OR public.has_role(v_actor, 'manager'::public.app_role)
  ) THEN
    RAISE EXCEPTION 'Transfert non autorisé' USING ERRCODE = '42501';
  END IF;
  SELECT p.id INTO v_profile
  FROM public.profiles p
  WHERE p.user_id = v_actor AND p.organization_id = v_org AND p.is_active = true
  ORDER BY p.created_at, p.id
  LIMIT 1;
  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'Transfert non autorisé' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_transfer
  FROM public.stock_transfers
  WHERE id = p_transfer_id AND organization_id = v_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transfert non autorisé' USING ERRCODE = '42501';
  END IF;
  IF v_transfer.status IN ('draft', 'cancelled')
     OR v_transfer.status NOT IN ('shipped', 'in_transit', 'partial_receipt', 'complete_receipt') THEN
    RAISE EXCEPTION 'Statut de transfert invalide' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.stores s WHERE s.id = v_transfer.to_store_id AND s.organization_id = v_org
  ) THEN
    RAISE EXCEPTION 'Boutique hors organisation' USING ERRCODE = '42501';
  END IF;

  PERFORM 1
  FROM public.stock_transfer_items
  WHERE transfer_id = p_transfer_id
  ORDER BY product_id
  FOR UPDATE;

  IF p_received_items IS NULL THEN
    SELECT coalesce(jsonb_agg(
      jsonb_build_object('product_id', sti.product_id, 'quantity_received', sti.quantity)
      ORDER BY sti.product_id
    ), '[]'::jsonb)
      INTO v_payload
    FROM public.stock_transfer_items sti
    WHERE sti.transfer_id = p_transfer_id
      AND sti.quantity_received < sti.quantity;
    IF v_payload = '[]'::jsonb THEN
      RAISE EXCEPTION 'Seconde réception de la même quantité refusée' USING ERRCODE = '23505';
    END IF;
  ELSE
    IF jsonb_typeof(p_received_items) <> 'array' OR jsonb_array_length(p_received_items) = 0 THEN
      RAISE EXCEPTION 'Réception invalide' USING ERRCODE = '22023';
    END IF;
    v_payload := p_received_items;
  END IF;

  FOR v_item IN
    SELECT elem FROM jsonb_array_elements(v_payload) elem ORDER BY elem->>'product_id'
  LOOP
    v_product_id := (v_item->>'product_id')::uuid;
    v_cumulative := public.stock_transfer_positive_integer(v_item->>'quantity_received');
    IF v_product_id = ANY (v_seen) THEN
      RAISE EXCEPTION 'Produit en double dans le transfert' USING ERRCODE = '22023';
    END IF;
    v_seen := v_seen || v_product_id;

    SELECT sti.id, sti.product_id, sti.quantity, sti.quantity_received, sti.destination_product_id, sti.product_name
      INTO v_line
    FROM public.stock_transfer_items sti
    WHERE sti.transfer_id = p_transfer_id AND sti.product_id = v_product_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Produit hors boutique source' USING ERRCODE = '42501';
    END IF;
    IF v_cumulative = v_line.quantity_received OR EXISTS (
      SELECT 1 FROM public.stock_transfer_audit a
      WHERE a.transfer_id = p_transfer_id
        AND a.product_id = v_product_id
        AND a.quantity = v_cumulative
        AND a.action = 'receipt'
    ) THEN
      RAISE EXCEPTION 'Seconde réception de la même quantité refusée' USING ERRCODE = '23505';
    END IF;
    IF v_cumulative < v_line.quantity_received THEN
      RAISE EXCEPTION 'La quantité reçue ne peut pas diminuer' USING ERRCODE = '22023';
    END IF;
    IF v_cumulative > v_line.quantity THEN
      RAISE EXCEPTION 'La quantité reçue dépasse la quantité expédiée' USING ERRCODE = '22023';
    END IF;

    v_delta := v_cumulative - v_line.quantity_received;
    SELECT pr.id, pr.user_id, pr.name, pr.description, pr.barcode, pr.price, pr.cost_price,
           pr.min_stock_alert, pr.unit, pr.category_id, pr.supplier_id, pr.is_active, pr.image_url
      INTO v_src
    FROM public.products pr
    WHERE pr.id = v_product_id AND pr.organization_id = v_org AND pr.store_id = v_transfer.from_store_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Produit hors boutique source' USING ERRCODE = '42501';
    END IF;

    v_dest_id := v_line.destination_product_id;
    IF v_dest_id IS NULL THEN
      SELECT pr.id INTO v_dest_id
      FROM public.products pr
      WHERE pr.organization_id = v_org
        AND pr.store_id = v_transfer.to_store_id
        AND (
          (v_src.barcode IS NOT NULL AND pr.barcode = v_src.barcode)
          OR (v_src.barcode IS NULL AND pr.name = v_src.name)
        )
      ORDER BY pr.created_at, pr.id
      LIMIT 1;
    END IF;

    IF v_dest_id IS NOT NULL THEN
      SELECT pr.stock_quantity INTO v_prev
      FROM public.products pr
      WHERE pr.id = v_dest_id
        AND pr.organization_id = v_org
        AND pr.store_id = v_transfer.to_store_id
      FOR UPDATE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Boutique hors organisation' USING ERRCODE = '42501';
      END IF;
      v_new := v_prev + v_delta;
      UPDATE public.products
      SET stock_quantity = v_new, updated_at = now()
      WHERE id = v_dest_id AND organization_id = v_org AND store_id = v_transfer.to_store_id;
    ELSE
      v_prev := 0;
      v_new := v_delta;
      INSERT INTO public.products (
        user_id, name, description, barcode, price, cost_price, stock_quantity,
        min_stock_alert, unit, category_id, organization_id, store_id,
        supplier_id, is_active, image_url
      ) VALUES (
        v_src.user_id, v_src.name, v_src.description, v_src.barcode, v_src.price, v_src.cost_price, v_new,
        v_src.min_stock_alert, v_src.unit, v_src.category_id, v_org, v_transfer.to_store_id,
        v_src.supplier_id, coalesce(v_src.is_active, true), v_src.image_url
      ) RETURNING id INTO v_dest_id;
    END IF;

    UPDATE public.stock_transfer_items
    SET quantity_received = v_cumulative, destination_product_id = v_dest_id
    WHERE id = v_line.id AND transfer_id = p_transfer_id;

    INSERT INTO public.stock_movements (
      user_id, product_id, type, quantity, previous_quantity, new_quantity,
      reason, organization_id, store_id
    ) VALUES (
      v_actor, v_dest_id, 'transfer_in', v_new - v_prev, v_prev, v_new,
      'Transfert ' || v_transfer.transfer_number || ' réception',
      v_org, v_transfer.to_store_id
    );

    v_applied := v_applied + 1;
  END LOOP;

  IF v_applied = 0 THEN
    RAISE EXCEPTION 'Seconde réception de la même quantité refusée' USING ERRCODE = '23505';
  END IF;

  SELECT coalesce(bool_and(sti.quantity_received = sti.quantity), false)
    INTO v_complete
  FROM public.stock_transfer_items sti
  WHERE sti.transfer_id = p_transfer_id;
  v_next := CASE WHEN v_complete THEN 'complete_receipt'::public.transfer_status
                 ELSE 'partial_receipt'::public.transfer_status END;

  -- Audit rows are written after the stock change so a unique violation
  -- still aborts the same transaction and restores the destination stock.
  FOR v_item IN
    SELECT elem FROM jsonb_array_elements(v_payload) elem ORDER BY elem->>'product_id'
  LOOP
    INSERT INTO public.stock_transfer_audit (
      organization_id, transfer_id, actor_id, action, from_status, to_status,
      product_id, quantity, metadata
    ) VALUES (
      v_org, p_transfer_id, v_actor, 'receipt', v_transfer.status, v_next,
      (v_item->>'product_id')::uuid,
      public.stock_transfer_positive_integer(v_item->>'quantity_received'),
      jsonb_build_object('transfer_number', v_transfer.transfer_number)
    );
  END LOOP;

  UPDATE public.stock_transfers
  SET status = v_next, received_at = now(), received_by = v_profile, updated_at = now()
  WHERE id = p_transfer_id AND organization_id = v_org;

  INSERT INTO public.user_activity_logs (user_id, organization_id, action, description, metadata)
  VALUES (
    v_actor, v_org, 'stock_transfer'::public.app_activity_action,
    'Réception du transfert ' || v_transfer.transfer_number,
    jsonb_build_object('transfer_id', p_transfer_id, 'event', 'receipt', 'status', v_next)
  );
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'Seconde réception de la même quantité refusée' USING ERRCODE = '23505';
END;
$function$;

CREATE OR REPLACE FUNCTION public.cancel_stock_transfer(
  p_transfer_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor uuid;
  v_org uuid;
  v_transfer public.stock_transfers%ROWTYPE;
  v_item record;
  v_prev integer;
  v_new integer;
  v_return integer;
BEGIN
  v_actor := auth.uid();
  v_org := public.get_user_organization_id();
  IF v_actor IS NULL OR v_org IS NULL THEN
    RAISE EXCEPTION 'Transfert non autorisé' USING ERRCODE = '42501';
  END IF;
  IF NOT (
    public.is_super_admin()
    OR public.has_role(v_actor, 'admin'::public.app_role)
    OR public.has_role(v_actor, 'manager'::public.app_role)
  ) THEN
    RAISE EXCEPTION 'Transfert non autorisé' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.user_id = v_actor AND p.organization_id = v_org AND p.is_active = true
  ) THEN
    RAISE EXCEPTION 'Transfert non autorisé' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_transfer
  FROM public.stock_transfers
  WHERE id = p_transfer_id AND organization_id = v_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transfert non autorisé' USING ERRCODE = '42501';
  END IF;
  IF v_transfer.status NOT IN ('draft', 'shipped', 'in_transit', 'partial_receipt') THEN
    RAISE EXCEPTION 'Statut de transfert invalide' USING ERRCODE = '22023';
  END IF;

  IF v_transfer.status <> 'draft' THEN
    FOR v_item IN
      SELECT sti.product_id, sti.quantity - sti.quantity_received AS qty_to_return, sti.product_name
      FROM public.stock_transfer_items sti
      WHERE sti.transfer_id = p_transfer_id
      ORDER BY sti.product_id
    LOOP
      v_return := v_item.qty_to_return;
      IF v_return > 0 THEN
        SELECT pr.stock_quantity INTO v_prev
        FROM public.products pr
        WHERE pr.id = v_item.product_id
          AND pr.organization_id = v_org
          AND pr.store_id = v_transfer.from_store_id
        FOR UPDATE;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'Produit hors boutique source' USING ERRCODE = '42501';
        END IF;
        v_new := v_prev + v_return;
        UPDATE public.products
        SET stock_quantity = v_new, updated_at = now()
        WHERE id = v_item.product_id
          AND organization_id = v_org
          AND store_id = v_transfer.from_store_id;
        INSERT INTO public.stock_movements (
          user_id, product_id, type, quantity, previous_quantity, new_quantity,
          reason, organization_id, store_id
        ) VALUES (
          v_actor, v_item.product_id, 'transfer_return', v_new - v_prev, v_prev, v_new,
          'Transfert ' || v_transfer.transfer_number || ' annulation',
          v_org, v_transfer.from_store_id
        );
      END IF;
    END LOOP;
  END IF;

  UPDATE public.stock_transfers
  SET status = 'cancelled', updated_at = now()
  WHERE id = p_transfer_id AND organization_id = v_org;

  INSERT INTO public.stock_transfer_audit (
    organization_id, transfer_id, actor_id, action, from_status, to_status, metadata
  ) VALUES (
    v_org, p_transfer_id, v_actor, 'cancelled', v_transfer.status, 'cancelled',
    jsonb_build_object('transfer_number', v_transfer.transfer_number, 'reason', p_reason)
  );
  INSERT INTO public.user_activity_logs (user_id, organization_id, action, description, metadata)
  VALUES (
    v_actor, v_org, 'stock_transfer'::public.app_activity_action,
    'Annulation du transfert ' || v_transfer.transfer_number,
    jsonb_build_object('transfer_id', p_transfer_id, 'event', 'cancelled', 'status', 'cancelled')
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_pending_transfers_count(p_store_id uuid DEFAULT NULL)
RETURNS TABLE (pending_count bigint, in_transit_count bigint)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_org uuid;
BEGIN
  v_org := public.get_user_organization_id();
  IF auth.uid() IS NULL OR v_org IS NULL THEN
    RAISE EXCEPTION 'Transfert non autorisé' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    count(*) FILTER (
      WHERE st.status = 'shipped'
        AND (p_store_id IS NULL OR st.to_store_id = p_store_id)
    )::bigint,
    count(*) FILTER (
      WHERE st.status = 'in_transit'
        AND (p_store_id IS NULL OR st.to_store_id = p_store_id)
    )::bigint
  FROM public.stock_transfers st
  WHERE st.organization_id = v_org;
END;
$function$;

REVOKE ALL ON FUNCTION public.generate_transfer_number() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_stock_transfer(uuid, uuid, jsonb, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.send_stock_transfer(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mark_stock_transfer_in_transit(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.receive_stock_transfer(uuid, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_stock_transfer(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_pending_transfers_count(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.generate_transfer_number() TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_stock_transfer(uuid, uuid, jsonb, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.send_stock_transfer(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_stock_transfer_in_transit(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.receive_stock_transfer(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_stock_transfer(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_pending_transfers_count(uuid) TO authenticated;
