-- Facturation mensuelle des abonnements MakitiPlus : comptes, factures, encaissements.
--
-- Règles décidées le 01/01/2027, identiques à dsig-ai-gateway
-- dev-accelerator/finance/billing.py (commit 7609c9b) ; un corpus tiré de ce
-- module est rejoué par src/test/saasBillingServer.test.ts.
--
--   - forfait mensuel payé d'avance, par mois civil ; premier mois au prorata ;
--   - hausse immédiate, différence due pour les jours restants ; baisse au mois suivant ;
--   - retard de 3 puis 7 jours : relance à faire ; 15 jours : suspension ;
--   - aucune facture pendant la suspension ; dette réglée, l'accès revient et
--     seuls les jours restants du mois de retour sont dus ;
--   - résiliation en fin de mois, sans remboursement ; seul un trop-perçu se rembourse ;
--   - arrondi au franc le plus proche ; TVA non traitée.
--
-- Rien ne change pour un client tant qu'un super_admin ne l'a pas activé ici :
-- aucune ligne n'est créée par cette migration, aucun traitement n'est planifié,
-- aucun message n'est envoyé, aucun paiement n'est déclenché.
--
-- LIMITE : la suspension pose subscriptions.status = 'read_only', qui ne bloque
-- PAS encore les ventes. Le blocage est l'objet d'une migration suivante.

-- 1. Tables ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.saas_billing_accounts (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  plan_id text NOT NULL REFERENCES public.plans(id),
  price numeric(18,0) NOT NULL CHECK (price >= 0),
  last_day date NOT NULL,
  next_plan_id text REFERENCES public.plans(id),
  service_end date,
  suspended_on date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON COLUMN public.saas_billing_accounts.price IS 'Prix du mois en cours, même si le tarif change ensuite.';
COMMENT ON COLUMN public.saas_billing_accounts.last_day IS 'Dernière opération ; toujours dans un mois déjà facturé.';

-- RESTRICT : une organisation facturée ne se supprime pas avec ses factures.
CREATE TABLE IF NOT EXISTS public.saas_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('subscription', 'upgrade')),
  plan_id text NOT NULL REFERENCES public.plans(id),
  period_start date NOT NULL,
  period_end date NOT NULL CHECK (period_end >= period_start),
  due_date date NOT NULL,
  amount numeric(18,0) NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'GNF' CHECK (currency = 'GNF'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, kind, period_start, plan_id)
);

-- Montants signés : payment > 0, refund et credit_note < 0, reversal = opposé de la ligne annulée.
CREATE TABLE IF NOT EXISTS public.saas_invoice_entries (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  invoice_id uuid NOT NULL REFERENCES public.saas_invoices(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('payment', 'refund', 'credit_note', 'reversal')),
  side text NOT NULL CHECK (side IN ('due', 'paid')),
  amount numeric(18,0) NOT NULL,
  entry_date date NOT NULL,
  reverses uuid UNIQUE REFERENCES public.saas_invoice_entries(id) ON DELETE RESTRICT,
  reference text CHECK (char_length(reference) BETWEEN 1 AND 100),
  note text CHECK (char_length(note) BETWEEN 1 AND 500),
  recorded_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (CASE kind WHEN 'payment' THEN amount > 0 WHEN 'reversal' THEN amount <> 0 ELSE amount < 0 END),
  CHECK ((kind = 'reversal') = (reverses IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS saas_invoice_entries_invoice_idx ON public.saas_invoice_entries (invoice_id, entry_date);

-- Lecture : super_admin, ou administrateur de l'organisation. Aucune écriture directe.
DO $$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['saas_billing_accounts', 'saas_invoices', 'saas_invoice_entries'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_table);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', v_table);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', v_table);
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated', v_table);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE public.%I TO service_role', v_table);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', v_table || '_select', v_table);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (
         public.is_super_admin() OR (organization_id = public.get_user_organization_id()
           AND public.has_role(auth.uid(), ''admin''::public.app_role)))', v_table || '_select', v_table);
  END LOOP;
END;
$$;

-- 2. Calculs (internes, SECURITY INVOKER : aucun droit supplémentaire) ──────
-- Jour civil de Conakry, et non celui du serveur.
CREATE OR REPLACE FUNCTION public.saas_billing_today()
RETURNS date LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT (now() AT TIME ZONE 'Africa/Conakry')::date;
$$;

CREATE OR REPLACE FUNCTION public.saas_month_end(p_day date)
RETURNS date LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT (date_trunc('month', p_day::timestamp) + interval '1 month' - interval '1 day')::date;
$$;

-- Part du mois due à partir de ce jour, compris. Un seul arrondi.
CREATE OR REPLACE FUNCTION public.saas_prorata(p_price numeric, p_day date)
RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT round(p_price * (public.saas_month_end(p_day) - p_day + 1) / extract(day FROM public.saas_month_end(p_day)));
$$;

-- Dû, payé, et depuis quand la facture est impayée. Un paiement rejeté après
-- coup relance le délai ; payé et rejeté le même jour, le délai continue.
CREATE OR REPLACE FUNCTION public.saas_invoice_balances(p_organization_id uuid, p_day date)
RETURNS TABLE (invoice_id uuid, due_date date, due numeric, paid numeric, unpaid_since date)
LANGUAGE sql STABLE SET search_path = public AS $$
  WITH days AS (
    SELECT e.invoice_id, e.entry_date,
           sum(e.amount) FILTER (WHERE e.side = 'due') AS due, sum(e.amount) FILTER (WHERE e.side = 'paid') AS paid
    FROM public.saas_invoice_entries e
    WHERE e.organization_id = p_organization_id AND e.entry_date <= p_day
    GROUP BY e.invoice_id, e.entry_date
  ), before AS (
    SELECT d.invoice_id, d.entry_date,
           coalesce(sum(d.due) OVER w, 0) AS due, coalesce(sum(d.paid) OVER w, 0) AS paid
    FROM days d
    WINDOW w AS (PARTITION BY d.invoice_id ORDER BY d.entry_date ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING)
  )
  SELECT i.id, i.due_date,
         i.amount + coalesce((SELECT sum(d.due) FROM days d WHERE d.invoice_id = i.id), 0),
         coalesce((SELECT sum(d.paid) FROM days d WHERE d.invoice_id = i.id), 0),
         greatest(i.due_date, (SELECT max(b.entry_date) FROM before b
                               WHERE b.invoice_id = i.id AND b.paid >= i.amount + b.due))
  FROM public.saas_invoices i
  WHERE i.organization_id = p_organization_id;
$$;

-- État conseillé, d'après la plus ancienne facture impayée.
CREATE OR REPLACE FUNCTION public.saas_billing_state(p_organization_id uuid, p_day date)
RETURNS TABLE (state text, overdue_days integer, unpaid_count integer, unpaid_amount numeric,
               overpaid_count integer, anomaly_count integer)
LANGUAGE sql STABLE SET search_path = public AS $$
  WITH b AS (SELECT * FROM public.saas_invoice_balances(p_organization_id, p_day)),
  late AS (SELECT coalesce(max(p_day - b.unpaid_since) FILTER (WHERE b.paid < b.due AND b.due_date <= p_day), 0) AS days FROM b)
  SELECT CASE WHEN late.days >= 15 THEN 'suspended' WHEN late.days >= 7 THEN 'reminder_2'
              WHEN late.days >= 3 THEN 'reminder_1' ELSE 'ok' END,
         late.days,
         (SELECT count(*)::int FROM b WHERE b.paid < b.due AND b.due_date <= p_day),
         (SELECT coalesce(sum(b.due - b.paid), 0) FROM b WHERE b.paid < b.due AND b.due_date <= p_day),
         (SELECT count(*)::int FROM b WHERE b.paid > b.due),
         -- Avoir supérieur à la facture, ou remboursement d'un paiement rejeté ensuite : argent à récupérer.
         (SELECT count(*)::int FROM b WHERE b.due < 0 OR b.paid < 0)
  FROM late;
$$;

-- 3. Opérations (internes) ─────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.saas_plan_price(p_plan_id text)
RETURNS numeric LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE
  v_plan public.plans;
BEGIN
  SELECT * INTO v_plan FROM public.plans WHERE id = p_plan_id;
  IF v_plan.id IS NULL OR v_plan.currency <> 'GNF' OR v_plan.price_monthly <= 0
     OR v_plan.price_monthly <> trunc(v_plan.price_monthly) THEN
    RAISE EXCEPTION 'Forfait sans prix mensuel entier en GNF' USING ERRCODE = '22023';
  END IF;
  RETURN v_plan.price_monthly;
END;
$$;

-- Une opération par organisation à la fois, jusqu'à la fin de la transaction.
CREATE OR REPLACE FUNCTION public.saas_billing_lock(p_organization_id uuid)
RETURNS void LANGUAGE sql SET search_path = public AS $$
  SELECT pg_advisory_xact_lock(hashtextextended('saas_billing:' || p_organization_id::text, 0));
$$;

-- p_day : jour de l'opération (ou mois à facturer) ; p_issued : jour réel d'émission.
CREATE OR REPLACE FUNCTION public.saas_billing_apply(
  p_organization_id uuid, p_action text, p_plan_id text, p_day date, p_issued date, p_actor uuid
)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  a public.saas_billing_accounts;
  v_old public.saas_billing_accounts;
  v_month date := date_trunc('month', p_day::timestamp)::date;
  v_paid_month date;
  v_kind text := 'subscription';
  v_start date := p_day;
  v_amount numeric := 0;
  v_price numeric;
  v_event text;
  v_invoice uuid;
  v_state record;
BEGIN
  PERFORM public.saas_billing_lock(p_organization_id);
  SELECT * INTO a FROM public.saas_billing_accounts WHERE organization_id = p_organization_id;
  v_old := a;
  v_paid_month := date_trunc('month', a.last_day::timestamp)::date;

  IF p_action = 'enroll' THEN
    IF a.organization_id IS NOT NULL AND (a.service_end IS NULL OR p_day <= a.service_end) THEN
      RAISE EXCEPTION 'Abonnement encore en service : changer ou reprendre' USING ERRCODE = '22023';
    END IF;
    v_price := public.saas_plan_price(p_plan_id);
    a := NULL;
    a.organization_id := p_organization_id; a.plan_id := p_plan_id; a.price := v_price; a.last_day := p_day;
    v_amount := public.saas_prorata(v_price, p_day);
    v_event := 'created';
  ELSE
    IF a.organization_id IS NULL THEN
      RAISE EXCEPTION 'Facturation non activée pour cette organisation' USING ERRCODE = '22023';
    END IF;
    -- Date cohérente avec l'historique. Un client suspendu n'est plus facturé : ses mois peuvent manquer.
    IF (p_action = 'renew' AND (v_month < v_paid_month OR p_issued < v_month)
        OR p_action <> 'renew' AND p_day < coalesce(a.suspended_on, a.last_day))
       AND NOT (p_action = 'cancel' AND a.service_end IS NOT NULL)
       AND NOT (p_action = 'suspend' AND a.suspended_on IS NOT NULL) THEN
      RAISE EXCEPTION 'Date antérieure à la dernière opération' USING ERRCODE = '22023';
    END IF;
    IF v_month <> v_paid_month AND (
         p_action IN ('change', 'resume') AND a.service_end IS NULL
         OR p_action = 'cancel' AND a.service_end IS NULL AND a.suspended_on IS NULL
         OR p_action = 'suspend' AND a.suspended_on IS NULL AND v_month <> public.saas_month_end(a.last_day) + 1) THEN
      RAISE EXCEPTION 'Mois différent du dernier mois facturé' USING ERRCODE = '22023';
    END IF;

    CASE p_action
    WHEN 'change' THEN
      IF a.service_end IS NOT NULL OR a.suspended_on IS NOT NULL THEN
        RAISE EXCEPTION 'Abonnement résilié ou suspendu' USING ERRCODE = '22023';
      END IF;
      v_price := public.saas_plan_price(p_plan_id);
      a.last_day := p_day;
      IF p_plan_id = a.plan_id THEN
        a.next_plan_id := NULL;  -- annule une baisse en attente
      ELSIF v_price <= a.price THEN
        a.next_plan_id := p_plan_id;
        v_event := 'downgraded';
      ELSE
        v_kind := 'upgrade';
        v_amount := public.saas_prorata(v_price - a.price, p_day);
        a.plan_id := p_plan_id; a.price := v_price; a.next_plan_id := NULL;
        v_event := 'upgraded';
      END IF;
    WHEN 'cancel' THEN
      IF a.service_end IS NULL THEN
        a.service_end := public.saas_month_end(a.last_day);
        a.last_day := least(p_day, a.service_end);
        v_event := 'cancelled';
      END IF;
    WHEN 'resume' THEN
      IF a.service_end IS NULL OR p_day > a.service_end THEN
        RAISE EXCEPTION 'Abonnement non résilié, ou service terminé' USING ERRCODE = '22023';
      END IF;
      a.service_end := NULL; a.last_day := p_day;
      v_event := 'subscription_reactivated';
    WHEN 'renew' THEN
      IF v_month > v_paid_month AND a.service_end IS NULL AND a.suspended_on IS NULL THEN
        IF v_month <> public.saas_month_end(a.last_day) + 1 THEN
          RAISE EXCEPTION 'Un mois précédent n''a pas été facturé' USING ERRCODE = '22023';
        END IF;
        a.plan_id := coalesce(a.next_plan_id, a.plan_id); a.next_plan_id := NULL;
        a.price := public.saas_plan_price(a.plan_id); a.last_day := v_month;
        v_start := v_month; v_amount := a.price;
        v_event := 'renewed';
      END IF;
    WHEN 'suspend' THEN
      IF a.suspended_on IS NULL THEN
        SELECT * INTO v_state FROM public.saas_billing_state(p_organization_id, p_day);
        IF v_state.state <> 'suspended' THEN
          RAISE EXCEPTION 'Retard insuffisant pour suspendre' USING ERRCODE = '22023';
        END IF;
        a.suspended_on := p_day; a.last_day := least(p_day, public.saas_month_end(a.last_day));
        v_event := 'read_only_started';
      END IF;
    WHEN 'reactivate' THEN
      IF a.suspended_on IS NULL THEN
        RAISE EXCEPTION 'Abonnement non suspendu' USING ERRCODE = '22023';
      END IF;
      SELECT * INTO v_state FROM public.saas_billing_state(p_organization_id, p_day);
      IF v_state.unpaid_count > 0 THEN
        RAISE EXCEPTION 'Dette non réglée' USING ERRCODE = '22023';
      END IF;
      IF v_month <> v_paid_month THEN
        IF a.service_end IS NOT NULL THEN
          RAISE EXCEPTION 'Service terminé : activer de nouveau' USING ERRCODE = '22023';
        END IF;
        a.plan_id := coalesce(a.next_plan_id, a.plan_id); a.next_plan_id := NULL;
        a.price := public.saas_plan_price(a.plan_id);
        v_amount := public.saas_prorata(a.price, p_day);
      END IF;
      a.suspended_on := NULL; a.last_day := p_day;
      v_event := 'subscription_reactivated';
    ELSE
      RAISE EXCEPTION 'Opération inconnue' USING ERRCODE = '22023';
    END CASE;
  END IF;

  IF a IS NOT DISTINCT FROM v_old THEN
    RETURN jsonb_build_object('changed', false, 'invoice_id', NULL);
  END IF;
  INSERT INTO public.saas_billing_accounts AS t
    (organization_id, plan_id, price, last_day, next_plan_id, service_end, suspended_on)
  VALUES (a.organization_id, a.plan_id, a.price, a.last_day, a.next_plan_id, a.service_end, a.suspended_on)
  ON CONFLICT (organization_id) DO UPDATE SET
    plan_id = EXCLUDED.plan_id, price = EXCLUDED.price, last_day = EXCLUDED.last_day,
    next_plan_id = EXCLUDED.next_plan_id, service_end = EXCLUDED.service_end,
    suspended_on = EXCLUDED.suspended_on, updated_at = now();

  IF v_amount > 0 THEN
    INSERT INTO public.saas_invoices (organization_id, kind, plan_id, period_start, period_end, due_date, amount)
    VALUES (p_organization_id, v_kind, a.plan_id, v_start, public.saas_month_end(v_start), greatest(p_issued, v_start), v_amount)
    RETURNING id INTO v_invoice;
  END IF;

  -- L'abonnement fait autorité pour l'accès ; seul ce chemin peut le modifier pour un client activé.
  PERFORM set_config('mkp.saas_billing', 'on', true);
  INSERT INTO public.subscriptions AS s
    (organization_id, plan_id, status, current_period_start, current_period_end)
  VALUES (p_organization_id, a.plan_id, CASE WHEN a.suspended_on IS NULL THEN 'active' ELSE 'read_only' END,
          date_trunc('month', a.last_day::timestamp) AT TIME ZONE 'Africa/Conakry',
          (public.saas_month_end(a.last_day) + 1)::timestamp AT TIME ZONE 'Africa/Conakry')
  ON CONFLICT (organization_id) DO UPDATE SET
    plan_id = EXCLUDED.plan_id, status = EXCLUDED.status,
    current_period_start = EXCLUDED.current_period_start, current_period_end = EXCLUDED.current_period_end,
    trial_ends_at = NULL, grace_period_ends_at = NULL,
    cancelled_at = CASE WHEN a.service_end IS NULL THEN NULL ELSE coalesce(s.cancelled_at, now()) END,
    updated_at = now();
  PERFORM set_config('mkp.saas_billing', 'off', true);
  UPDATE public.organizations SET
    subscription_plan = CASE WHEN a.plan_id = ANY (enum_range(NULL::public.subscription_plan)::text[])
      THEN a.plan_id::public.subscription_plan ELSE subscription_plan END,
    subscription_expires_at = (public.saas_month_end(a.last_day) + 1)::timestamp AT TIME ZONE 'Africa/Conakry',
    updated_at = now()
  WHERE id = p_organization_id;

  IF v_event IS NOT NULL THEN
    INSERT INTO public.subscription_events (organization_id, event_type, from_plan, to_plan, performed_by, metadata)
    VALUES (p_organization_id, v_event, v_old.plan_id, coalesce(a.next_plan_id, a.plan_id), p_actor,
            jsonb_build_object('source', 'saas_billing', 'action', p_action, 'day', p_day, 'invoice_id', v_invoice));
  END IF;
  RETURN jsonb_build_object('changed', true, 'invoice_id', v_invoice);
END;
$$;

-- p_amount : somme reçue (payment) ou montant juste de la facture (credit_note).
-- Le montant d'un remboursement est calculé : le trop-perçu exact, rien d'autre.
-- p_id : clé fournie par l'appelant ; la rejouer ne crée pas une seconde ligne.
CREATE OR REPLACE FUNCTION public.saas_billing_record(
  p_id uuid, p_invoice_id uuid, p_kind text, p_amount numeric, p_entry_date date,
  p_reverses uuid, p_reference text, p_note text, p_today date, p_actor uuid
)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_invoice public.saas_invoices;
  v_known public.saas_invoice_entries;
  v_origin public.saas_invoice_entries;
  v_account public.saas_billing_accounts;
  v_balance record;
  v_amount numeric;
  v_side text := 'paid';
  v_reactivated boolean := false;
BEGIN
  SELECT * INTO v_invoice FROM public.saas_invoices WHERE id = p_invoice_id;
  IF v_invoice.id IS NULL OR p_id IS NULL OR p_entry_date IS NULL THEN
    RAISE EXCEPTION 'Facture, clé et date requises' USING ERRCODE = '22023';
  END IF;
  PERFORM public.saas_billing_lock(v_invoice.organization_id);

  SELECT * INTO v_known FROM public.saas_invoice_entries WHERE id = p_id;
  IF v_known.id IS NOT NULL THEN
    IF v_known.invoice_id <> p_invoice_id OR v_known.kind <> p_kind OR v_known.reverses IS DISTINCT FROM p_reverses
       OR (p_kind = 'payment' AND (v_known.amount, v_known.entry_date) IS DISTINCT FROM (p_amount, p_entry_date)) THEN
      RAISE EXCEPTION 'Clé déjà utilisée pour une autre écriture' USING ERRCODE = '23505';
    END IF;
    RETURN jsonb_build_object('entry_id', p_id, 'amount', v_known.amount, 'replayed', true, 'reactivated', false);
  END IF;
  IF p_entry_date > p_today OR (p_kind IN ('refund', 'credit_note') AND p_entry_date <> p_today) THEN
    RAISE EXCEPTION 'Date refusée' USING ERRCODE = '22023';
  END IF;
  IF p_amount <> trunc(p_amount) OR p_amount < 0 THEN
    RAISE EXCEPTION 'Montant entier et positif requis' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_balance FROM public.saas_invoice_balances(v_invoice.organization_id, p_today) b WHERE b.invoice_id = p_invoice_id;

  CASE p_kind
  WHEN 'payment' THEN
    IF coalesce(p_amount, 0) = 0 THEN
      RAISE EXCEPTION 'Montant reçu requis' USING ERRCODE = '22023';
    END IF;
    v_amount := p_amount;
  WHEN 'credit_note' THEN
    IF p_amount IS NULL OR p_amount >= v_balance.due THEN
      RAISE EXCEPTION 'Un avoir ne peut que diminuer la facture' USING ERRCODE = '22023';
    END IF;
    v_amount := p_amount - v_balance.due;
    v_side := 'due';
  WHEN 'refund' THEN
    IF p_amount IS NOT NULL OR v_balance.due < 0 OR v_balance.paid <= v_balance.due THEN
      RAISE EXCEPTION 'Aucun trop-perçu à rembourser, ou montant fourni' USING ERRCODE = '22023';
    END IF;
    v_amount := v_balance.due - v_balance.paid;
  WHEN 'reversal' THEN
    SELECT * INTO v_origin FROM public.saas_invoice_entries WHERE id = p_reverses;
    IF v_origin.id IS NULL OR v_origin.invoice_id <> p_invoice_id OR v_origin.kind = 'reversal'
       OR v_origin.entry_date > p_entry_date OR p_amount IS NOT NULL THEN
      RAISE EXCEPTION 'Annulation sans écriture correspondante' USING ERRCODE = '22023';
    END IF;
    v_amount := -v_origin.amount;
    v_side := v_origin.side;
  ELSE
    RAISE EXCEPTION 'Nature inconnue' USING ERRCODE = '22023';
  END CASE;

  INSERT INTO public.saas_invoice_entries
    (id, organization_id, invoice_id, kind, side, amount, entry_date, reverses, reference, note, recorded_by)
  VALUES (p_id, v_invoice.organization_id, p_invoice_id, p_kind, v_side, v_amount, p_entry_date, p_reverses,
          nullif(btrim(p_reference), ''), nullif(btrim(p_note), ''), p_actor);

  -- « L'accès revient dès le paiement » : sans attendre le traitement du lendemain.
  SELECT * INTO v_account FROM public.saas_billing_accounts WHERE organization_id = v_invoice.organization_id;
  IF v_account.suspended_on IS NOT NULL AND p_today >= v_account.suspended_on
     AND (v_account.service_end IS NULL OR p_today <= v_account.service_end)
     AND (SELECT unpaid_count FROM public.saas_billing_state(v_invoice.organization_id, p_today)) = 0 THEN
    PERFORM public.saas_billing_apply(v_invoice.organization_id, 'reactivate', NULL, p_today, p_today, p_actor);
    v_reactivated := true;
  END IF;
  RETURN jsonb_build_object('entry_id', p_id, 'amount', v_amount, 'replayed', false, 'reactivated', v_reactivated);
END;
$$;

-- 4. Traitement quotidien ──────────────────────────────────────────────────
-- Relançable sans effet double. Suspendre passe toujours avant facturer un nouveau mois.
-- Une organisation en erreur n'arrête pas les autres. NON PLANIFIÉ par cette migration.
CREATE OR REPLACE FUNCTION public.saas_billing_run_at(p_day date)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_org uuid;
  a public.saas_billing_accounts;
  v_invoiced int := 0;
  v_suspended int := 0;
  v_errors jsonb := '[]'::jsonb;
BEGIN
  FOR v_org IN SELECT organization_id FROM public.saas_billing_accounts ORDER BY organization_id LOOP
    BEGIN
      LOOP
        PERFORM public.saas_billing_lock(v_org);
        SELECT * INTO a FROM public.saas_billing_accounts WHERE organization_id = v_org;
        EXIT WHEN a.organization_id IS NULL OR a.suspended_on IS NOT NULL OR p_day < a.last_day;
        IF a.service_end IS NOT NULL AND p_day > a.service_end THEN
          PERFORM set_config('mkp.saas_billing', 'on', true);
          UPDATE public.subscriptions SET status = 'cancelled', updated_at = now()
          WHERE organization_id = v_org AND status <> 'cancelled';
          PERFORM set_config('mkp.saas_billing', 'off', true);
          EXIT;
        END IF;
        IF p_day <= public.saas_month_end(public.saas_month_end(a.last_day) + 1)
           AND (SELECT state FROM public.saas_billing_state(v_org, p_day)) = 'suspended' THEN
          PERFORM public.saas_billing_apply(v_org, 'suspend', NULL, p_day, p_day, NULL);
          v_suspended := v_suspended + 1;
          EXIT;
        END IF;
        EXIT WHEN p_day <= public.saas_month_end(a.last_day);
        PERFORM public.saas_billing_apply(v_org, 'renew', NULL, public.saas_month_end(a.last_day) + 1, p_day, NULL);
        v_invoiced := v_invoiced + 1;
      END LOOP;
    EXCEPTION WHEN OTHERS THEN
      v_errors := v_errors || jsonb_build_object('organization_id', v_org, 'code', SQLSTATE);
    END;
  END LOOP;
  RETURN jsonb_build_object('day', p_day, 'invoiced', v_invoiced, 'suspended', v_suspended, 'errors', v_errors);
END;
$$;

CREATE OR REPLACE FUNCTION public.run_saas_billing()
RETURNS jsonb LANGUAGE sql SET search_path = public AS $$
  SELECT public.saas_billing_run_at(public.saas_billing_today());
$$;

-- 5. Accès du super_admin ──────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_saas_billing_action(
  p_organization_id uuid, p_action text, p_plan_id text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_day date;
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Accès refusé : réservé au super_admin.';
  END IF;
  v_day := public.saas_billing_today();
  IF p_action IS NULL OR p_action NOT IN ('enroll', 'change', 'cancel', 'resume') THEN
    RAISE EXCEPTION 'Opération inconnue' USING ERRCODE = '22023';
  END IF;
  IF p_action = 'enroll' THEN
    PERFORM public.saas_billing_lock(p_organization_id);
    -- Jamais deux paiements pour la même période : ni Stripe, ni une activation manuelle encore valable.
    IF EXISTS (SELECT 1 FROM public.stripe_customers c
               WHERE c.organization_id = p_organization_id AND c.stripe_subscription_id IS NOT NULL) THEN
      RAISE EXCEPTION 'Abonnement Stripe en cours : le résilier d''abord' USING ERRCODE = '22023';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.saas_billing_accounts b WHERE b.organization_id = p_organization_id)
       AND EXISTS (SELECT 1 FROM public.subscriptions s JOIN public.plans p ON p.id = s.plan_id
                   WHERE s.organization_id = p_organization_id AND p.price_monthly > 0
                     AND s.status IN ('active', 'past_due', 'grace_period') AND s.current_period_end > now()) THEN
      RAISE EXCEPTION 'Période déjà payée en cours : activer la facturation à son terme' USING ERRCODE = '22023';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.plans p WHERE p.id = p_plan_id AND p.is_active) THEN
      RAISE EXCEPTION 'Forfait inactif' USING ERRCODE = '22023';
    END IF;
  END IF;
  RETURN public.saas_billing_apply(p_organization_id, p_action, p_plan_id, v_day, v_day, auth.uid());
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_record_saas_entry(
  p_id uuid, p_invoice_id uuid, p_kind text, p_amount numeric DEFAULT NULL, p_entry_date date DEFAULT NULL,
  p_reverses uuid DEFAULT NULL, p_reference text DEFAULT NULL, p_note text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Accès refusé : réservé au super_admin.';
  END IF;
  RETURN public.saas_billing_record(p_id, p_invoice_id, p_kind, p_amount,
    coalesce(p_entry_date, public.saas_billing_today()), p_reverses, p_reference, p_note,
    public.saas_billing_today(), auth.uid());
END;
$$;

-- Relances à faire, suspensions, trop-perçus et anomalies. Lecture seule : n'envoie rien.
CREATE OR REPLACE FUNCTION public.admin_saas_billing_overview()
RETURNS TABLE (organization_id uuid, organization_name text, plan_id text, next_plan_id text, service_end date,
               suspended_on date, state text, overdue_days integer, unpaid_count integer, unpaid_amount numeric,
               overpaid_count integer, anomaly_count integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Accès refusé : réservé au super_admin.';
  END IF;
  RETURN QUERY
  SELECT a.organization_id, o.name::text, a.plan_id, a.next_plan_id, a.service_end, a.suspended_on,
         s.state, s.overdue_days, s.unpaid_count, s.unpaid_amount, s.overpaid_count, s.anomaly_count
  FROM public.saas_billing_accounts a
  JOIN public.organizations o ON o.id = a.organization_id
  CROSS JOIN LATERAL public.saas_billing_state(a.organization_id, public.saas_billing_today()) s
  ORDER BY s.overdue_days DESC, o.name;
END;
$$;

-- 6. Les autres chemins ne touchent plus un client activé ──────────────────
-- Stripe, activation manuelle et ancien cycle de vie écriraient un état contraire aux factures.
-- SECURITY DEFINER : voit le compte même si la RLS le cache à l'auteur de la modification.
CREATE OR REPLACE FUNCTION public.guard_saas_billed_subscription()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF current_setting('mkp.saas_billing', true) IS DISTINCT FROM 'on'
     AND EXISTS (SELECT 1 FROM public.saas_billing_accounts a WHERE a.organization_id = OLD.organization_id
                 AND (a.service_end IS NULL OR a.service_end >= public.saas_billing_today())) THEN
    RAISE EXCEPTION 'Client en facturation automatique : utiliser admin_saas_billing_action' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS guard_saas_billed_subscription ON public.subscriptions;
CREATE TRIGGER guard_saas_billed_subscription BEFORE UPDATE ON public.subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.guard_saas_billed_subscription();

-- Ancien cycle de vie : mêmes transitions, sauf pour les clients activés. Il remettait un
-- client expiré au forfait gratuit. SECURITY INVOKER : seuls pg_cron et service_role l'appellent.
CREATE OR REPLACE FUNCTION public.process_subscription_lifecycle()
RETURNS JSONB
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public
AS $$
DECLARE
  v_grace_to_read_only INT := 0;
  v_read_only_to_expired INT := 0;
  v_expired_to_starter INT := 0;
  v_org_id UUID;
  v_sub_id UUID;
BEGIN
  -- ─── Transition 1: grace_period → read_only ────────────────────────
  FOR v_org_id, v_sub_id IN
    SELECT s.organization_id, s.id
    FROM public.subscriptions s
    WHERE s.status = 'grace_period'
      AND NOT EXISTS (SELECT 1 FROM public.saas_billing_accounts a WHERE a.organization_id = s.organization_id)
      AND s.grace_period_ends_at IS NOT NULL
      AND s.grace_period_ends_at < NOW()
  LOOP
    UPDATE public.subscriptions SET
      status = 'read_only',
      updated_at = NOW()
    WHERE id = v_sub_id;

    INSERT INTO public.subscription_events (organization_id, event_type, to_plan, metadata)
    VALUES (v_org_id, 'read_only_started', 'starter', jsonb_build_object(
      'trigger', 'lifecycle_cron',
      'previous_status', 'grace_period',
      'grace_period_ends_at_was', (SELECT grace_period_ends_at FROM public.subscriptions WHERE id = v_sub_id)
    ));

    v_grace_to_read_only := v_grace_to_read_only + 1;
  END LOOP;

  -- ─── Transition 2: read_only → expired (after 14 days) ─────────────
  FOR v_org_id, v_sub_id IN
    SELECT s.organization_id, s.id
    FROM public.subscriptions s
    WHERE s.status = 'read_only'
      AND NOT EXISTS (SELECT 1 FROM public.saas_billing_accounts a WHERE a.organization_id = s.organization_id)
      AND s.updated_at < NOW() - INTERVAL '14 days'
  LOOP
    UPDATE public.subscriptions SET
      status = 'expired',
      updated_at = NOW()
    WHERE id = v_sub_id;

    INSERT INTO public.subscription_events (organization_id, event_type, to_plan, metadata)
    VALUES (v_org_id, 'expired', 'starter', jsonb_build_object(
      'trigger', 'lifecycle_cron',
      'previous_status', 'read_only',
      'days_read_only', 14
    ));

    v_read_only_to_expired := v_read_only_to_expired + 1;
  END LOOP;

  -- ─── Transition 3: expired → auto-downgrade to starter (after 30 days)
  FOR v_org_id, v_sub_id IN
    SELECT s.organization_id, s.id
    FROM public.subscriptions s
    WHERE s.status = 'expired'
      AND NOT EXISTS (SELECT 1 FROM public.saas_billing_accounts a WHERE a.organization_id = s.organization_id)
      AND s.plan_id != 'starter'
      AND s.updated_at < NOW() - INTERVAL '30 days'
  LOOP
    UPDATE public.subscriptions SET
      plan_id = 'starter',
      status = 'active',
      current_period_start = NOW(),
      current_period_end = NOW() + INTERVAL '30 days',
      trial_ends_at = NULL,
      grace_period_ends_at = NULL,
      updated_at = NOW()
    WHERE id = v_sub_id;

    -- Clear Stripe subscription ID
    UPDATE public.stripe_customers SET
      stripe_subscription_id = NULL,
      updated_at = NOW()
    WHERE organization_id = v_org_id;

    INSERT INTO public.subscription_events (organization_id, event_type, from_plan, to_plan, metadata)
    VALUES (v_org_id, 'auto_downgraded',
      (SELECT plan_id FROM public.subscriptions WHERE id = v_sub_id),
      'starter',
      jsonb_build_object(
        'trigger', 'lifecycle_cron',
        'previous_status', 'expired',
        'days_expired', 30
      )
    );

    v_expired_to_starter := v_expired_to_starter + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'grace_to_read_only', v_grace_to_read_only,
    'read_only_to_expired', v_read_only_to_expired,
    'expired_to_starter', v_expired_to_starter,
    'processed_at', NOW()
  );
END;
$$;

-- 7. Droits ────────────────────────────────────────────────────────────────
DO $$
DECLARE
  v_fn regprocedure;
BEGIN
  FOR v_fn IN
    SELECT p.oid::regprocedure FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY[
      'saas_billing_today', 'saas_month_end', 'saas_prorata', 'saas_invoice_balances', 'saas_billing_state',
      'saas_plan_price', 'saas_billing_lock', 'saas_billing_apply', 'saas_billing_record', 'saas_billing_run_at',
      'run_saas_billing', 'process_subscription_lifecycle'])
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', v_fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', v_fn);
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_saas_billed_subscription() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_saas_billing_action(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_record_saas_entry(uuid, uuid, text, numeric, date, uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_saas_billing_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_saas_billing_action(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_record_saas_entry(uuid, uuid, text, numeric, date, uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_saas_billing_overview() TO authenticated;

NOTIFY pgrst, 'reload schema';
