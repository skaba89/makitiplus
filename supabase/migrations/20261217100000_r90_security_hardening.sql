-- R90-18 — Durcissement sécurité (audit du 17 décembre 2026)
--
-- 1. RPC héritées sans contrôle de tenant, jamais appelées par le client :
--    retrait du droit d'exécution pour PUBLIC / anon / authenticated.
--    - decrement_stock(uuid, integer) : UPDATE products par id, sans contrôle
--      d'organisation (écriture inter-tenant possible).
--    - earn_loyalty_points(uuid, uuid, numeric, numeric) : montant fourni
--      par le client (points fabriqués), client non rattaché à l'org.
--    - redeem_loyalty_points(uuid, integer, uuid, text) : points négatifs
--      acceptés (crédit de points), reward mise à jour sans filtre d'org.
--    Les fonctions restent en place (aucune suppression) : une fonction
--    SECURITY DEFINER qui les appellerait garde ses droits de propriétaire.
--    Le parcours fidélité en caisse utilise earn_loyalty_points_for_sale (G14).
--
-- 2. Toutes les fonctions SECURITY DEFINER du schéma public reçoivent un
--    search_path explicite (public, extensions si présent, pg_temp) quand
--    elles n'en ont pas. Même résolution des noms que le search_path par
--    défaut de Supabase, sans la porte d'entrée « objet homonyme ».
--
-- 3. user_activity_logs : l'INSERT client ne peut plus écrire dans une autre
--    organisation que la sienne (organization_id forgé).
--
-- Idempotent, sans perte de données, réversible (GRANT / ALTER FUNCTION
-- RESET search_path / ancienne politique).

-- 1. ─────────────────────────────────────────────────────────────────────
DO $$
DECLARE
  sig text;
BEGIN
  FOREACH sig IN ARRAY ARRAY[
    'public.decrement_stock(uuid, integer)',
    'public.earn_loyalty_points(uuid, uuid, numeric, numeric)',
    'public.redeem_loyalty_points(uuid, integer, uuid, text)'
  ] LOOP
    IF to_regprocedure(sig) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', sig);
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon', sig);
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM authenticated', sig);
      END IF;
    END IF;
  END LOOP;
END $$;

-- 2. ─────────────────────────────────────────────────────────────────────
DO $$
DECLARE
  fn record;
  path text := CASE WHEN to_regnamespace('extensions') IS NOT NULL
                    THEN 'public, extensions, pg_temp'
                    ELSE 'public, pg_temp' END;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.prosecdef
      -- Only functions this role may alter; never extension members.
      AND pg_has_role(current_user, p.proowner, 'MEMBER')
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
      AND NOT EXISTS (
        SELECT 1 FROM unnest(coalesce(p.proconfig, '{}'::text[])) c
        WHERE c LIKE 'search_path=%'
      )
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = %s', fn.sig, path);
  END LOOP;
END $$;

-- 3. ─────────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "Users can insert own activity logs" ON public.user_activity_logs;
CREATE POLICY "Users can insert own activity logs"
  ON public.user_activity_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND (
      organization_id IS NULL
      OR organization_id IN (
        SELECT p.organization_id FROM public.profiles p WHERE p.user_id = auth.uid()
      )
    )
  );
