-- Client suspendu pour impayé : il consulte et exporte, il ne vend plus et ne modifie plus.
--
-- Ne concerne que les clients activés dans saas_billing_accounts et suspendus
-- (suspended_on). Le statut 'read_only' posé par un autre chemin n'a pas changé d'effet.
-- Une vente faite hors ligne avant la suspension reste enregistrable : voir le point 3.

-- 1. État du client, lisible par tous ses utilisateurs (le compte ne l'est que par l'administrateur).
CREATE OR REPLACE FUNCTION public.is_my_organization_suspended()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.saas_billing_accounts a
                 WHERE a.suspended_on IS NOT NULL AND a.organization_id = public.get_user_organization_id())
         AND NOT public.is_super_admin();
$$;

-- 2. Blocage ───────────────────────────────────────────────────────────────
-- Un contrôle par requête, sur l'organisation de l'appelant : vaut aussi dans les fonctions
-- SECURITY DEFINER. Sans utilisateur (traitements du serveur, Stripe), rien n'est bloqué.
CREATE OR REPLACE FUNCTION public.guard_suspended_organization()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL
     AND current_setting('mkp.sale_before_suspension', true) IS DISTINCT FROM 'on'
     AND public.is_my_organization_suspended() THEN
    RAISE EXCEPTION 'Abonnement suspendu pour impayé : consultation seule' USING ERRCODE = 'MKSUS';
  END IF;
  RETURN NULL;
END;
$$;

-- Toutes les tables sauf celles-ci. À rappeler dans une migration qui crée une table :
--   SELECT public.attach_suspension_guards();
CREATE OR REPLACE FUNCTION public.attach_suspension_guards()
RETURNS integer LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_table text;
  v_count integer := 0;
BEGIN
  FOR v_table IN
    SELECT c.relname FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND NOT c.relispartition
      AND c.relname <> ALL (ARRAY[
        -- connexion, choix du magasin, verrouillage de la caisse
        'profiles', 'password_reset_tokens', 'register_seller_sessions',
        -- journaux et supervision
        'user_audit_log', 'user_activity_logs', 'staff_action_log', 'sync_conflicts',
        'device_offline_queue_snapshots', 'usage_counters',
        -- abonnement et paiement : il doit pouvoir régler
        'subscriptions', 'subscription_events', 'stripe_customers', 'stripe_events',
        'saas_billing_accounts', 'saas_invoices', 'saas_invoice_entries',
        -- demander de l'aide, retirer un consentement
        'support_tickets', 'support_ticket_messages', 'customer_message_consents'])
      AND NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = c.oid AND t.tgname = 'guard_suspended_organization')
    ORDER BY c.relname
  LOOP
    EXECUTE format('CREATE TRIGGER guard_suspended_organization BEFORE INSERT OR UPDATE OR DELETE ON public.%I
                    FOR EACH STATEMENT EXECUTE FUNCTION public.guard_suspended_organization()', v_table);
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END;
$$;
SELECT public.attach_suspension_guards();

-- 3. Ventes faites avant la suspension ─────────────────────────────────────
-- L'appareil appelle d'abord la fonction habituelle ; il ne passe ici que sur un refus MKSUS.
-- p_queued_at est l'heure notée par l'appareil : une horloge faussée peut tromper ce contrôle.
-- Ces ventes se retrouvent : sales.created_at est postérieur à suspended_on.
CREATE OR REPLACE FUNCTION public.record_sale_before_suspension(p_rpc text, p_args jsonb, p_queued_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_suspended_on date;
  v_args text;
  v_result jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Utilisateur non authentifié' USING ERRCODE = '42501';
  END IF;
  IF p_rpc IS NULL OR p_rpc <> ALL (ARRAY['create_sale_with_limit', 'create_sale_redeeming_loyalty',
       'create_credit_sale_atomic', 'increment_customer_credit_by_phone'])
     OR jsonb_typeof(p_args) IS DISTINCT FROM 'object' OR p_queued_at IS NULL THEN
    RAISE EXCEPTION 'Demande de reprise invalide' USING ERRCODE = '22023';
  END IF;
  SELECT suspended_on INTO v_suspended_on FROM public.saas_billing_accounts
  WHERE organization_id = public.get_user_organization_id();
  IF v_suspended_on IS NOT NULL AND (p_queued_at AT TIME ZONE 'Africa/Conakry')::date > v_suspended_on THEN
    RAISE EXCEPTION 'Abonnement suspendu pour impayé : vente faite après la suspension' USING ERRCODE = 'MKSUS';
  END IF;

  -- Mêmes noms d'arguments que l'appel habituel, convertis au type déclaré.
  SELECT string_agg(format('%I => %L::%s', a.name, p_args ->> a.name, format_type(a.type, NULL)), ', ')
  INTO v_args
  FROM (SELECT p.oid, p.proargnames, p.proargtypes FROM pg_proc p
        WHERE p.pronamespace = 'public'::regnamespace AND p.proname = p_rpc
          AND (SELECT coalesce(array_agg(k), '{}') FROM jsonb_object_keys(p_args) k) <@ p.proargnames
        ORDER BY p.pronargs LIMIT 1) f
  CROSS JOIN LATERAL unnest(f.proargnames[1:array_length(f.proargtypes::oid[], 1)], f.proargtypes::oid[]) AS a(name, type)
  WHERE p_args ? a.name;
  IF v_args IS NULL THEN
    RAISE EXCEPTION 'Arguments de vente inconnus' USING ERRCODE = '22023';
  END IF;

  PERFORM set_config('mkp.sale_before_suspension', 'on', true);
  EXECUTE format('SELECT to_jsonb(public.%I(%s))', p_rpc, v_args) INTO v_result;
  PERFORM set_config('mkp.sale_before_suspension', 'off', true);
  RETURN v_result;
END;
$$;

-- 4. Droits ────────────────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.guard_suspended_organization() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.attach_suspension_guards() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.is_my_organization_suspended() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_sale_before_suspension(text, jsonb, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_my_organization_suspended() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_sale_before_suspension(text, jsonb, timestamptz) TO authenticated;

NOTIFY pgrst, 'reload schema';
