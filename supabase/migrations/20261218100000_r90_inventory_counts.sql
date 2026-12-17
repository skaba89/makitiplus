-- R90-09 — inventory counts (physical stock counts per store).
--
-- Before this migration the only way to correct a stock level was the
-- per-product adjust_product_stock('adjustment'), which overwrites the
-- quantity with an absolute value. Sales recorded between the moment the
-- shelf was counted and the moment the value was typed were silently lost.
--
-- Model:
--   * inventory_counts: one session per store, full (every active product of
--     the store) or partial (a chosen list). At most one in_progress session
--     per store.
--   * inventory_count_lines: one line per product. snapshot_quantity is the
--     stock when the session started (information only). When a line is
--     counted, expected_quantity records the system stock AT THAT MOMENT.
--   * complete_inventory_count applies, per counted line, the delta
--     counted - expected to the CURRENT stock (never an absolute overwrite):
--     a sale made after the shelf was counted is kept. Every change writes a
--     stock_movements row (type inventory_count, reason 'Inventaire INV-...';
--     reference_id is a foreign key to sales and stays NULL).
--   * uncounted lines are kept as they are (default) or, on explicit request,
--     set to zero.
--
-- Writes only go through the SECURITY DEFINER RPCs below, restricted to the
-- management roles of the caller's organization (super_admin, admin,
-- manager), like stock transfers. Tables are RLS ENABLE + FORCE, read-only
-- for authenticated members of the organization with a management role.
-- Each RPC runs in one transaction: a failing line rolls the rest back.

CREATE TABLE IF NOT EXISTS public.inventory_counts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  count_number text NOT NULL,
  scope text NOT NULL,
  blind boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'in_progress',
  note text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_by uuid,
  completed_at timestamptz,
  cancelled_by uuid,
  cancelled_at timestamptz,
  cancel_reason text,
  uncounted_policy text,
  adjusted_lines integer,
  variance_quantity integer,
  variance_value numeric(14,2),
  CONSTRAINT inventory_counts_scope_chk CHECK (scope IN ('full', 'partial')),
  CONSTRAINT inventory_counts_status_chk CHECK (status IN ('in_progress', 'completed', 'cancelled')),
  CONSTRAINT inventory_counts_uncounted_chk CHECK (uncounted_policy IS NULL OR uncounted_policy IN ('keep', 'zero')),
  CONSTRAINT inventory_counts_note_len_chk CHECK (note IS NULL OR char_length(note) <= 500),
  CONSTRAINT inventory_counts_number_uq UNIQUE (organization_id, count_number)
);

CREATE UNIQUE INDEX IF NOT EXISTS inventory_counts_one_open_per_store_uidx
  ON public.inventory_counts (store_id)
  WHERE status = 'in_progress';

CREATE INDEX IF NOT EXISTS inventory_counts_org_created_idx
  ON public.inventory_counts (organization_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.inventory_count_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  count_id uuid NOT NULL REFERENCES public.inventory_counts(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  product_name text NOT NULL,
  barcode text,
  unit_cost numeric(14,2),
  snapshot_quantity integer NOT NULL,
  expected_quantity integer,
  counted_quantity integer,
  counted_by uuid,
  counted_at timestamptz,
  applied_delta integer,
  CONSTRAINT inventory_count_lines_counted_chk CHECK (counted_quantity IS NULL OR counted_quantity >= 0),
  CONSTRAINT inventory_count_lines_counted_pair_chk CHECK ((counted_quantity IS NULL) = (expected_quantity IS NULL)),
  CONSTRAINT inventory_count_lines_product_uq UNIQUE (count_id, product_id)
);

CREATE INDEX IF NOT EXISTS inventory_count_lines_count_idx
  ON public.inventory_count_lines (count_id);

COMMENT ON TABLE public.inventory_counts IS
  'R90-09 physical stock counts per store; written only through the inventory count RPCs.';
COMMENT ON COLUMN public.inventory_count_lines.expected_quantity IS
  'System stock when the line was counted; the applied delta is counted_quantity - expected_quantity.';

ALTER TABLE public.inventory_counts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_counts FORCE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_count_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_count_lines FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS inventory_counts_select_org ON public.inventory_counts;
CREATE POLICY inventory_counts_select_org
  ON public.inventory_counts
  FOR SELECT
  TO authenticated
  USING (
    organization_id = public.get_user_organization_id()
    AND (
      public.is_super_admin()
      OR public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'manager'::public.app_role)
    )
  );

DROP POLICY IF EXISTS inventory_count_lines_select_org ON public.inventory_count_lines;
CREATE POLICY inventory_count_lines_select_org
  ON public.inventory_count_lines
  FOR SELECT
  TO authenticated
  USING (
    organization_id = public.get_user_organization_id()
    AND (
      public.is_super_admin()
      OR public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'manager'::public.app_role)
    )
  );

REVOKE ALL ON public.inventory_counts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.inventory_count_lines FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.inventory_counts TO authenticated;
GRANT SELECT ON public.inventory_count_lines TO authenticated;

-- Caller guard shared by every inventory RPC: authenticated, active profile
-- in the organization, management role. Returns the organization id.
CREATE OR REPLACE FUNCTION public.inventory_count_guard()
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_org uuid := public.get_user_organization_id();
BEGIN
  IF v_actor IS NULL OR v_org IS NULL THEN
    RAISE EXCEPTION 'Inventaire non autorisé' USING ERRCODE = '42501';
  END IF;
  IF NOT (
    public.is_super_admin()
    OR public.has_role(v_actor, 'admin'::public.app_role)
    OR public.has_role(v_actor, 'manager'::public.app_role)
  ) THEN
    RAISE EXCEPTION 'Inventaire non autorisé' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.user_id = v_actor AND p.organization_id = v_org AND coalesce(p.is_active, true)
  ) THEN
    RAISE EXCEPTION 'Inventaire non autorisé' USING ERRCODE = '42501';
  END IF;
  RETURN v_org;
END;
$function$;

-- Counted quantities arrive as JSON: accept only a non-negative integer
-- written without sign, decimals or exponent (1.5, -1, 1e3 are refused).
CREATE OR REPLACE FUNCTION public.inventory_count_quantity(p_raw text)
RETURNS integer
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF p_raw IS NULL OR p_raw !~ '^[0-9]{1,9}$' THEN
    RAISE EXCEPTION 'La quantité comptée doit être un entier positif ou nul' USING ERRCODE = '22P02';
  END IF;
  RETURN p_raw::integer;
END;
$function$;

CREATE OR REPLACE FUNCTION public.start_inventory_count(
  p_store_id uuid,
  p_scope text,
  p_product_ids uuid[] DEFAULT NULL,
  p_blind boolean DEFAULT false,
  p_note text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_org uuid := public.inventory_count_guard();
  v_actor uuid := auth.uid();
  v_id uuid;
  v_next integer;
  v_number text;
  v_lines integer;
  v_requested integer;
BEGIN
  IF p_scope IS NULL OR p_scope NOT IN ('full', 'partial') THEN
    RAISE EXCEPTION 'Type d''inventaire invalide' USING ERRCODE = '22023';
  END IF;
  IF p_store_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.stores s WHERE s.id = p_store_id AND s.organization_id = v_org
  ) THEN
    RAISE EXCEPTION 'Boutique hors organisation' USING ERRCODE = '42501';
  END IF;

  -- Serialize session creation per store, then refuse a second open one.
  PERFORM 1 FROM public.stores s WHERE s.id = p_store_id FOR UPDATE;
  IF EXISTS (
    SELECT 1 FROM public.inventory_counts c
    WHERE c.store_id = p_store_id AND c.status = 'in_progress'
  ) THEN
    RAISE EXCEPTION 'Un inventaire est déjà en cours pour cette boutique' USING ERRCODE = '23505';
  END IF;

  IF p_scope = 'partial' THEN
    SELECT count(DISTINCT x) INTO v_requested FROM unnest(coalesce(p_product_ids, '{}'::uuid[])) x WHERE x IS NOT NULL;
    IF v_requested = 0 THEN
      RAISE EXCEPTION 'Un inventaire partiel doit contenir au moins un produit' USING ERRCODE = '22023';
    END IF;
    IF v_requested > (
      SELECT count(*) FROM public.products pr
      WHERE pr.id = ANY(p_product_ids) AND pr.organization_id = v_org AND pr.store_id = p_store_id
    ) THEN
      RAISE EXCEPTION 'Produit hors boutique' USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT coalesce(max(substring(c.count_number FROM 5)::integer), 0) + 1 INTO v_next
  FROM public.inventory_counts c
  WHERE c.organization_id = v_org AND substring(c.count_number FROM 5) ~ '^[0-9]{1,9}$';
  v_number := 'INV-' || lpad(v_next::text, 6, '0');

  INSERT INTO public.inventory_counts (organization_id, store_id, count_number, scope, blind, note, created_by)
  VALUES (v_org, p_store_id, v_number, p_scope, coalesce(p_blind, false), nullif(btrim(p_note), ''), v_actor)
  RETURNING id INTO v_id;

  INSERT INTO public.inventory_count_lines (
    count_id, organization_id, product_id, product_name, barcode, unit_cost, snapshot_quantity
  )
  SELECT v_id, v_org, pr.id, pr.name, pr.barcode, pr.cost_price, pr.stock_quantity
  FROM public.products pr
  WHERE pr.organization_id = v_org
    AND pr.store_id = p_store_id
    AND (
      (p_scope = 'full' AND coalesce(pr.is_active, true))
      OR (p_scope = 'partial' AND pr.id = ANY(p_product_ids))
    );
  GET DIAGNOSTICS v_lines = ROW_COUNT;
  IF v_lines = 0 THEN
    RAISE EXCEPTION 'Aucun produit à inventorier dans cette boutique' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.user_activity_logs (user_id, organization_id, action, description, metadata)
  VALUES (
    v_actor, v_org, 'stock_adjusted'::public.app_activity_action,
    'Ouverture de l''inventaire ' || v_number,
    jsonb_build_object('inventory_count_id', v_id, 'event', 'started', 'scope', p_scope, 'lines', v_lines)
  );
  RETURN v_id;
END;
$function$;

-- p_lines: [{"product_id": uuid, "counted_quantity": "12" | 12 | null}, ...]
-- A null counted_quantity clears the line. Recounting a line replaces its
-- count and refreshes expected_quantity to the stock at the new count.
CREATE OR REPLACE FUNCTION public.record_inventory_count(p_count_id uuid, p_lines jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_org uuid := public.inventory_count_guard();
  v_actor uuid := auth.uid();
  v_count public.inventory_counts%ROWTYPE;
  v_entry jsonb;
  v_product uuid;
  v_raw jsonb;
  v_qty integer;
  v_stock integer;
  v_done integer := 0;
BEGIN
  SELECT * INTO v_count FROM public.inventory_counts
  WHERE id = p_count_id AND organization_id = v_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inventaire non autorisé' USING ERRCODE = '42501';
  END IF;
  IF v_count.status <> 'in_progress' THEN
    RAISE EXCEPTION 'Inventaire clôturé' USING ERRCODE = '22023';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) = 0 THEN
    RAISE EXCEPTION 'Aucune ligne de comptage' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_lines) > 1000 THEN
    RAISE EXCEPTION 'Trop de lignes dans un seul envoi (1000 maximum)' USING ERRCODE = '22023';
  END IF;

  FOR v_entry IN SELECT value FROM jsonb_array_elements(p_lines)
  LOOP
    BEGIN
      v_product := (v_entry ->> 'product_id')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'Produit invalide' USING ERRCODE = '22P02';
    END;
    IF v_product IS NULL THEN
      RAISE EXCEPTION 'Produit invalide' USING ERRCODE = '22P02';
    END IF;
    v_raw := v_entry -> 'counted_quantity';
    IF NOT EXISTS (
      SELECT 1 FROM public.inventory_count_lines l WHERE l.count_id = p_count_id AND l.product_id = v_product
    ) THEN
      RAISE EXCEPTION 'Produit absent de cet inventaire' USING ERRCODE = '22023';
    END IF;

    IF v_raw IS NULL OR jsonb_typeof(v_raw) = 'null' THEN
      UPDATE public.inventory_count_lines
      SET counted_quantity = NULL, expected_quantity = NULL, counted_by = NULL, counted_at = NULL
      WHERE count_id = p_count_id AND product_id = v_product;
    ELSE
      v_qty := public.inventory_count_quantity(v_raw #>> '{}');
      SELECT pr.stock_quantity INTO v_stock
      FROM public.products pr
      WHERE pr.id = v_product AND pr.organization_id = v_org AND pr.store_id = v_count.store_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Produit hors boutique' USING ERRCODE = '42501';
      END IF;
      UPDATE public.inventory_count_lines
      SET counted_quantity = v_qty, expected_quantity = v_stock, counted_by = v_actor, counted_at = now()
      WHERE count_id = p_count_id AND product_id = v_product;
    END IF;
    v_done := v_done + 1;
  END LOOP;
  RETURN v_done;
END;
$function$;

CREATE OR REPLACE FUNCTION public.complete_inventory_count(p_count_id uuid, p_uncounted text DEFAULT 'keep')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_org uuid := public.inventory_count_guard();
  v_actor uuid := auth.uid();
  v_count public.inventory_counts%ROWTYPE;
  v_line record;
  v_stock integer;
  v_delta integer;
  v_new integer;
  v_applied integer;
  v_adjusted integer := 0;
  v_counted integer := 0;
  v_zeroed integer := 0;
  v_var_qty integer := 0;
  v_var_value numeric(14,2) := 0;
BEGIN
  IF p_uncounted IS NULL OR p_uncounted NOT IN ('keep', 'zero') THEN
    RAISE EXCEPTION 'Traitement des produits non comptés invalide' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_count FROM public.inventory_counts
  WHERE id = p_count_id AND organization_id = v_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inventaire non autorisé' USING ERRCODE = '42501';
  END IF;
  IF v_count.status <> 'in_progress' THEN
    RAISE EXCEPTION 'Inventaire clôturé' USING ERRCODE = '22023';
  END IF;
  IF p_uncounted = 'keep' AND NOT EXISTS (
    SELECT 1 FROM public.inventory_count_lines l WHERE l.count_id = p_count_id AND l.counted_quantity IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Aucun produit compté' USING ERRCODE = '22023';
  END IF;

  FOR v_line IN
    SELECT l.id, l.product_id, l.unit_cost, l.expected_quantity, l.counted_quantity
    FROM public.inventory_count_lines l
    WHERE l.count_id = p_count_id AND l.product_id IS NOT NULL
      AND (l.counted_quantity IS NOT NULL OR p_uncounted = 'zero')
    ORDER BY l.product_id
  LOOP
    SELECT pr.stock_quantity INTO v_stock
    FROM public.products pr
    WHERE pr.id = v_line.product_id AND pr.organization_id = v_org AND pr.store_id = v_count.store_id
    FOR UPDATE;
    IF NOT FOUND THEN
      -- Product moved out of the store since the count: leave it untouched.
      UPDATE public.inventory_count_lines SET applied_delta = 0 WHERE id = v_line.id;
      CONTINUE;
    END IF;

    IF v_line.counted_quantity IS NOT NULL THEN
      v_counted := v_counted + 1;
      v_delta := v_line.counted_quantity - v_line.expected_quantity;
    ELSE
      v_zeroed := v_zeroed + 1;
      v_delta := -v_stock;
    END IF;
    v_new := greatest(v_stock + v_delta, 0);
    v_applied := v_new - v_stock;

    IF v_applied <> 0 THEN
      UPDATE public.products
      SET stock_quantity = v_new, updated_at = now()
      WHERE id = v_line.product_id AND organization_id = v_org AND store_id = v_count.store_id;
      INSERT INTO public.stock_movements (
        user_id, product_id, type, quantity, previous_quantity, new_quantity,
        reason, organization_id, store_id
      ) VALUES (
        v_actor, v_line.product_id, 'inventory_count', v_applied, v_stock, v_new,
        'Inventaire ' || v_count.count_number, v_org, v_count.store_id
      );
      v_adjusted := v_adjusted + 1;
      v_var_qty := v_var_qty + v_applied;
      v_var_value := v_var_value + v_applied * coalesce(v_line.unit_cost, 0);
    END IF;
    UPDATE public.inventory_count_lines SET applied_delta = v_applied WHERE id = v_line.id;
  END LOOP;

  UPDATE public.inventory_counts
  SET status = 'completed', completed_by = v_actor, completed_at = now(),
      uncounted_policy = p_uncounted, adjusted_lines = v_adjusted,
      variance_quantity = v_var_qty, variance_value = v_var_value
  WHERE id = p_count_id;

  INSERT INTO public.user_activity_logs (user_id, organization_id, action, description, metadata)
  VALUES (
    v_actor, v_org, 'stock_adjusted'::public.app_activity_action,
    'Clôture de l''inventaire ' || v_count.count_number,
    jsonb_build_object('inventory_count_id', p_count_id, 'event', 'completed',
      'adjusted_lines', v_adjusted, 'variance_quantity', v_var_qty, 'variance_value', v_var_value)
  );

  RETURN jsonb_build_object(
    'counted_lines', v_counted, 'zeroed_lines', v_zeroed, 'adjusted_lines', v_adjusted,
    'variance_quantity', v_var_qty, 'variance_value', v_var_value
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.cancel_inventory_count(p_count_id uuid, p_reason text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_org uuid := public.inventory_count_guard();
  v_actor uuid := auth.uid();
  v_count public.inventory_counts%ROWTYPE;
BEGIN
  SELECT * INTO v_count FROM public.inventory_counts
  WHERE id = p_count_id AND organization_id = v_org
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inventaire non autorisé' USING ERRCODE = '42501';
  END IF;
  IF v_count.status <> 'in_progress' THEN
    RAISE EXCEPTION 'Inventaire clôturé' USING ERRCODE = '22023';
  END IF;
  UPDATE public.inventory_counts
  SET status = 'cancelled', cancelled_by = v_actor, cancelled_at = now(),
      cancel_reason = left(nullif(btrim(p_reason), ''), 500)
  WHERE id = p_count_id;
  INSERT INTO public.user_activity_logs (user_id, organization_id, action, description, metadata)
  VALUES (
    v_actor, v_org, 'stock_adjusted'::public.app_activity_action,
    'Annulation de l''inventaire ' || v_count.count_number,
    jsonb_build_object('inventory_count_id', p_count_id, 'event', 'cancelled')
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.inventory_count_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.inventory_count_quantity(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.start_inventory_count(uuid, text, uuid[], boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_inventory_count(uuid, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.complete_inventory_count(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_inventory_count(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_inventory_count(uuid, text, uuid[], boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_inventory_count(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_inventory_count(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_inventory_count(uuid, text) TO authenticated;
