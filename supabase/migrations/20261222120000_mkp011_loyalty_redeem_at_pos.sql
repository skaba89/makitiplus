-- MKP-011 partie 2 — utiliser ses points de fidélité en remise à la caisse.
--
-- Principe :
--   - le commerce fixe la valeur d'un point (GNF) ; sans valeur, l'utilisation
--     des points est désactivée (défaut) ;
--   - la remise fidélité est distincte de la remise manuelle : elle ne compte
--     pas dans le plafond de remise du vendeur (G15), qui ne voit que
--     discount_amount ;
--   - create_sale_redeeming_loyalty crée la vente (create_sale_with_limit,
--     inchangée) PUIS débite les points dans la même transaction : si l'un
--     échoue, rien n'est enregistré ;
--   - rejeu idempotent par numéro de vente : un seul débit par vente, conflit
--     23505 si le nombre de points diffère ;
--   - les colonnes fidélité de sales ne s'écrivent que par cette fonction.
--
-- Non destructif (colonnes ajoutées avec défaut, aucune suppression),
-- idempotent (rejouable).

ALTER TABLE public.loyalty_program_settings
  ADD COLUMN IF NOT EXISTS point_value_minor integer;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'loyalty_program_settings_point_value_check') THEN
    ALTER TABLE public.loyalty_program_settings
      ADD CONSTRAINT loyalty_program_settings_point_value_check
      CHECK (point_value_minor IS NULL OR point_value_minor BETWEEN 1 AND 1000000);
  END IF;
END $$;

ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS loyalty_points_redeemed integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS loyalty_discount_amount numeric(14,2) NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sales_loyalty_redeem_nonneg_check') THEN
    ALTER TABLE public.sales
      ADD CONSTRAINT sales_loyalty_redeem_nonneg_check
      CHECK (loyalty_points_redeemed >= 0 AND loyalty_discount_amount >= 0);
  END IF;
END $$;

-- Un seul débit de points par numéro de vente dans une organisation.
CREATE UNIQUE INDEX IF NOT EXISTS loyalty_redeem_org_sale_number_uidx
  ON public.loyalty_transactions (organization_id, sale_number)
  WHERE type = 'redeem' AND sale_number IS NOT NULL;

-- Les colonnes fidélité d'une vente ne s'écrivent que par
-- create_sale_redeeming_loyalty (drapeau local à la transaction, posé par
-- cette fonction ; un client REST ne peut pas le poser).
CREATE OR REPLACE FUNCTION public.guard_sale_loyalty_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $fn$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF COALESCE(NEW.loyalty_points_redeemed, 0) = 0 AND COALESCE(NEW.loyalty_discount_amount, 0) = 0 THEN
      RETURN NEW;
    END IF;
  ELSIF NEW.loyalty_points_redeemed IS NOT DISTINCT FROM OLD.loyalty_points_redeemed
    AND NEW.loyalty_discount_amount IS NOT DISTINCT FROM OLD.loyalty_discount_amount THEN
    RETURN NEW;
  END IF;
  IF current_setting('makitiplus.loyalty_redeem_writer', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'remise_fidelite_reservee' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS sales_guard_loyalty_columns ON public.sales;
CREATE TRIGGER sales_guard_loyalty_columns
  BEFORE INSERT OR UPDATE OF loyalty_points_redeemed, loyalty_discount_amount ON public.sales
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_sale_loyalty_columns();

-- Réglage de la valeur d'un point (admin, gérant, comptable — comme le taux).
CREATE OR REPLACE FUNCTION public.set_loyalty_point_value(p_point_value_minor integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_org uuid;
BEGIN
  PERFORM public.assert_payment_reminder_staff();
  v_org := public.get_user_organization_id();
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  IF p_point_value_minor IS NOT NULL AND (p_point_value_minor < 1 OR p_point_value_minor > 1000000) THEN
    RAISE EXCEPTION 'invalid_amount';
  END IF;

  INSERT INTO public.loyalty_program_settings (organization_id, point_value_minor)
  VALUES (v_org, p_point_value_minor)
  ON CONFLICT (organization_id) DO UPDATE
  SET point_value_minor = EXCLUDED.point_value_minor,
      updated_at = now();

  RETURN jsonb_build_object('ok', true, 'point_value_minor', p_point_value_minor);
END;
$fn$;

-- Client fidélité résolu par téléphone (correspondance unique) dans l'org.
CREATE OR REPLACE FUNCTION public.resolve_loyalty_customer_by_phone(p_org uuid, p_phone text)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_ids uuid[];
BEGIN
  IF p_org IS NULL OR p_phone IS NULL OR btrim(p_phone) = '' THEN
    RETURN NULL;
  END IF;
  SELECT array_agg(id) INTO v_ids
  FROM public.customers
  WHERE organization_id = p_org AND btrim(phone) = btrim(p_phone);
  IF v_ids IS NULL OR array_length(v_ids, 1) <> 1 THEN
    RETURN NULL;
  END IF;
  RETURN v_ids[1];
END;
$fn$;

-- Solde utilisable à la caisse pour un téléphone client.
CREATE OR REPLACE FUNCTION public.get_loyalty_redeem_quote(p_customer_phone text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_org uuid;
  v_enabled boolean;
  v_value integer;
  v_customer uuid;
  v_balance integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  v_org := public.get_user_organization_id();
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT enabled, point_value_minor INTO v_enabled, v_value
  FROM public.loyalty_program_settings WHERE organization_id = v_org;
  IF NOT COALESCE(v_enabled, false) OR v_value IS NULL THEN
    RETURN jsonb_build_object('available', false, 'reason', 'redeem_disabled');
  END IF;

  v_customer := public.resolve_loyalty_customer_by_phone(v_org, p_customer_phone);
  IF v_customer IS NULL THEN
    RETURN jsonb_build_object('available', false, 'reason', 'customer_unresolved');
  END IF;

  SELECT points_balance INTO v_balance
  FROM public.loyalty_accounts
  WHERE organization_id = v_org AND customer_id = v_customer;

  RETURN jsonb_build_object(
    'available', COALESCE(v_balance, 0) > 0,
    'reason', CASE WHEN COALESCE(v_balance, 0) > 0 THEN 'ok' ELSE 'no_points' END,
    'balance', COALESCE(v_balance, 0),
    'point_value_minor', v_value
  );
END;
$fn$;

-- Vente + débit de points, atomiques. Mêmes arguments que
-- create_sale_with_limit, plus p_loyalty_points. p_total_amount est le total
-- APRÈS remise fidélité ; p_discount_amount reste la seule remise manuelle.
CREATE OR REPLACE FUNCTION public.create_sale_redeeming_loyalty(
  p_loyalty_points INTEGER,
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
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_org uuid;
  v_enabled boolean;
  v_value integer;
  v_customer uuid;
  v_account uuid;
  v_balance integer;
  v_existing integer;
  v_loyalty_amount numeric;
  v_sale_id uuid;
  v_new_balance integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Utilisateur non authentifié' USING ERRCODE = '42501';
  END IF;
  v_org := public.get_user_organization_id();
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'Organisation introuvable' USING ERRCODE = '42501';
  END IF;
  IF p_loyalty_points IS NULL OR p_loyalty_points < 1 THEN
    RAISE EXCEPTION 'points_invalides' USING ERRCODE = '22023';
  END IF;
  IF p_payment_method = 'credit' THEN
    RAISE EXCEPTION 'points_et_credit_incompatibles' USING ERRCODE = '22023';
  END IF;

  SELECT enabled, point_value_minor INTO v_enabled, v_value
  FROM public.loyalty_program_settings WHERE organization_id = v_org;
  IF NOT COALESCE(v_enabled, false) OR v_value IS NULL THEN
    RAISE EXCEPTION 'fidelite_desactivee' USING ERRCODE = '22023';
  END IF;

  v_customer := public.resolve_loyalty_customer_by_phone(v_org, p_customer_phone);
  IF v_customer IS NULL THEN
    RAISE EXCEPTION 'client_fidelite_introuvable' USING ERRCODE = '22023';
  END IF;

  v_loyalty_amount := p_loyalty_points::numeric * v_value;
  IF p_total_amount IS NULL OR p_total_amount < 0 THEN
    RAISE EXCEPTION 'montant_invalide' USING ERRCODE = '22023';
  END IF;
  -- La remise fidélité ne dépasse jamais ce qui restait à payer.
  IF v_loyalty_amount > COALESCE(p_subtotal, 0) + COALESCE(p_tax_amount, 0) - COALESCE(p_discount_amount, 0) THEN
    RAISE EXCEPTION 'remise_fidelite_excessive' USING ERRCODE = '22023';
  END IF;
  -- Le total envoyé doit tenir compte de la valeur ACTUELLE du point : si le
  -- réglage a changé depuis l'affichage en caisse, la vente est refusée.
  IF abs(p_total_amount - (COALESCE(p_subtotal, 0) + COALESCE(p_tax_amount, 0)
         - COALESCE(p_discount_amount, 0) - v_loyalty_amount)) >= 0.01 THEN
    RAISE EXCEPTION 'total_fidelite_incoherent' USING ERRCODE = '22023';
  END IF;

  -- 1. La vente (idempotente par numéro de vente, inchangée).
  v_sale_id := public.create_sale_with_limit(
    p_sale_number, p_subtotal, p_total_amount, p_items, p_tax_amount,
    p_payment_method, p_amount_paid, p_change_amount, p_customer_name,
    p_customer_phone, p_seller_name, p_discount_amount, p_store_id,
    p_payment_reference, p_payments
  );

  -- 2. Le compte de points, verrouillé.
  SELECT id, points_balance INTO v_account, v_balance
  FROM public.loyalty_accounts
  WHERE organization_id = v_org AND customer_id = v_customer
  FOR UPDATE;

  -- Rejeu : le débit de cette vente existe déjà.
  SELECT -points INTO v_existing
  FROM public.loyalty_transactions
  WHERE organization_id = v_org AND sale_number = p_sale_number AND type = 'redeem';
  IF v_existing IS NOT NULL THEN
    IF v_existing <> p_loyalty_points THEN
      RAISE EXCEPTION 'Conflit de rejeu des points' USING ERRCODE = '23505';
    END IF;
    RETURN v_sale_id;
  END IF;

  IF v_account IS NULL OR v_balance < p_loyalty_points THEN
    RAISE EXCEPTION 'points_insuffisants' USING ERRCODE = '22023';
  END IF;
  v_new_balance := v_balance - p_loyalty_points;

  UPDATE public.loyalty_accounts
  SET points_balance = v_new_balance
  WHERE id = v_account;

  INSERT INTO public.loyalty_transactions (
    organization_id, account_id, customer_id, type, points, balance_after,
    description, sale_id, sale_number, amount_minor, created_by
  ) VALUES (
    v_org, v_account, v_customer, 'redeem', -p_loyalty_points, v_new_balance,
    'sale_redeem', v_sale_id, p_sale_number, v_loyalty_amount::bigint, auth.uid()
  );

  PERFORM set_config('makitiplus.loyalty_redeem_writer', 'on', true);
  UPDATE public.sales
  SET loyalty_points_redeemed = p_loyalty_points,
      loyalty_discount_amount = v_loyalty_amount
  WHERE id = v_sale_id AND organization_id = v_org;
  PERFORM set_config('makitiplus.loyalty_redeem_writer', 'off', true);

  RETURN v_sale_id;
END;
$fn$;

REVOKE ALL ON FUNCTION public.guard_sale_loyalty_columns() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.resolve_loyalty_customer_by_phone(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_loyalty_point_value(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_loyalty_redeem_quote(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_sale_redeeming_loyalty(
  INTEGER, TEXT, NUMERIC, NUMERIC, JSONB, NUMERIC, TEXT, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, NUMERIC, UUID, TEXT, JSONB
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.set_loyalty_point_value(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_loyalty_redeem_quote(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_sale_redeeming_loyalty(
  INTEGER, TEXT, NUMERIC, NUMERIC, JSONB, NUMERIC, TEXT, NUMERIC, NUMERIC, TEXT, TEXT, TEXT, NUMERIC, UUID, TEXT, JSONB
) TO authenticated;
