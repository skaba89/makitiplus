-- MKP-P0-006 — exact stock ledger and concurrency-safe credit payments.
--
-- 1. adjust_product_stock: UPDATE ... RETURNING sees the NEW row, so an
--    'adjustment' recorded previous = new and a delta of 0; a clamped 'loss'
--    recorded more units lost than existed. The previous quantity is now read
--    under a row lock before the write, and the delta is always new - previous.
-- 2. process_credit_payment: the balance was checked without a lock and the
--    write clamped to zero, so two simultaneous payments could both be
--    accepted. The check and the write are now one atomic UPDATE.
--
-- Signatures, return types, messages and grants are unchanged (CREATE OR
-- REPLACE). No stored row is rewritten. Rollback: re-apply the previous bodies.

CREATE OR REPLACE FUNCTION public.adjust_product_stock(p_product_id uuid, p_type text, p_quantity integer, p_reason text DEFAULT NULL::text)
RETURNS TABLE(new_quantity integer, previous_quantity integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_previous_stock INTEGER;
  v_new_stock INTEGER;
  v_user_id UUID;
  v_org_id UUID;
BEGIN
  v_user_id := auth.uid();
  v_org_id := public.get_user_organization_id();

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Non authentifié';
  END IF;
  IF v_org_id IS NULL THEN
    RAISE EXCEPTION 'Organisation introuvable';
  END IF;
  IF p_type IS NULL OR p_type NOT IN ('restock', 'loss', 'adjustment') THEN
    RAISE EXCEPTION 'Type d''ajustement invalide : %. Utilisez restock, loss ou adjustment.', p_type;
  END IF;
  IF p_quantity IS NULL OR p_quantity < 0 THEN
    RAISE EXCEPTION 'La quantité doit être positive.';
  END IF;

  SELECT p.stock_quantity INTO v_previous_stock
  FROM public.products p
  WHERE p.id = p_product_id AND p.organization_id = v_org_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Produit introuvable ou hors de votre organisation : %', p_product_id;
  END IF;

  v_new_stock := CASE p_type
    WHEN 'restock' THEN v_previous_stock + p_quantity
    WHEN 'loss' THEN GREATEST(v_previous_stock - p_quantity, 0)
    ELSE p_quantity
  END;

  UPDATE public.products
  SET stock_quantity = v_new_stock, updated_at = NOW()
  WHERE id = p_product_id AND organization_id = v_org_id;

  INSERT INTO public.stock_movements (
    product_id, type, quantity, previous_quantity, new_quantity,
    reason, user_id, organization_id
  ) VALUES (
    p_product_id, p_type, v_new_stock - v_previous_stock, v_previous_stock, v_new_stock,
    p_reason, v_user_id, v_org_id
  );

  RETURN QUERY SELECT v_new_stock, v_previous_stock;
END;
$function$;

CREATE OR REPLACE FUNCTION public.process_credit_payment(p_customer_id uuid, p_amount numeric, p_description text DEFAULT 'Paiement de crédit'::text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id UUID;
  v_org_id UUID;
BEGIN
  v_user_id := auth.uid();
  v_org_id := public.get_user_organization_id();

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Non authentifié';
  END IF;
  IF v_org_id IS NULL THEN
    RAISE EXCEPTION 'Organisation introuvable';
  END IF;
  -- 'NaN' compares greater than every number in PostgreSQL: refuse it explicitly.
  IF p_amount IS NULL OR p_amount = 'NaN'::numeric OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Le montant doit être supérieur à 0';
  END IF;

  -- A concurrent payment blocks here, then re-evaluates the balance it left.
  UPDATE public.customers
  SET total_credit = total_credit - p_amount, updated_at = NOW()
  WHERE id = p_customer_id AND organization_id = v_org_id AND total_credit >= p_amount;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Crédit insuffisant ou client introuvable';
  END IF;

  INSERT INTO public.customer_credits (
    user_id, organization_id, customer_id, amount, type, description
  ) VALUES (
    v_user_id, v_org_id, p_customer_id, p_amount, 'payment', p_description
  );
END;
$function$;
