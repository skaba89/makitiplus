-- MKP-013 — Changer de vendeur sur une caisse partagée avec un PIN.
--
-- G15 a livré le PIN haché (store_seller_pins), sa vérification
-- (verify_store_seller_pin → register_seller_sessions, 12 h) et l'effet
-- serveur de la session : plafond de remise et autorisations d'annulation
-- et de remboursement du VENDEUR ACTIF. Il manquait de quoi bâtir l'écran :
--
--   - list_register_sellers(store) : vendeurs de ce magasin ayant un PIN
--     (nom, rôle), lisible par tout membre de l'organisation (la caisse est
--     souvent tenue par un compte vendeur) ; jamais de PIN ni de hachage ;
--   - get_register_seller_session(store) : vendeur actif de MA session ;
--   - end_register_seller_session(store) : retour au compte connecté,
--     journalisé (seller_session_ended).
--
-- Non destructif (fonctions seulement), idempotent.

CREATE OR REPLACE FUNCTION public.list_register_sellers(p_store_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_org uuid;
  v_rows jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'acces_refuse' USING ERRCODE = '42501';
  END IF;
  v_org := public.staff_store_organization(p_store_id);
  IF v_org IS NULL
     OR (NOT public.is_member_of_organization(v_org) AND NOT public.is_super_admin()) THEN
    RAISE EXCEPTION 'acces_refuse' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'user_id', p.user_id,
    'name', COALESCE(NULLIF(btrim(pr.owner_name), ''), 'Vendeur'),
    'role', public.resolve_store_staff_role(v_org, p_store_id, p.user_id),
    'locked', p.locked_until IS NOT NULL AND p.locked_until > now()
  ) ORDER BY lower(COALESCE(pr.owner_name, '')), p.user_id), '[]'::jsonb)
  INTO v_rows
  FROM public.store_seller_pins p
  LEFT JOIN public.profiles pr ON pr.user_id = p.user_id
  WHERE p.organization_id = v_org AND p.store_id = p_store_id;

  RETURN jsonb_build_object('ok', true, 'store_id', p_store_id, 'sellers', v_rows);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.get_register_seller_session(p_store_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_org uuid;
  v_seller uuid;
  v_expires timestamptz;
  v_name text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'acces_refuse' USING ERRCODE = '42501';
  END IF;
  v_org := public.staff_store_organization(p_store_id);
  IF v_org IS NULL
     OR (NOT public.is_member_of_organization(v_org) AND NOT public.is_super_admin()) THEN
    RAISE EXCEPTION 'acces_refuse' USING ERRCODE = '42501';
  END IF;

  SELECT s.seller_user_id, s.expires_at INTO v_seller, v_expires
  FROM public.register_seller_sessions s
  WHERE s.organization_id = v_org
    AND s.store_id = p_store_id
    AND s.operator_user_id = auth.uid()
    AND s.expires_at > now();

  IF v_seller IS NULL THEN
    RETURN jsonb_build_object('active', false, 'store_id', p_store_id);
  END IF;

  SELECT COALESCE(NULLIF(btrim(owner_name), ''), 'Vendeur') INTO v_name
  FROM public.profiles WHERE user_id = v_seller;

  RETURN jsonb_build_object(
    'active', true,
    'store_id', p_store_id,
    'seller_user_id', v_seller,
    'name', COALESCE(v_name, 'Vendeur'),
    'role', public.resolve_store_staff_role(v_org, p_store_id, v_seller),
    'expires_at', v_expires
  );
END;
$fn$;

CREATE OR REPLACE FUNCTION public.end_register_seller_session(p_store_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_org uuid;
  v_seller uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'acces_refuse' USING ERRCODE = '42501';
  END IF;
  v_org := public.staff_store_organization(p_store_id);
  IF v_org IS NULL
     OR (NOT public.is_member_of_organization(v_org) AND NOT public.is_super_admin()) THEN
    RAISE EXCEPTION 'acces_refuse' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.register_seller_sessions
  WHERE organization_id = v_org AND store_id = p_store_id AND operator_user_id = auth.uid()
  RETURNING seller_user_id INTO v_seller;

  IF v_seller IS NOT NULL THEN
    PERFORM public.write_staff_action_log(
      v_org, p_store_id, v_seller, 'seller_session_ended', NULL, NULL, '{}'::jsonb
    );
  END IF;

  RETURN jsonb_build_object('ok', true, 'ended', v_seller IS NOT NULL, 'store_id', p_store_id);
END;
$fn$;

REVOKE ALL ON FUNCTION public.list_register_sellers(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_register_seller_session(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.end_register_seller_session(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_register_sellers(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_register_seller_session(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.end_register_seller_session(uuid) TO authenticated;
