-- ════════════════════════════════════════════════════════════════
-- MKP-018 — Catalogue WhatsApp : lien boutique public + commande par WhatsApp
-- Date : 2026-12-21
--
-- Un administrateur ou un gérant publie, par magasin, une page publique
-- (sans connexion) listant les produits actifs, leurs prix et leur
-- disponibilité, avec un bouton « Commander sur WhatsApp ».
--
-- Sécurité :
-- - le lien repose sur un jeton aléatoire (20 caractères hexadécimaux) et
--   non sur le slug, qui n'est unique qu'à l'intérieur d'une organisation et
--   se devine ; désactiver la page la coupe immédiatement ;
-- - aucune table n'est ouverte à anon : la seule porte publique est la
--   fonction get_public_catalog(jeton), qui ne renvoie qu'une liste fermée de
--   champs (jamais le coût d'achat, le code-barres, le fournisseur ni les
--   identifiants internes de l'organisation) ; le stock exact n'est renvoyé
--   que si le gérant l'a choisi, sinon seulement « disponible / épuisé » ;
-- - l'écriture passe par set_store_public_catalog, réservée aux
--   administrateurs et gérants de l'organisation du magasin, et journalisée.
--
-- Non destructive : nouvelle table, nouvelles fonctions ; rien n'est modifié
-- ni supprimé dans l'existant.
-- ════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.store_public_catalogs (
  store_id uuid PRIMARY KEY REFERENCES public.stores(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE CHECK (token ~ '^[0-9a-f]{20}$'),
  enabled boolean NOT NULL DEFAULT false,
  whatsapp_phone text CHECK (whatsapp_phone IS NULL OR whatsapp_phone ~ '^[1-9][0-9]{7,14}$'),
  show_stock boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);

CREATE INDEX IF NOT EXISTS idx_store_public_catalogs_org
  ON public.store_public_catalogs (organization_id);

ALTER TABLE public.store_public_catalogs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.store_public_catalogs FROM anon;

-- Lecture par les membres de l'organisation (écran de réglage) ; aucune
-- politique d'écriture : les modifications passent par la fonction ci-dessous.
DROP POLICY IF EXISTS "store_public_catalogs_select_org" ON public.store_public_catalogs;
CREATE POLICY "store_public_catalogs_select_org" ON public.store_public_catalogs
  FOR SELECT TO authenticated
  USING (organization_id = public.get_user_organization_id() OR public.is_super_admin());

-- ── Réglage (administrateur ou gérant de l'organisation du magasin) ──
CREATE OR REPLACE FUNCTION public.set_store_public_catalog(
  p_store_id uuid,
  p_enabled boolean,
  p_whatsapp_phone text,
  p_show_stock boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_store public.stores%ROWTYPE;
  v_phone text;
  v_row public.store_public_catalogs%ROWTYPE;
  v_actor text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Non authentifié' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_store FROM public.stores WHERE id = p_store_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Magasin introuvable' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (
    public.is_super_admin()
    OR (
      v_store.organization_id = public.get_user_organization_id()
      AND (
        public.has_role(auth.uid(), 'admin'::public.app_role)
        OR public.has_role(auth.uid(), 'manager'::public.app_role)
      )
    )
  ) THEN
    RAISE EXCEPTION 'Accès refusé : seul un administrateur ou un gérant de l''organisation peut publier le catalogue'
      USING ERRCODE = '42501';
  END IF;

  -- Numéro international sans « + » ni espaces (format wa.me) ; « 00 » initial retiré.
  v_phone := nullif(regexp_replace(coalesce(p_whatsapp_phone, ''), '[^0-9]', '', 'g'), '');
  IF v_phone LIKE '00%' THEN
    v_phone := nullif(substr(v_phone, 3), '');
  END IF;
  IF v_phone IS NOT NULL AND v_phone !~ '^[1-9][0-9]{7,14}$' THEN
    RAISE EXCEPTION 'Numéro WhatsApp invalide : indiquez l''indicatif pays (ex. 224 6XX XX XX XX)'
      USING ERRCODE = '22023';
  END IF;
  IF coalesce(p_enabled, false) AND v_phone IS NULL THEN
    RAISE EXCEPTION 'Un numéro WhatsApp est nécessaire pour publier le catalogue'
      USING ERRCODE = '22023';
  END IF;
  IF coalesce(p_enabled, false) AND NOT v_store.is_active THEN
    RAISE EXCEPTION 'Magasin archivé : réactivez-le avant de publier son catalogue'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.store_public_catalogs
    (store_id, organization_id, token, enabled, whatsapp_phone, show_stock, updated_at, updated_by)
  VALUES (
    v_store.id, v_store.organization_id,
    substr(replace(gen_random_uuid()::text, '-', ''), 1, 20),
    coalesce(p_enabled, false), v_phone, coalesce(p_show_stock, false), now(), auth.uid()
  )
  ON CONFLICT (store_id) DO UPDATE
    SET enabled = EXCLUDED.enabled,
        whatsapp_phone = EXCLUDED.whatsapp_phone,
        show_stock = EXCLUDED.show_stock,
        updated_at = now(),
        updated_by = auth.uid()
  RETURNING * INTO v_row;

  SELECT owner_name INTO v_actor FROM public.profiles WHERE user_id = auth.uid() LIMIT 1;
  INSERT INTO public.user_audit_log (actor_id, actor_name, action, details)
  VALUES (
    auth.uid(), v_actor,
    CASE WHEN v_row.enabled THEN 'public_catalog_enabled' ELSE 'public_catalog_disabled' END,
    jsonb_build_object(
      'store_id', v_store.id, 'store_name', v_store.name, 'org_id', v_store.organization_id,
      'show_stock', v_row.show_stock
    )
  );

  RETURN jsonb_build_object(
    'token', v_row.token,
    'enabled', v_row.enabled,
    'whatsapp_phone', v_row.whatsapp_phone,
    'show_stock', v_row.show_stock
  );
END;
$$;

REVOKE ALL ON FUNCTION public.set_store_public_catalog(uuid, boolean, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_store_public_catalog(uuid, boolean, text, boolean) TO authenticated;

-- ── Lecture publique (sans connexion) ──
-- Renvoie NULL pour un jeton inconnu, une page désactivée ou un magasin
-- archivé : la réponse ne permet pas de distinguer ces cas.
CREATE OR REPLACE FUNCTION public.get_public_catalog(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_catalog public.store_public_catalogs%ROWTYPE;
  v_store public.stores%ROWTYPE;
  v_products jsonb;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[0-9a-f]{20}$' THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_catalog FROM public.store_public_catalogs
  WHERE token = p_token AND enabled;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_store FROM public.stores
  WHERE id = v_catalog.store_id AND organization_id = v_catalog.organization_id AND is_active;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT coalesce(jsonb_agg(item ORDER BY item->>'category' NULLS LAST, item->>'name'), '[]'::jsonb)
  INTO v_products
  FROM (
    SELECT jsonb_strip_nulls(jsonb_build_object(
      'id', p.id,
      'name', p.name,
      'price', p.price,
      'unit', p.unit,
      'image_url', p.image_url,
      'category', c.name,
      'available', p.stock_quantity > 0,
      'stock', CASE WHEN v_catalog.show_stock THEN greatest(p.stock_quantity, 0) END
    )) AS item
    FROM public.products p
    LEFT JOIN public.categories c
      ON c.id = p.category_id AND c.organization_id = p.organization_id
    WHERE p.organization_id = v_catalog.organization_id
      AND (p.store_id = v_store.id OR p.store_id IS NULL)
      AND p.is_active
    ORDER BY p.name
    LIMIT 1000
  ) AS listed;

  RETURN jsonb_build_object(
    'store', jsonb_strip_nulls(jsonb_build_object(
      'name', v_store.name,
      'city', v_store.city,
      'address', v_store.address,
      'currency', v_store.currency
    )),
    'whatsapp_phone', v_catalog.whatsapp_phone,
    'show_stock', v_catalog.show_stock,
    'products', v_products
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_catalog(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_catalog(text) TO anon, authenticated;
