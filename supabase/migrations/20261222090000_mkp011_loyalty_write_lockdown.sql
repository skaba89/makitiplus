-- MKP-011 — Fidélité : les points ne s'écrivent plus en direct.
--
-- Avant : les politiques RLS d'origine (20260702180000) laissaient tout membre
-- de l'organisation, vendeur compris, faire via l'API REST :
--   - UPDATE loyalty_accounts (points_balance modifiable à volonté) ;
--   - INSERT loyalty_accounts / loyalty_transactions (points fabriqués) ;
--   - INSERT / UPDATE / DELETE loyalty_rewards.
-- Aucun écran ne s'en sert : la caisse passe par earn_loyalty_points_for_sale
-- (SECURITY DEFINER, idempotente par numéro de vente, G14).
--
-- Après :
--   - comptes et mouvements de points : lecture seule pour les membres,
--     écriture uniquement par les fonctions SECURITY DEFINER ;
--   - récompenses : écriture réservée aux administrateurs et gérants de
--     l'organisation (ou super admin).
--
-- Idempotent (rejouable). Non destructif : aucune donnée supprimée, aucune fonction supprimée.
-- Réversible : recréer les politiques d'origine (voir 20260702180000).

DROP POLICY IF EXISTS "la_insert_org" ON public.loyalty_accounts;
DROP POLICY IF EXISTS "la_update_org" ON public.loyalty_accounts;
DROP POLICY IF EXISTS "lt_insert_org" ON public.loyalty_transactions;

DROP POLICY IF EXISTS "lr_insert_org" ON public.loyalty_rewards;
DROP POLICY IF EXISTS "lr_update_org" ON public.loyalty_rewards;
DROP POLICY IF EXISTS "lr_delete_org" ON public.loyalty_rewards;
DROP POLICY IF EXISTS "lr_insert_staff" ON public.loyalty_rewards;
DROP POLICY IF EXISTS "lr_update_staff" ON public.loyalty_rewards;
DROP POLICY IF EXISTS "lr_delete_staff" ON public.loyalty_rewards;

CREATE POLICY "lr_insert_staff" ON public.loyalty_rewards
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_super_admin()
    OR (
      organization_id = public.get_user_organization_id()
      AND (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'manager'))
    )
  );

CREATE POLICY "lr_update_staff" ON public.loyalty_rewards
  FOR UPDATE TO authenticated
  USING (
    public.is_super_admin()
    OR (
      organization_id = public.get_user_organization_id()
      AND (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'manager'))
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      organization_id = public.get_user_organization_id()
      AND (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'manager'))
    )
  );

CREATE POLICY "lr_delete_staff" ON public.loyalty_rewards
  FOR DELETE TO authenticated
  USING (
    public.is_super_admin()
    OR (
      organization_id = public.get_user_organization_id()
      AND (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'manager'))
    )
  );

-- Ceinture et bretelles : pas de droit d'écriture table pour anon, ni
-- d'écriture directe des points pour authenticated (la RLS reste active).
REVOKE INSERT, UPDATE, DELETE ON public.loyalty_accounts FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.loyalty_transactions FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.loyalty_rewards FROM anon;
