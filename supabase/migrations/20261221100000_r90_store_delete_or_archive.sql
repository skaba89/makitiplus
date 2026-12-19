-- R90 — suppression d'un magasin : supprimer s'il est vide, sinon archiver.
--
-- Constat (signalé par l'administrateur d'une boutique pilote) : la fonction
-- delete_store (20260714020000) ne permettait plus de supprimer un magasin.
--   1. Elle effaçait ventes, lignes de vente et mouvements de stock, puis le
--      magasin : toute table ajoutée depuis (produits, sessions de caisse,
--      dépenses, retours, crédits, inventaires, transferts, paiements
--      fractionnés…) qui référence le magasin ou ses ventes faisait échouer la
--      suppression sur une contrainte de clé étrangère.
--   2. Quand elle réussissait, elle détruisait définitivement l'historique
--      financier du magasin.
--   3. Elle ne vérifiait pas le rôle : tout membre de l'organisation pouvait
--      l'appeler.
--
-- Règle décidée par le propriétaire le 19/12/2026 :
--   - un magasin sans aucune activité est supprimé ;
--   - un magasin avec un historique est archivé (is_active = false) : il
--     disparaît de la caisse et du sélecteur, son historique reste dans les
--     rapports, et il peut être réactivé (reactivate_store) ;
--   - réservé à un administrateur de l'organisation ou au super administrateur ;
--   - le dernier magasin actif d'une organisation ne peut être ni supprimé ni
--     archivé.
-- « Activité » = toute ligne, dans n'importe quelle table, qui référence le
-- magasin par clé étrangère, hors configuration (paramètres, rôles et limites
-- du personnel, PIN vendeurs, configuration WhatsApp, magasin courant des
-- profils), voir is_store_config_table. La détection lit le catalogue : une table ajoutée plus tard est
-- prise en compte sans modifier cette fonction.
-- Aucune donnée existante n'est modifiée par cette migration.

-- Tables de configuration d'un magasin : elles ne constituent pas une
-- activité et sont nettoyées quand un magasin vide est supprimé.
CREATE OR REPLACE FUNCTION public.is_store_config_table(p_table regclass)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT p_table::text IN (
    'profiles', 'public.profiles',
    'store_settings', 'public.store_settings',
    'store_role_limits', 'public.store_role_limits',
    'store_staff_roles', 'public.store_staff_roles',
    'store_seller_pins', 'public.store_seller_pins',
    'whatsapp_config', 'public.whatsapp_config'
  );
$$;

REVOKE ALL ON FUNCTION public.is_store_config_table(regclass) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.store_has_activity(p_store_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ref record;
  v_found boolean;
BEGIN
  FOR v_ref IN
    SELECT c.conrelid::regclass AS tbl, a.attname AS col
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
    WHERE c.contype = 'f'
      AND c.confrelid = 'public.stores'::regclass
      AND array_length(c.conkey, 1) = 1
      AND c.conrelid <> 'public.stores'::regclass
      AND NOT public.is_store_config_table(c.conrelid)
  LOOP
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %s WHERE %I = $1)', v_ref.tbl, v_ref.col)
      INTO v_found USING p_store_id;
    IF v_found THEN
      RETURN true;
    END IF;
  END LOOP;
  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.store_has_activity(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.delete_store(p_store_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_store public.stores%ROWTYPE;
  v_other_active integer;
  v_action text;
  v_actor text;
  v_ref record;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Non authentifié' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_store FROM public.stores WHERE id = p_store_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Magasin introuvable' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (
    public.is_super_admin()
    OR (
      v_store.organization_id = public.get_user_organization_id()
      AND public.has_role(auth.uid(), 'admin'::public.app_role)
    )
  ) THEN
    RAISE EXCEPTION 'Accès refusé : seul un administrateur de l''organisation peut supprimer un magasin'
      USING ERRCODE = '42501';
  END IF;

  -- Toujours garder au moins un magasin actif dans l'organisation.
  PERFORM 1 FROM public.stores
  WHERE organization_id = v_store.organization_id
  ORDER BY id
  FOR UPDATE;
  SELECT count(*) INTO v_other_active
  FROM public.stores
  WHERE organization_id = v_store.organization_id AND is_active AND id <> p_store_id;
  IF v_store.is_active AND v_other_active = 0 THEN
    RAISE EXCEPTION 'Impossible de retirer le dernier magasin actif de l''organisation'
      USING ERRCODE = '22023';
  END IF;

  IF public.store_has_activity(p_store_id) THEN
    v_action := 'archived';
    UPDATE public.stores SET is_active = false, updated_at = now() WHERE id = p_store_id;
  ELSE
    v_action := 'deleted';
    -- Configuration rattachée au magasin par clé étrangère (colonne lue dans
    -- le catalogue) ; les profils sont traités à part, ci-dessous.
    FOR v_ref IN
      SELECT c.conrelid::regclass AS tbl, a.attname AS col
      FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
      WHERE c.contype = 'f'
        AND c.confrelid = 'public.stores'::regclass
        AND array_length(c.conkey, 1) = 1
        AND public.is_store_config_table(c.conrelid)
        AND c.conrelid <> 'public.profiles'::regclass
    LOOP
      EXECUTE format('DELETE FROM %s WHERE %I = $1', v_ref.tbl, v_ref.col) USING p_store_id;
    END LOOP;
  END IF;

  -- Les profils qui travaillaient dans ce magasin reviennent au choix par défaut.
  UPDATE public.profiles SET current_store_id = NULL WHERE current_store_id = p_store_id;

  IF v_action = 'deleted' THEN
    DELETE FROM public.stores WHERE id = p_store_id;
  END IF;

  SELECT owner_name INTO v_actor FROM public.profiles WHERE user_id = auth.uid() LIMIT 1;
  INSERT INTO public.user_audit_log (actor_id, actor_name, action, details)
  VALUES (
    auth.uid(), v_actor,
    CASE v_action WHEN 'deleted' THEN 'store_deleted' ELSE 'store_archived' END,
    jsonb_build_object('store_id', p_store_id, 'store_name', v_store.name, 'org_id', v_store.organization_id)
  );

  RETURN jsonb_build_object('success', true, 'action', v_action, 'store_name', v_store.name);
END;
$$;

REVOKE ALL ON FUNCTION public.delete_store(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_store(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.reactivate_store(p_store_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_store public.stores%ROWTYPE;
  v_actor text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Non authentifié' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_store FROM public.stores WHERE id = p_store_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Magasin introuvable' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (
    public.is_super_admin()
    OR (
      v_store.organization_id = public.get_user_organization_id()
      AND public.has_role(auth.uid(), 'admin'::public.app_role)
    )
  ) THEN
    RAISE EXCEPTION 'Accès refusé : seul un administrateur de l''organisation peut réactiver un magasin'
      USING ERRCODE = '42501';
  END IF;

  -- Un magasin archivé reste compté par la limite du plan (check_plan_limit
  -- compte toutes les lignes de stores) : le réactiver ne la dépasse pas.
  IF NOT v_store.is_active THEN
    UPDATE public.stores SET is_active = true, updated_at = now() WHERE id = p_store_id;
    SELECT owner_name INTO v_actor FROM public.profiles WHERE user_id = auth.uid() LIMIT 1;
    INSERT INTO public.user_audit_log (actor_id, actor_name, action, details)
    VALUES (
      auth.uid(), v_actor, 'store_reactivated',
      jsonb_build_object('store_id', p_store_id, 'store_name', v_store.name, 'org_id', v_store.organization_id)
    );
  END IF;

  RETURN jsonb_build_object('success', true, 'action', 'reactivated', 'store_name', v_store.name);
END;
$$;

REVOKE ALL ON FUNCTION public.reactivate_store(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reactivate_store(uuid) TO authenticated;
