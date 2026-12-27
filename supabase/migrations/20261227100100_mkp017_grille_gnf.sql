-- MKP-017 (#97) : grille commerciale en francs guinéens (décision du 27/12/2026).
--
--   Essentiel   195 000 GNF/mois   1 950 000 GNF/an   1 magasin,  2 utilisateurs
--   Croissance  390 000 GNF/mois   3 900 000 GNF/an   3 magasins, 10 utilisateurs
--   Enterprise  665 000 GNF/mois   6 650 000 GNF/an   illimité
--
-- Le forfait pilote et l'essai restent utilisables (abonnements existants,
-- affectation par le super_admin) mais ne sont plus proposés au public.
-- Aucun abonnement n'est modifié. Idempotent.

-- 1. Offre publique ou non ────────────────────────────────────────────────
ALTER TABLE public.plans ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT FALSE;
COMMENT ON COLUMN public.plans.is_public IS
  'Forfait proposé au public (page Tarifs, choix du forfait). is_active : forfait affectable.';

-- 2. Grille ───────────────────────────────────────────────────────────────
INSERT INTO public.plans (
  id, name, description, price_monthly, price_yearly, currency,
  max_stores, max_users, max_products, max_sales_per_month,
  has_advanced_reports, has_exports, has_supplier_management,
  has_offline_advanced, has_custom_branding, has_multi_currency,
  has_api_access, has_priority_support, has_ai_assistant,
  has_loyalty_program, sort_order, is_active, is_public
) VALUES (
  'essentiel', 'Essentiel', 'Pour les petites boutiques — caisse, stock et crédit client',
  195000, 1950000, 'GNF',
  1, 2, 2000, NULL,
  FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE,
  2, TRUE, TRUE
) ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  price_monthly = EXCLUDED.price_monthly,
  price_yearly = EXCLUDED.price_yearly,
  currency = EXCLUDED.currency,
  max_stores = EXCLUDED.max_stores,
  max_users = EXCLUDED.max_users,
  max_products = EXCLUDED.max_products,
  max_sales_per_month = EXCLUDED.max_sales_per_month,
  sort_order = EXCLUDED.sort_order,
  is_active = TRUE,
  is_public = TRUE,
  updated_at = NOW();

UPDATE public.plans SET
  price_monthly = 390000, price_yearly = 3900000, currency = 'GNF',
  max_stores = 3, max_users = 10, max_products = 20000, max_sales_per_month = NULL,
  has_supplier_management = TRUE, has_advanced_reports = TRUE, has_exports = TRUE,
  sort_order = 3, is_active = TRUE, is_public = TRUE, updated_at = NOW()
WHERE id = 'croissance';

UPDATE public.plans SET
  price_monthly = 665000, price_yearly = 6650000, currency = 'GNF',
  max_stores = NULL, max_users = NULL, max_products = NULL, max_sales_per_month = NULL,
  has_loyalty_program = TRUE, has_ai_assistant = TRUE, has_priority_support = TRUE,
  sort_order = 4, is_active = TRUE, is_public = TRUE, updated_at = NOW()
WHERE id = 'enterprise';

-- Essai de 14 jours (durée posée par auto_create_starter_subscription).
UPDATE public.plans SET
  currency = 'GNF', sort_order = 1, is_active = TRUE, is_public = FALSE, updated_at = NOW()
WHERE id = 'starter';

UPDATE public.plans SET is_public = FALSE, updated_at = NOW()
WHERE id = 'pilot_national';

-- 3. Fonctions de base ouvertes à Essentiel (feature_flags fait autorité) ──
UPDATE public.feature_flags
SET allowed_plans = array_append(allowed_plans, 'essentiel')
WHERE feature_key IN ('pos', 'stock_management', 'customer_credit', 'basic_reports')
  AND NOT ('essentiel' = ANY(allowed_plans));

-- 4. Liste publique ───────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_plans()
RETURNS SETOF public.plans
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  RETURN QUERY SELECT * FROM public.plans
    WHERE is_active = TRUE AND is_public = TRUE ORDER BY sort_order;
END;
$$;

-- 5. Lecture directe : public = offres publiques ; un membre voit aussi son
--    propre forfait ; le super_admin voit tout (affectation manuelle).
DROP POLICY IF EXISTS "Plans are publicly readable" ON public.plans;
DROP POLICY IF EXISTS plans_select_public ON public.plans;
CREATE POLICY plans_select_public ON public.plans
  FOR SELECT TO anon, authenticated USING (is_public);
DROP POLICY IF EXISTS plans_select_own_or_admin ON public.plans;
CREATE POLICY plans_select_own_or_admin ON public.plans
  FOR SELECT TO authenticated USING (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.subscriptions s
      WHERE s.plan_id = plans.id
        AND s.organization_id = public.get_user_organization_id()
    )
  );

-- 6. Activation manuelle (Mobile Money, espèces, virement) ─────────────────
--    organizations.subscription_plan est un enum : l'écriture d'un TEXT était
--    refusée (42804). Même contrat et mêmes contrôles ; seul le cache change.
--    'pilot_national' n'existe pas dans l'enum : le cache est alors conservé,
--    la table subscriptions fait autorité.
CREATE OR REPLACE FUNCTION public.admin_update_organization_subscription(
  p_organization_id UUID,
  p_plan_id TEXT,
  p_duration TEXT DEFAULT '1_month',
  p_payment_reference TEXT DEFAULT NULL,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old_plan_id TEXT;
  v_old_status TEXT;
  v_new_period_end TIMESTAMPTZ;
  v_event_type TEXT;
  v_duration_interval INTERVAL;
  v_result JSONB;
BEGIN
  -- Guard: Only super_admin can call this
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Accès refusé : seuls les super_admin peuvent modifier les abonnements.';
  END IF;

  -- Validate plan_id
  IF NOT EXISTS (SELECT 1 FROM public.plans WHERE id = p_plan_id AND is_active = TRUE) THEN
    RAISE EXCEPTION 'Plan invalide : % n''existe pas ou est inactif.', p_plan_id;
  END IF;

  -- Validate duration
  CASE p_duration
    WHEN '1_month'  THEN v_duration_interval := INTERVAL '1 month';
    WHEN '3_months' THEN v_duration_interval := INTERVAL '3 months';
    WHEN '6_months' THEN v_duration_interval := INTERVAL '6 months';
    WHEN '1_year'   THEN v_duration_interval := INTERVAL '1 year';
    ELSE RAISE EXCEPTION 'Durée invalide : %. Valeurs acceptées : 1_month, 3_months, 6_months, 1_year.', p_duration;
  END CASE;

  -- Validate organization exists
  IF NOT EXISTS (SELECT 1 FROM public.organizations WHERE id = p_organization_id) THEN
    RAISE EXCEPTION 'Organisation introuvable : %', p_organization_id;
  END IF;

  -- Get current subscription info
  SELECT plan_id, status INTO v_old_plan_id, v_old_status
  FROM public.subscriptions
  WHERE organization_id = p_organization_id
  ORDER BY created_at DESC
  LIMIT 1;

  -- Calculate new period end
  v_new_period_end := NOW() + v_duration_interval;

  -- Determine event type
  IF v_old_plan_id IS NULL THEN
    v_event_type := 'created';
  ELSIF v_old_plan_id = p_plan_id THEN
    v_event_type := 'renewed';
  ELSIF
    (SELECT sort_order FROM public.plans WHERE id = p_plan_id)
    >
    (SELECT sort_order FROM public.plans WHERE id = v_old_plan_id)
  THEN
    v_event_type := 'upgraded';
  ELSE
    v_event_type := 'downgraded';
  END IF;

  -- Upsert subscription
  INSERT INTO public.subscriptions (
    organization_id, plan_id, status,
    current_period_start, current_period_end,
    trial_ends_at, grace_period_ends_at, cancelled_at
  ) VALUES (
    p_organization_id, p_plan_id, 'active',
    NOW(), v_new_period_end,
    NULL, NULL, NULL
  )
  ON CONFLICT (organization_id) DO UPDATE SET
    plan_id = EXCLUDED.plan_id,
    status = 'active',
    current_period_start = NOW(),
    current_period_end = EXCLUDED.current_period_end,
    trial_ends_at = NULL,
    grace_period_ends_at = NULL,
    cancelled_at = NULL,
    updated_at = NOW();

  -- Update organizations cache columns (WITHOUT subscription_status which may not exist)
  UPDATE public.organizations
  SET
    subscription_plan = CASE
      WHEN p_plan_id = ANY (enum_range(NULL::public.subscription_plan)::text[])
        THEN p_plan_id::public.subscription_plan
      ELSE subscription_plan
    END,
    subscription_expires_at = v_new_period_end,
    updated_at = NOW()
  WHERE id = p_organization_id;

  -- Also set subscription_status if the column exists
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'organizations' AND column_name = 'subscription_status'
  ) THEN
    UPDATE public.organizations
    SET subscription_status = 'active'
    WHERE id = p_organization_id;
  END IF;

  -- Audit log
  INSERT INTO public.subscription_events (
    organization_id, event_type,
    from_plan, to_plan,
    performed_by,
    metadata
  ) VALUES (
    p_organization_id, v_event_type,
    v_old_plan_id, p_plan_id,
    auth.uid(),
    jsonb_build_object(
      'duration', p_duration,
      'new_period_end', v_new_period_end,
      'payment_reference', p_payment_reference,
      'reason', p_reason,
      'old_status', v_old_status
    )
  );

  -- Return result
  v_result := jsonb_build_object(
    'success', TRUE,
    'organization_id', p_organization_id,
    'plan_id', p_plan_id,
    'event_type', v_event_type,
    'from_plan', v_old_plan_id,
    'period_end', v_new_period_end,
    'duration', p_duration
  );

  RETURN v_result;
END;
$$;

NOTIFY pgrst, 'reload schema';
