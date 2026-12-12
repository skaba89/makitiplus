-- G15 — Permissions du personnel, par magasin.
-- Rôle par magasin, PIN vendeur haché (bcrypt, jamais en clair), plafonds
-- de remise en montants entiers, autorisation d'annulation et de
-- remboursement, journal. Le contrôle est dans la base : un INSERT de vente
-- dont la remise dépasse le plafond est refusé, quel que soit l'écran.

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- ── Rôle effectif sur une caisse ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.store_staff_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT store_staff_roles_store_user UNIQUE (store_id, user_id),
  CONSTRAINT store_staff_roles_not_platform CHECK (role <> 'super_admin')
);

CREATE INDEX IF NOT EXISTS store_staff_roles_org_idx
  ON public.store_staff_roles (organization_id, store_id);

-- ── Plafonds et droits (montant entier, points de base) ────────────────
-- store_id NULL = défaut de l'organisation pour ce rôle.
-- max_discount_bps : 10000 = 100 %.
CREATE TABLE IF NOT EXISTS public.store_role_limits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  store_id uuid REFERENCES public.stores(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  max_discount_amount bigint NOT NULL,
  max_discount_bps integer NOT NULL,
  can_cancel boolean NOT NULL DEFAULT false,
  can_refund boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT store_role_limits_amount_nonneg CHECK (max_discount_amount >= 0),
  CONSTRAINT store_role_limits_bps_range CHECK (max_discount_bps BETWEEN 0 AND 10000),
  CONSTRAINT store_role_limits_not_platform CHECK (role <> 'super_admin')
);

CREATE UNIQUE INDEX IF NOT EXISTS store_role_limits_org_store_role
  ON public.store_role_limits (
    organization_id,
    COALESCE(store_id, '00000000-0000-0000-0000-000000000000'::uuid),
    role
  );

-- ── PIN : uniquement le hachage bcrypt ──────────────────────────────────
CREATE TABLE IF NOT EXISTS public.store_seller_pins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  pin_hash text NOT NULL,
  failed_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT store_seller_pins_store_user UNIQUE (store_id, user_id),
  CONSTRAINT store_seller_pins_bcrypt CHECK (pin_hash ~ '^\$2[aby]\$[0-9]{2}\$'),
  CONSTRAINT store_seller_pins_not_clear CHECK (pin_hash !~ '^[0-9]{4,6}$')
);

-- ── Vendeur actif sur la caisse partagée, après PIN vérifié ────────────
CREATE TABLE IF NOT EXISTS public.register_seller_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  operator_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  seller_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT register_seller_sessions_operator_store UNIQUE (store_id, operator_user_id)
);

-- ── Journal des actions sensibles. Aucun PIN, aucun hachage. ───────────
CREATE TABLE IF NOT EXISTS public.staff_action_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  store_id uuid REFERENCES public.stores(id) ON DELETE SET NULL,
  actor_id uuid,
  target_user_id uuid,
  action text NOT NULL,
  sale_id uuid,
  amount bigint,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT staff_action_log_no_secret CHECK (
    details::text !~ '"pin"[[:space:]]*:'
    AND details::text !~ 'pin_hash'
    AND details::text !~ '\$2[aby]\$'
  )
);

CREATE INDEX IF NOT EXISTS staff_action_log_org_created_idx
  ON public.staff_action_log (organization_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.sale_cancel_authorizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  store_id uuid REFERENCES public.stores(id) ON DELETE SET NULL,
  sale_id uuid NOT NULL REFERENCES public.sales(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sale_refund_authorizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  store_id uuid REFERENCES public.stores(id) ON DELETE SET NULL,
  sale_id uuid NOT NULL REFERENCES public.sales(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL,
  amount bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sale_refund_authorizations_amount_positive CHECK (amount > 0)
);

ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;

-- ── Droits : le client ne lit jamais le PIN ─────────────────────────────
ALTER TABLE public.store_staff_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_staff_roles FORCE ROW LEVEL SECURITY;
ALTER TABLE public.store_role_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_role_limits FORCE ROW LEVEL SECURITY;
ALTER TABLE public.store_seller_pins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_seller_pins FORCE ROW LEVEL SECURITY;
ALTER TABLE public.register_seller_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.register_seller_sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.staff_action_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_action_log FORCE ROW LEVEL SECURITY;
ALTER TABLE public.sale_cancel_authorizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_cancel_authorizations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.sale_refund_authorizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_refund_authorizations FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.store_seller_pins FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.register_seller_sessions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.store_staff_roles FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.store_role_limits FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.staff_action_log FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.sale_cancel_authorizations FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.sale_refund_authorizations FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS store_staff_roles_select ON public.store_staff_roles;
CREATE POLICY store_staff_roles_select ON public.store_staff_roles
  FOR SELECT TO authenticated
  USING (
    organization_id = public.get_user_organization_id()
    AND EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = auth.uid()
        AND ur.role IN ('admin'::public.app_role, 'manager'::public.app_role, 'super_admin'::public.app_role)
    )
  );

DROP POLICY IF EXISTS store_role_limits_select ON public.store_role_limits;
CREATE POLICY store_role_limits_select ON public.store_role_limits
  FOR SELECT TO authenticated
  USING (
    organization_id = public.get_user_organization_id()
    AND EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = auth.uid()
        AND ur.role IN ('admin'::public.app_role, 'manager'::public.app_role, 'super_admin'::public.app_role)
    )
  );

DROP POLICY IF EXISTS staff_action_log_select ON public.staff_action_log;
CREATE POLICY staff_action_log_select ON public.staff_action_log
  FOR SELECT TO authenticated
  USING (
    organization_id = public.get_user_organization_id()
    AND EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = auth.uid()
        AND ur.role IN ('admin'::public.app_role, 'manager'::public.app_role, 'super_admin'::public.app_role)
    )
  );

GRANT SELECT ON TABLE public.store_staff_roles, public.store_role_limits, public.staff_action_log TO authenticated;

-- ── Défauts par rôle quand aucun plafond n'est enregistré ───────────────
CREATE OR REPLACE FUNCTION public.staff_default_limit(p_role public.app_role)
RETURNS TABLE (
  max_discount_amount bigint,
  max_discount_bps integer,
  can_cancel boolean,
  can_refund boolean
)
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $fn$
  SELECT
    CASE p_role
      WHEN 'admin' THEN 100000000000::bigint
      WHEN 'manager' THEN 1000000::bigint
      WHEN 'vendeur' THEN 50000::bigint
      ELSE 0::bigint
    END,
    CASE p_role
      WHEN 'admin' THEN 10000
      WHEN 'manager' THEN 2000
      WHEN 'vendeur' THEN 500
      ELSE 0
    END,
    p_role IN ('admin'::public.app_role, 'manager'::public.app_role),
    p_role IN ('admin'::public.app_role, 'manager'::public.app_role);
$fn$;

CREATE OR REPLACE FUNCTION public.assert_store_staff_manager(p_organization_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_role public.app_role;
  v_member boolean;
BEGIN
  v_member := public.is_member_of_organization(p_organization_id);
  IF v_uid IS NULL OR p_organization_id IS NULL THEN
    RAISE EXCEPTION 'acces_refuse' USING ERRCODE = '42501';
  END IF;
  IF NOT public.is_super_admin() AND (
    NOT v_member OR p_organization_id IS DISTINCT FROM public.get_user_organization_id()
  ) THEN
    RAISE EXCEPTION 'acces_refuse' USING ERRCODE = '42501';
  END IF;
  SELECT ur.role INTO v_role FROM public.user_roles ur WHERE ur.user_id = v_uid LIMIT 1;
  IF v_role IS NULL OR v_role NOT IN (
    'admin'::public.app_role, 'manager'::public.app_role, 'super_admin'::public.app_role
  ) THEN
    RAISE EXCEPTION 'acces_refuse' USING ERRCODE = '42501';
  END IF;
  RETURN v_uid;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.assert_store_staff_admin(p_organization_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_uid uuid;
  v_role public.app_role;
BEGIN
  IF NOT public.is_member_of_organization(p_organization_id) AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'acces_refuse' USING ERRCODE = '42501';
  END IF;
  v_uid := public.assert_store_staff_manager(p_organization_id);
  SELECT ur.role INTO v_role FROM public.user_roles ur WHERE ur.user_id = v_uid LIMIT 1;
  IF v_role IS NULL OR v_role NOT IN ('admin'::public.app_role, 'super_admin'::public.app_role) THEN
    RAISE EXCEPTION 'acces_refuse' USING ERRCODE = '42501';
  END IF;
  RETURN v_uid;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.resolve_store_staff_role(
  p_organization_id uuid,
  p_store_id uuid,
  p_user_id uuid
)
RETURNS public.app_role
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_role public.app_role;
BEGIN
  IF auth.uid() IS NULL
     OR p_organization_id IS NULL
     OR NOT public.is_member_of_organization(p_organization_id) THEN
    IF NOT public.is_super_admin() THEN
      RETURN NULL;
    END IF;
  END IF;

  SELECT r.role INTO v_role
  FROM public.store_staff_roles r
  WHERE r.organization_id = p_organization_id
    AND r.store_id = p_store_id
    AND r.user_id = p_user_id;
  IF FOUND THEN
    RETURN v_role;
  END IF;

  SELECT ur.role INTO v_role
  FROM public.user_roles ur
  WHERE ur.user_id = p_user_id
    AND ur.role <> 'super_admin'::public.app_role
  ORDER BY CASE ur.role
    WHEN 'admin' THEN 1
    WHEN 'manager' THEN 2
    WHEN 'vendeur' THEN 3
    ELSE 4
  END
  LIMIT 1;
  RETURN v_role;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.resolve_store_discount_ceiling(
  p_organization_id uuid,
  p_store_id uuid,
  p_role public.app_role,
  OUT max_discount_amount bigint,
  OUT max_discount_bps integer,
  OUT can_cancel boolean,
  OUT can_refund boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $fn$
BEGIN
  IF p_role IS NULL OR p_organization_id IS NULL OR auth.uid() IS NULL THEN
    max_discount_amount := 0;
    max_discount_bps := 0;
    can_cancel := false;
    can_refund := false;
    RETURN;
  END IF;
  IF NOT public.is_member_of_organization(p_organization_id) AND NOT public.is_super_admin() THEN
    max_discount_amount := 0;
    max_discount_bps := 0;
    can_cancel := false;
    can_refund := false;
    RETURN;
  END IF;

  SELECT l.max_discount_amount, l.max_discount_bps, l.can_cancel, l.can_refund
    INTO max_discount_amount, max_discount_bps, can_cancel, can_refund
  FROM public.store_role_limits l
  WHERE l.organization_id = p_organization_id
    AND l.role = p_role
    AND l.store_id IS NOT DISTINCT FROM p_store_id;
  IF FOUND THEN
    RETURN;
  END IF;

  SELECT l.max_discount_amount, l.max_discount_bps, l.can_cancel, l.can_refund
    INTO max_discount_amount, max_discount_bps, can_cancel, can_refund
  FROM public.store_role_limits l
  WHERE l.organization_id = p_organization_id
    AND l.role = p_role
    AND l.store_id IS NULL;
  IF FOUND THEN
    RETURN;
  END IF;

  SELECT d.max_discount_amount, d.max_discount_bps, d.can_cancel, d.can_refund
    INTO max_discount_amount, max_discount_bps, can_cancel, can_refund
  FROM public.staff_default_limit(p_role) d;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.write_staff_action_log(
  p_organization_id uuid,
  p_store_id uuid,
  p_target_user_id uuid,
  p_action text,
  p_sale_id uuid,
  p_amount bigint,
  p_details jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_id uuid;
BEGIN
  IF auth.uid() IS NULL OR p_organization_id IS NULL THEN
    RAISE EXCEPTION 'acces_refuse' USING ERRCODE = '42501';
  END IF;
  IF NOT public.is_member_of_organization(p_organization_id) AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'acces_refuse' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.staff_action_log (
    organization_id, store_id, actor_id, target_user_id, action, sale_id, amount, details
  ) VALUES (
    p_organization_id, p_store_id, auth.uid(), p_target_user_id, p_action, p_sale_id, p_amount,
    COALESCE(p_details, '{}'::jsonb)
  )
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.hash_seller_pin(p_pin text)
RETURNS text
LANGUAGE plpgsql
SET search_path = public, extensions
AS $fn$
DECLARE
  v_hash text;
BEGIN
  IF p_pin IS NULL OR p_pin !~ '^[0-9]{4,6}$' THEN
    RAISE EXCEPTION 'pin_invalide' USING ERRCODE = '22023';
  END IF;
  v_hash := crypt(p_pin, gen_salt('bf', 8));
  IF v_hash IS NULL OR v_hash = p_pin OR v_hash !~ '^\$2[aby]\$' THEN
    RAISE EXCEPTION 'pin_hash_indisponible' USING ERRCODE = '42501';
  END IF;
  RETURN v_hash;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.staff_store_organization(p_store_id uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $fn$
  SELECT s.organization_id
  FROM public.stores s
  WHERE s.id = p_store_id AND s.is_active = true;
$fn$;

CREATE OR REPLACE FUNCTION public.assign_store_staff_role(
  p_organization_id uuid,
  p_store_id uuid,
  p_user_id uuid,
  p_role public.app_role
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_actor uuid;
  v_actor_role public.app_role;
BEGIN
  IF NOT public.is_member_of_organization(p_organization_id) AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'acces_refuse' USING ERRCODE = '42501';
  END IF;
  v_actor := public.assert_store_staff_manager(p_organization_id);
  IF p_role IS NULL OR p_role NOT IN (
    'admin'::public.app_role, 'manager'::public.app_role, 'vendeur'::public.app_role, 'comptable'::public.app_role
  ) THEN
    RAISE EXCEPTION 'role_invalide' USING ERRCODE = '22023';
  END IF;
  SELECT ur.role INTO v_actor_role FROM public.user_roles ur WHERE ur.user_id = v_actor LIMIT 1;
  IF v_actor_role = 'manager' AND p_role IN ('admin'::public.app_role, 'manager'::public.app_role) THEN
    RAISE EXCEPTION 'acces_refuse' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.stores s
    WHERE s.id = p_store_id AND s.organization_id = p_organization_id AND s.is_active = true
  ) THEN
    RAISE EXCEPTION 'magasin_invalide' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.user_id = p_user_id AND p.organization_id = p_organization_id
  ) THEN
    RAISE EXCEPTION 'utilisateur_hors_organisation' USING ERRCODE = '42501';
  END IF;

  UPDATE public.store_staff_roles
  SET role = p_role, updated_at = now()
  WHERE organization_id = p_organization_id AND store_id = p_store_id AND user_id = p_user_id;
  IF NOT FOUND THEN
    INSERT INTO public.store_staff_roles (organization_id, store_id, user_id, role)
    VALUES (p_organization_id, p_store_id, p_user_id, p_role);
  END IF;

  PERFORM public.write_staff_action_log(
    p_organization_id, p_store_id, p_user_id, 'role_assigned', NULL, NULL,
    jsonb_build_object('role', p_role)
  );
  RETURN jsonb_build_object(
    'ok', true,
    'organization_id', p_organization_id,
    'store_id', p_store_id,
    'user_id', p_user_id,
    'role', p_role
  );
END;
$fn$;

CREATE OR REPLACE FUNCTION public.set_store_role_limit(
  p_organization_id uuid,
  p_store_id uuid,
  p_role public.app_role,
  p_max_discount_amount bigint,
  p_max_discount_bps integer,
  p_can_cancel boolean,
  p_can_refund boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
BEGIN
  IF NOT public.is_member_of_organization(p_organization_id) AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'acces_refuse' USING ERRCODE = '42501';
  END IF;
  PERFORM public.assert_store_staff_admin(p_organization_id);
  IF p_role IS NULL OR p_role NOT IN (
    'admin'::public.app_role, 'manager'::public.app_role, 'vendeur'::public.app_role, 'comptable'::public.app_role
  ) THEN
    RAISE EXCEPTION 'role_invalide' USING ERRCODE = '22023';
  END IF;
  IF p_max_discount_amount IS NULL OR p_max_discount_amount < 0
     OR p_max_discount_bps IS NULL OR p_max_discount_bps < 0 OR p_max_discount_bps > 10000 THEN
    RAISE EXCEPTION 'montant_invalide' USING ERRCODE = '22023';
  END IF;
  IF p_store_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.stores s
    WHERE s.id = p_store_id AND s.organization_id = p_organization_id
  ) THEN
    RAISE EXCEPTION 'magasin_invalide' USING ERRCODE = '42501';
  END IF;

  UPDATE public.store_role_limits
  SET max_discount_amount = p_max_discount_amount,
      max_discount_bps = p_max_discount_bps,
      can_cancel = COALESCE(p_can_cancel, false),
      can_refund = COALESCE(p_can_refund, false),
      updated_at = now()
  WHERE organization_id = p_organization_id
    AND role = p_role
    AND store_id IS NOT DISTINCT FROM p_store_id;
  IF NOT FOUND THEN
    INSERT INTO public.store_role_limits (
      organization_id, store_id, role, max_discount_amount, max_discount_bps, can_cancel, can_refund
    ) VALUES (
      p_organization_id, p_store_id, p_role, p_max_discount_amount, p_max_discount_bps,
      COALESCE(p_can_cancel, false), COALESCE(p_can_refund, false)
    );
  END IF;

  PERFORM public.write_staff_action_log(
    p_organization_id, p_store_id, NULL, 'ceiling_updated', NULL, p_max_discount_amount,
    jsonb_build_object(
      'role', p_role,
      'max_discount_amount', p_max_discount_amount,
      'max_discount_bps', p_max_discount_bps,
      'can_cancel', COALESCE(p_can_cancel, false),
      'can_refund', COALESCE(p_can_refund, false)
    )
  );
  RETURN jsonb_build_object(
    'ok', true,
    'organization_id', p_organization_id,
    'store_id', p_store_id,
    'role', p_role,
    'max_discount_amount', p_max_discount_amount,
    'max_discount_bps', p_max_discount_bps,
    'can_cancel', COALESCE(p_can_cancel, false),
    'can_refund', COALESCE(p_can_refund, false)
  );
END;
$fn$;

CREATE OR REPLACE FUNCTION public.set_store_seller_pin(
  p_organization_id uuid,
  p_store_id uuid,
  p_user_id uuid,
  p_pin text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $fn$
DECLARE
  v_actor uuid := auth.uid();
  v_hash text;
BEGIN
  IF v_actor IS NULL OR NOT public.is_member_of_organization(p_organization_id) AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'acces_refuse' USING ERRCODE = '42501';
  END IF;
  IF NOT public.is_super_admin()
     AND p_organization_id IS DISTINCT FROM public.get_user_organization_id() THEN
    RAISE EXCEPTION 'acces_refuse' USING ERRCODE = '42501';
  END IF;
  IF v_actor IS DISTINCT FROM p_user_id THEN
    PERFORM public.assert_store_staff_manager(p_organization_id);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.stores s
    WHERE s.id = p_store_id AND s.organization_id = p_organization_id AND s.is_active = true
  ) THEN
    RAISE EXCEPTION 'magasin_invalide' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.user_id = p_user_id AND p.organization_id = p_organization_id
  ) THEN
    RAISE EXCEPTION 'utilisateur_hors_organisation' USING ERRCODE = '42501';
  END IF;

  v_hash := public.hash_seller_pin(p_pin);
  UPDATE public.store_seller_pins
  SET pin_hash = v_hash, failed_attempts = 0, locked_until = NULL, updated_at = now()
  WHERE organization_id = p_organization_id AND store_id = p_store_id AND user_id = p_user_id;
  IF NOT FOUND THEN
    INSERT INTO public.store_seller_pins (organization_id, store_id, user_id, pin_hash)
    VALUES (p_organization_id, p_store_id, p_user_id, v_hash);
  END IF;

  PERFORM public.write_staff_action_log(
    p_organization_id, p_store_id, p_user_id, 'pin_set', NULL, NULL,
    jsonb_build_object('pin_length', char_length(p_pin))
  );
  RETURN jsonb_build_object(
    'ok', true,
    'organization_id', p_organization_id,
    'store_id', p_store_id,
    'user_id', p_user_id,
    'has_pin', true
  );
END;
$fn$;

CREATE OR REPLACE FUNCTION public.verify_store_seller_pin(
  p_store_id uuid,
  p_seller_user_id uuid,
  p_pin text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $fn$
DECLARE
  v_org uuid;
  v_hash text;
  v_failed integer;
  v_locked timestamptz;
  v_role public.app_role;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'acces_refuse' USING ERRCODE = '42501';
  END IF;
  v_org := public.staff_store_organization(p_store_id);
  IF v_org IS NULL
     OR (NOT public.is_member_of_organization(v_org) AND NOT public.is_super_admin()) THEN
    RAISE EXCEPTION 'acces_refuse' USING ERRCODE = '42501';
  END IF;

  SELECT p.pin_hash, p.failed_attempts, p.locked_until
    INTO v_hash, v_failed, v_locked
  FROM public.store_seller_pins p
  WHERE p.organization_id = v_org AND p.store_id = p_store_id AND p.user_id = p_seller_user_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'pin_incorrect', 'store_id', p_store_id);
  END IF;
  IF v_locked IS NOT NULL AND v_locked > now() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'pin_verrouille', 'store_id', p_store_id);
  END IF;

  IF crypt(p_pin, v_hash) IS DISTINCT FROM v_hash THEN
    UPDATE public.store_seller_pins
    SET failed_attempts = failed_attempts + 1,
        locked_until = CASE WHEN failed_attempts + 1 >= 5 THEN now() + interval '15 minutes' ELSE NULL END,
        updated_at = now()
    WHERE organization_id = v_org AND store_id = p_store_id AND user_id = p_seller_user_id;
    PERFORM public.write_staff_action_log(
      v_org, p_store_id, p_seller_user_id, 'pin_rejected', NULL, NULL, '{}'::jsonb
    );
    RETURN jsonb_build_object('ok', false, 'error', 'pin_incorrect', 'store_id', p_store_id);
  END IF;

  UPDATE public.store_seller_pins
  SET failed_attempts = 0, locked_until = NULL, updated_at = now()
  WHERE organization_id = v_org AND store_id = p_store_id AND user_id = p_seller_user_id;

  INSERT INTO public.register_seller_sessions (
    organization_id, store_id, operator_user_id, seller_user_id, expires_at
  ) VALUES (
    v_org, p_store_id, auth.uid(), p_seller_user_id, now() + interval '12 hours'
  )
  ON CONFLICT (store_id, operator_user_id)
  DO UPDATE SET seller_user_id = EXCLUDED.seller_user_id, expires_at = EXCLUDED.expires_at, organization_id = EXCLUDED.organization_id;

  v_role := public.resolve_store_staff_role(v_org, p_store_id, p_seller_user_id);
  PERFORM public.write_staff_action_log(
    v_org, p_store_id, p_seller_user_id, 'pin_verified', NULL, NULL,
    jsonb_build_object('role', v_role)
  );
  RETURN jsonb_build_object(
    'ok', true,
    'store_id', p_store_id,
    'seller_user_id', p_seller_user_id,
    'role', v_role
  );
END;
$fn$;

CREATE OR REPLACE FUNCTION public.list_store_staff(p_store_id uuid)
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
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'magasin_invalide' USING ERRCODE = '42501';
  END IF;
  PERFORM public.assert_store_staff_manager(v_org);

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'user_id', r.user_id,
    'role', r.role,
    'has_pin', EXISTS (
      SELECT 1 FROM public.store_seller_pins p
      WHERE p.organization_id = r.organization_id AND p.store_id = r.store_id AND p.user_id = r.user_id
    ),
    'max_discount_amount', c.max_discount_amount,
    'max_discount_bps', c.max_discount_bps,
    'can_cancel', c.can_cancel,
    'can_refund', c.can_refund
  ) ORDER BY r.user_id), '[]'::jsonb)
  INTO v_rows
  FROM public.store_staff_roles r
  CROSS JOIN LATERAL public.resolve_store_discount_ceiling(r.organization_id, r.store_id, r.role) c
  WHERE r.organization_id = v_org AND r.store_id = p_store_id;

  RETURN jsonb_build_object('ok', true, 'store_id', p_store_id, 'staff', v_rows);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.list_staff_action_log(p_store_id uuid)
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
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'magasin_invalide' USING ERRCODE = '42501';
  END IF;
  PERFORM public.assert_store_staff_manager(v_org);

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', l.id,
    'action', l.action,
    'actor_id', l.actor_id,
    'target_user_id', l.target_user_id,
    'sale_id', l.sale_id,
    'amount', l.amount,
    'details', l.details,
    'created_at', l.created_at
  ) ORDER BY l.created_at DESC), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT * FROM public.staff_action_log
    WHERE organization_id = v_org AND store_id = p_store_id
    ORDER BY created_at DESC
    LIMIT 100
  ) l;

  RETURN jsonb_build_object('ok', true, 'store_id', p_store_id, 'entries', v_rows);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.enforce_sale_discount_ceiling()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_discount bigint;
  v_subtotal numeric;
  v_operator uuid;
  v_seller uuid;
  v_role public.app_role;
  v_max_amount bigint;
  v_max_bps integer;
BEGIN
  IF NEW.discount_amount IS NULL OR NEW.discount_amount = 0 THEN
    RETURN NEW;
  END IF;
  IF NEW.discount_amount < 0 OR NEW.discount_amount <> trunc(NEW.discount_amount) THEN
    RAISE EXCEPTION 'montant_remise_entier' USING ERRCODE = '22023';
  END IF;
  BEGIN
    v_discount := trunc(NEW.discount_amount)::bigint;
  EXCEPTION WHEN numeric_value_out_of_range THEN
    RAISE EXCEPTION 'montant_remise_entier' USING ERRCODE = '22023';
  END;
  IF NEW.organization_id IS NULL THEN
    RAISE EXCEPTION 'plafond_remise' USING ERRCODE = '42501';
  END IF;

  v_operator := COALESCE(auth.uid(), NEW.user_id);
  SELECT s.seller_user_id INTO v_seller
  FROM public.register_seller_sessions s
  WHERE s.organization_id = NEW.organization_id
    AND s.store_id IS NOT DISTINCT FROM NEW.store_id
    AND s.operator_user_id = v_operator
    AND s.expires_at > now();
  v_seller := COALESCE(v_seller, v_operator);

  v_role := public.resolve_store_staff_role(NEW.organization_id, NEW.store_id, v_seller);
  SELECT c.max_discount_amount, c.max_discount_bps
    INTO v_max_amount, v_max_bps
  FROM public.resolve_store_discount_ceiling(NEW.organization_id, NEW.store_id, v_role) c;

  v_subtotal := COALESCE(NEW.subtotal, 0);
  IF v_discount > COALESCE(v_max_amount, 0)
     OR (
       v_subtotal > 0
       AND (v_discount::numeric * 10000) > (COALESCE(v_max_bps, 0)::numeric * v_subtotal)
     ) THEN
    RAISE EXCEPTION 'plafond_remise' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS sales_enforce_discount_ceiling ON public.sales;
CREATE TRIGGER sales_enforce_discount_ceiling
  BEFORE INSERT OR UPDATE OF discount_amount, subtotal ON public.sales
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_sale_discount_ceiling();

CREATE OR REPLACE FUNCTION public.staff_sale_actor(p_organization_id uuid, p_store_id uuid)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_seller uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_member_of_organization(p_organization_id) AND NOT public.is_super_admin() THEN
    RETURN NULL;
  END IF;
  SELECT s.seller_user_id INTO v_seller
  FROM public.register_seller_sessions s
  WHERE s.organization_id = p_organization_id
    AND s.store_id IS NOT DISTINCT FROM p_store_id
    AND s.operator_user_id = auth.uid()
    AND s.expires_at > now();
  RETURN COALESCE(v_seller, auth.uid());
END;
$fn$;

CREATE OR REPLACE FUNCTION public.authorize_sale_cancel(p_sale_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_sale public.sales%ROWTYPE;
  v_actor uuid;
  v_role public.app_role;
  v_can_cancel boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'acces_refuse' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_sale FROM public.sales WHERE id = p_sale_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'vente_introuvable' USING ERRCODE = 'P0002';
  END IF;
  IF v_sale.organization_id IS NULL
     OR (NOT public.is_member_of_organization(v_sale.organization_id) AND NOT public.is_super_admin()) THEN
    RAISE EXCEPTION 'acces_refuse' USING ERRCODE = '42501';
  END IF;

  v_actor := public.staff_sale_actor(v_sale.organization_id, v_sale.store_id);
  v_role := public.resolve_store_staff_role(v_sale.organization_id, v_sale.store_id, v_actor);
  SELECT c.can_cancel INTO v_can_cancel
  FROM public.resolve_store_discount_ceiling(v_sale.organization_id, v_sale.store_id, v_role) c;
  IF NOT COALESCE(v_can_cancel, false) THEN
    RAISE EXCEPTION 'annulation_interdite' USING ERRCODE = '42501';
  END IF;

  IF v_sale.cancelled_at IS NULL THEN
    UPDATE public.sales
    SET cancelled_at = now()
    WHERE id = p_sale_id AND organization_id = v_sale.organization_id AND cancelled_at IS NULL;
    INSERT INTO public.sale_cancel_authorizations (organization_id, store_id, sale_id, actor_id)
    VALUES (v_sale.organization_id, v_sale.store_id, p_sale_id, v_actor);
    PERFORM public.write_staff_action_log(
      v_sale.organization_id, v_sale.store_id, v_actor, 'cancel_authorized', p_sale_id, NULL,
      jsonb_build_object('role', v_role)
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'sale_id', p_sale_id,
    'already', v_sale.cancelled_at IS NOT NULL
  );
END;
$fn$;

CREATE OR REPLACE FUNCTION public.authorize_sale_refund(p_sale_id uuid, p_amount bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_sale public.sales%ROWTYPE;
  v_actor uuid;
  v_role public.app_role;
  v_can_refund boolean;
  v_already bigint;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'acces_refuse' USING ERRCODE = '42501';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'montant_invalide' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_sale FROM public.sales WHERE id = p_sale_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'vente_introuvable' USING ERRCODE = 'P0002';
  END IF;
  IF v_sale.organization_id IS NULL
     OR (NOT public.is_member_of_organization(v_sale.organization_id) AND NOT public.is_super_admin()) THEN
    RAISE EXCEPTION 'acces_refuse' USING ERRCODE = '42501';
  END IF;

  v_actor := public.staff_sale_actor(v_sale.organization_id, v_sale.store_id);
  v_role := public.resolve_store_staff_role(v_sale.organization_id, v_sale.store_id, v_actor);
  SELECT c.can_refund INTO v_can_refund
  FROM public.resolve_store_discount_ceiling(v_sale.organization_id, v_sale.store_id, v_role) c;
  IF NOT COALESCE(v_can_refund, false) THEN
    RAISE EXCEPTION 'remboursement_interdit' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(SUM(a.amount), 0) INTO v_already
  FROM public.sale_refund_authorizations a
  WHERE a.sale_id = p_sale_id AND a.organization_id = v_sale.organization_id;
  IF (v_already + p_amount)::numeric > COALESCE(v_sale.total_amount, 0) THEN
    RAISE EXCEPTION 'montant_excessif' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.sale_refund_authorizations (organization_id, store_id, sale_id, actor_id, amount)
  VALUES (v_sale.organization_id, v_sale.store_id, p_sale_id, v_actor, p_amount);
  PERFORM public.write_staff_action_log(
    v_sale.organization_id, v_sale.store_id, v_actor, 'refund_authorized', p_sale_id, p_amount,
    jsonb_build_object('role', v_role)
  );
  RETURN jsonb_build_object(
    'ok', true,
    'sale_id', p_sale_id,
    'amount', p_amount
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.hash_seller_pin(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.assert_store_staff_manager(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.assert_store_staff_admin(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.resolve_store_staff_role(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.resolve_store_discount_ceiling(uuid, uuid, public.app_role) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.write_staff_action_log(uuid, uuid, uuid, text, uuid, bigint, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.staff_store_organization(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.staff_default_limit(public.app_role) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.staff_sale_actor(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_sale_discount_ceiling() FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.assign_store_staff_role(uuid, uuid, uuid, public.app_role) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_store_role_limit(uuid, uuid, public.app_role, bigint, integer, boolean, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_store_seller_pin(uuid, uuid, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.verify_store_seller_pin(uuid, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_store_staff(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_staff_action_log(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.authorize_sale_cancel(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.authorize_sale_refund(uuid, bigint) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.assign_store_staff_role(uuid, uuid, uuid, public.app_role) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_store_role_limit(uuid, uuid, public.app_role, bigint, integer, boolean, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_store_seller_pin(uuid, uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.verify_store_seller_pin(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_store_staff(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_staff_action_log(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.authorize_sale_cancel(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.authorize_sale_refund(uuid, bigint) TO authenticated;
