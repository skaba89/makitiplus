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

NOTIFY pgrst, 'reload schema';
