-- G14 — payment reminders (consent, template, history, dedup, unsubscribe)
-- and idempotent POS loyalty earns.
-- External SMS / WhatsApp / email providers are not called.
-- Amounts are integer minor units (bigint). No pilot data.

-- ─── Reminder tables ─────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.customer_message_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('sms', 'whatsapp', 'email')),
  consented_at timestamptz NOT NULL DEFAULT now(),
  consent_source text NOT NULL CHECK (char_length(btrim(consent_source)) BETWEEN 1 AND 120),
  unsubscribed_at timestamptz,
  unsubscribe_token text NOT NULL UNIQUE,
  UNIQUE (organization_id, customer_id, channel)
);

CREATE TABLE IF NOT EXISTS public.message_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('sms', 'whatsapp', 'email')),
  locale text NOT NULL CHECK (locale IN ('fr', 'en')),
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 480),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, channel, locale)
);

CREATE TABLE IF NOT EXISTS public.payment_reminder_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('sms', 'whatsapp', 'email')),
  template_id uuid NOT NULL REFERENCES public.message_templates(id) ON DELETE RESTRICT,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  due_date date NOT NULL,
  dedup_key text NOT NULL,
  status text NOT NULL DEFAULT 'queued_local' CHECK (status = 'queued_local'),
  external_dispatch text NOT NULL DEFAULT 'disabled' CHECK (external_dispatch IN ('disabled', 'ready')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, dedup_key)
);

CREATE INDEX IF NOT EXISTS idx_payment_reminder_history_customer
  ON public.payment_reminder_history (organization_id, customer_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.message_connector_settings (
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('sms', 'whatsapp', 'email')),
  configured boolean NOT NULL DEFAULT false,
  explicitly_authorized boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, channel)
);

CREATE TABLE IF NOT EXISTS public.loyalty_program_settings (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  minor_units_per_point integer NOT NULL DEFAULT 1000 CHECK (minor_units_per_point >= 1),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.loyalty_transactions
  ADD COLUMN IF NOT EXISTS sale_number text,
  ADD COLUMN IF NOT EXISTS amount_minor bigint;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'loyalty_transactions_amount_minor_check'
  ) THEN
    ALTER TABLE public.loyalty_transactions
      ADD CONSTRAINT loyalty_transactions_amount_minor_check
      CHECK (amount_minor IS NULL OR amount_minor > 0);
  END IF;
END $$;

-- One earn per sale number inside an organization. Replays must not add points.
CREATE UNIQUE INDEX IF NOT EXISTS loyalty_earn_org_sale_number_uidx
  ON public.loyalty_transactions (organization_id, sale_number)
  WHERE type = 'earn' AND sale_number IS NOT NULL;

ALTER TABLE public.customer_message_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_reminder_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_connector_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_program_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS customer_message_consents_select ON public.customer_message_consents;
CREATE POLICY customer_message_consents_select ON public.customer_message_consents
  FOR SELECT TO authenticated
  USING (
    organization_id = public.get_user_organization_id()
    AND (
      public.has_role(auth.uid(), 'admin')
      OR public.has_role(auth.uid(), 'manager')
      OR public.has_role(auth.uid(), 'comptable')
    )
  );

DROP POLICY IF EXISTS message_templates_select ON public.message_templates;
CREATE POLICY message_templates_select ON public.message_templates
  FOR SELECT TO authenticated
  USING (
    organization_id = public.get_user_organization_id()
    AND (
      public.has_role(auth.uid(), 'admin')
      OR public.has_role(auth.uid(), 'manager')
      OR public.has_role(auth.uid(), 'comptable')
    )
  );

DROP POLICY IF EXISTS payment_reminder_history_select ON public.payment_reminder_history;
CREATE POLICY payment_reminder_history_select ON public.payment_reminder_history
  FOR SELECT TO authenticated
  USING (
    organization_id = public.get_user_organization_id()
    AND (
      public.has_role(auth.uid(), 'admin')
      OR public.has_role(auth.uid(), 'manager')
      OR public.has_role(auth.uid(), 'comptable')
    )
  );

DROP POLICY IF EXISTS message_connector_settings_select ON public.message_connector_settings;
CREATE POLICY message_connector_settings_select ON public.message_connector_settings
  FOR SELECT TO authenticated
  USING (
    organization_id = public.get_user_organization_id()
    AND (
      public.has_role(auth.uid(), 'admin')
      OR public.has_role(auth.uid(), 'manager')
      OR public.has_role(auth.uid(), 'comptable')
    )
  );

DROP POLICY IF EXISTS loyalty_program_settings_select ON public.loyalty_program_settings;
CREATE POLICY loyalty_program_settings_select ON public.loyalty_program_settings
  FOR SELECT TO authenticated
  USING (organization_id = public.get_user_organization_id());

-- No INSERT/UPDATE/DELETE policies: clients must go through the functions below.

-- ─── Staff and customer resolution ───────────────────────────

CREATE OR REPLACE FUNCTION public.assert_payment_reminder_staff()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  IF NOT (
    public.has_role(auth.uid(), 'admin')
    OR public.has_role(auth.uid(), 'manager')
    OR public.has_role(auth.uid(), 'comptable')
  ) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.resolve_reminder_customer(
  p_customer_id uuid,
  p_customer_phone text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_org uuid;
  v_id uuid;
  v_count integer;
  v_phone text;
BEGIN
  v_org := public.get_user_organization_id();
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'missing_organization';
  END IF;

  IF p_customer_id IS NOT NULL THEN
    SELECT id INTO v_id
    FROM public.customers
    WHERE id = p_customer_id AND organization_id = v_org;
    IF v_id IS NULL THEN
      RAISE EXCEPTION 'customer_unresolved';
    END IF;
    RETURN v_id;
  END IF;

  v_phone := btrim(COALESCE(p_customer_phone, ''));
  IF v_phone = '' THEN
    RAISE EXCEPTION 'customer_unresolved';
  END IF;

  SELECT count(*) INTO v_count
  FROM public.customers
  WHERE organization_id = v_org AND btrim(phone) = v_phone;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'customer_unresolved';
  END IF;

  SELECT id INTO v_id
  FROM public.customers
  WHERE organization_id = v_org AND btrim(phone) = v_phone;
  RETURN v_id;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.grant_message_consent(
  p_channel text,
  p_consent_source text,
  p_customer_id uuid DEFAULT NULL,
  p_customer_phone text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_org uuid;
  v_customer_id uuid;
  v_token text;
  v_source text;
BEGIN
  PERFORM public.assert_payment_reminder_staff();
  v_org := public.get_user_organization_id();
  IF p_channel NOT IN ('sms', 'whatsapp', 'email') THEN
    RAISE EXCEPTION 'invalid_channel';
  END IF;
  v_source := btrim(COALESCE(p_consent_source, ''));
  IF char_length(v_source) < 1 OR char_length(v_source) > 120 THEN
    RAISE EXCEPTION 'invalid_consent';
  END IF;
  v_customer_id := public.resolve_reminder_customer(p_customer_id, p_customer_phone);
  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');

  INSERT INTO public.customer_message_consents (
    organization_id, customer_id, channel, consent_source, unsubscribe_token
  ) VALUES (
    v_org, v_customer_id, p_channel, v_source, v_token
  )
  ON CONFLICT (organization_id, customer_id, channel) DO UPDATE
  SET consented_at = now(),
      consent_source = EXCLUDED.consent_source,
      unsubscribed_at = NULL,
      unsubscribe_token = EXCLUDED.unsubscribe_token
  RETURNING unsubscribe_token INTO v_token;

  RETURN jsonb_build_object(
    'ok', true,
    'customer_id', v_customer_id,
    'channel', p_channel,
    'unsubscribe_path', '/unsubscribe/' || v_token
  );
END;
$fn$;

-- Public unsubscribe. Anonymous callers are authorized by the token alone.
-- A signed-in caller may use that token only inside their own organization.
-- The response does not reveal whether a row matched.
CREATE OR REPLACE FUNCTION public.unsubscribe_message_consent(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_caller uuid;
  v_caller_org uuid;
BEGIN
  v_caller := auth.uid();
  v_caller_org := public.get_user_organization_id();
  IF p_token IS NOT NULL AND char_length(p_token) >= 32 THEN
    UPDATE public.customer_message_consents
    SET unsubscribed_at = now()
    WHERE unsubscribe_token = p_token
      AND unsubscribed_at IS NULL
      AND (
        v_caller IS NULL
        OR v_caller_org IS NULL
        OR organization_id = v_caller_org
      );
  END IF;
  RETURN jsonb_build_object('ok', true);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.save_message_template(
  p_channel text,
  p_locale text,
  p_body text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_org uuid;
  v_id uuid;
  v_body text;
BEGIN
  PERFORM public.assert_payment_reminder_staff();
  v_org := public.get_user_organization_id();
  IF p_channel NOT IN ('sms', 'whatsapp', 'email') THEN
    RAISE EXCEPTION 'invalid_channel';
  END IF;
  IF p_locale NOT IN ('fr', 'en') THEN
    RAISE EXCEPTION 'invalid_template';
  END IF;
  v_body := btrim(COALESCE(p_body, ''));
  IF char_length(v_body) < 1 OR char_length(v_body) > 480 THEN
    RAISE EXCEPTION 'invalid_template';
  END IF;

  INSERT INTO public.message_templates (organization_id, channel, locale, body)
  VALUES (v_org, p_channel, p_locale, v_body)
  ON CONFLICT (organization_id, channel, locale) DO UPDATE
  SET body = EXCLUDED.body, updated_at = now()
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'template_id', v_id);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.set_message_connector_settings(
  p_channel text,
  p_configured boolean,
  p_explicitly_authorized boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_org uuid;
BEGIN
  PERFORM public.assert_payment_reminder_staff();
  v_org := public.get_user_organization_id();
  IF p_channel NOT IN ('sms', 'whatsapp', 'email') THEN
    RAISE EXCEPTION 'invalid_channel';
  END IF;
  IF p_configured IS NULL OR p_explicitly_authorized IS NULL THEN
    RAISE EXCEPTION 'invalid_channel';
  END IF;

  INSERT INTO public.message_connector_settings (
    organization_id, channel, configured, explicitly_authorized
  ) VALUES (
    v_org, p_channel, p_configured, p_explicitly_authorized
  )
  ON CONFLICT (organization_id, channel) DO UPDATE
  SET configured = EXCLUDED.configured,
      explicitly_authorized = EXCLUDED.explicitly_authorized,
      updated_at = now();

  RETURN jsonb_build_object(
    'ok', true,
    'channel', p_channel,
    'configured', p_configured,
    'explicitly_authorized', p_explicitly_authorized
  );
END;
$fn$;

CREATE OR REPLACE FUNCTION public.queue_payment_reminder(
  p_channel text,
  p_template_id uuid,
  p_amount_minor bigint,
  p_due_date date,
  p_customer_id uuid DEFAULT NULL,
  p_customer_phone text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_org uuid;
  v_customer_id uuid;
  v_unsubscribed timestamptz;
  v_template_channel text;
  v_dedup text;
  v_existing uuid;
  v_configured boolean;
  v_authorized boolean;
  v_dispatch text;
  v_id uuid;
BEGIN
  PERFORM public.assert_payment_reminder_staff();
  v_org := public.get_user_organization_id();
  IF p_channel NOT IN ('sms', 'whatsapp', 'email') THEN
    RAISE EXCEPTION 'invalid_channel';
  END IF;
  IF p_amount_minor IS NULL OR p_amount_minor <= 0 THEN
    RAISE EXCEPTION 'invalid_amount';
  END IF;
  IF p_due_date IS NULL THEN
    RAISE EXCEPTION 'invalid_due_date';
  END IF;

  v_customer_id := public.resolve_reminder_customer(p_customer_id, p_customer_phone);

  SELECT unsubscribed_at INTO v_unsubscribed
  FROM public.customer_message_consents
  WHERE organization_id = v_org
    AND customer_id = v_customer_id
    AND channel = p_channel;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'missing_consent';
  END IF;
  IF v_unsubscribed IS NOT NULL THEN
    RAISE EXCEPTION 'unsubscribed';
  END IF;

  SELECT channel INTO v_template_channel
  FROM public.message_templates
  WHERE id = p_template_id AND organization_id = v_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid_template';
  END IF;
  IF v_template_channel <> p_channel THEN
    RAISE EXCEPTION 'channel_mismatch';
  END IF;

  v_dedup := v_customer_id::text || '|' || p_channel || '|' || p_template_id::text
    || '|' || to_char(p_due_date, 'YYYY-MM-DD') || '|' || p_amount_minor::text;

  SELECT id INTO v_existing
  FROM public.payment_reminder_history
  WHERE organization_id = v_org AND dedup_key = v_dedup;
  IF v_existing IS NOT NULL THEN
    RAISE EXCEPTION 'duplicate';
  END IF;

  SELECT configured, explicitly_authorized INTO v_configured, v_authorized
  FROM public.message_connector_settings
  WHERE organization_id = v_org AND channel = p_channel;

  v_dispatch := 'disabled';
  IF COALESCE(v_configured, false) AND COALESCE(v_authorized, false) THEN
    v_dispatch := 'ready';
  END IF;

  INSERT INTO public.payment_reminder_history (
    organization_id, customer_id, channel, template_id, amount_minor, due_date,
    dedup_key, status, external_dispatch
  ) VALUES (
    v_org, v_customer_id, p_channel, p_template_id, p_amount_minor, p_due_date,
    v_dedup, 'queued_local', v_dispatch
  )
  RETURNING id INTO v_id;

  RETURN jsonb_build_object(
    'queued', true,
    'history_id', v_id,
    'external_dispatch', v_dispatch,
    'dedup_key', v_dedup
  );
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'duplicate';
END;
$fn$;

-- Re-checks consent and the connector flags. Never performs provider I/O.
CREATE OR REPLACE FUNCTION public.dispatch_payment_reminder(p_history_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_org uuid;
  v_customer_id uuid;
  v_channel text;
  v_unsubscribed timestamptz;
  v_configured boolean;
  v_authorized boolean;
BEGIN
  PERFORM public.assert_payment_reminder_staff();
  v_org := public.get_user_organization_id();

  SELECT customer_id, channel INTO v_customer_id, v_channel
  FROM public.payment_reminder_history
  WHERE id = p_history_id AND organization_id = v_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid_template';
  END IF;

  SELECT unsubscribed_at INTO v_unsubscribed
  FROM public.customer_message_consents
  WHERE organization_id = v_org
    AND customer_id = v_customer_id
    AND channel = v_channel;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('dispatched', false, 'reason', 'missing_consent');
  END IF;
  IF v_unsubscribed IS NOT NULL THEN
    RETURN jsonb_build_object('dispatched', false, 'reason', 'unsubscribed');
  END IF;

  SELECT configured, explicitly_authorized INTO v_configured, v_authorized
  FROM public.message_connector_settings
  WHERE organization_id = v_org AND channel = v_channel;

  IF NOT COALESCE(v_configured, false) THEN
    RETURN jsonb_build_object('dispatched', false, 'reason', 'not_configured');
  END IF;
  IF NOT COALESCE(v_authorized, false) THEN
    RETURN jsonb_build_object('dispatched', false, 'reason', 'not_authorized');
  END IF;

  RETURN jsonb_build_object('dispatched', false, 'reason', 'provider_not_wired');
END;
$fn$;

CREATE OR REPLACE FUNCTION public.list_payment_reminder_desk()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_org uuid;
  v_consents jsonb;
  v_templates jsonb;
  v_history jsonb;
  v_connectors jsonb;
  v_enabled boolean;
  v_rate integer;
BEGIN
  PERFORM public.assert_payment_reminder_staff();
  v_org := public.get_user_organization_id();

  SELECT COALESCE(jsonb_agg(row_to_json(x)::jsonb), '[]'::jsonb) INTO v_consents
  FROM (
    SELECT
      c.id,
      c.customer_id,
      cu.name AS customer_name,
      c.channel,
      c.consent_source,
      c.consented_at,
      c.unsubscribed_at,
      '/unsubscribe/' || c.unsubscribe_token AS unsubscribe_path
    FROM public.customer_message_consents c
    JOIN public.customers cu ON cu.id = c.customer_id
    WHERE c.organization_id = v_org
    ORDER BY c.consented_at DESC
    LIMIT 200
  ) x;

  SELECT COALESCE(jsonb_agg(row_to_json(x)::jsonb), '[]'::jsonb) INTO v_templates
  FROM (
    SELECT id, channel, locale, body
    FROM public.message_templates
    WHERE organization_id = v_org
    ORDER BY channel, locale
  ) x;

  SELECT COALESCE(jsonb_agg(row_to_json(x)::jsonb), '[]'::jsonb) INTO v_history
  FROM (
    SELECT id, customer_id, channel, amount_minor, due_date, status, external_dispatch, created_at
    FROM public.payment_reminder_history
    WHERE organization_id = v_org
    ORDER BY created_at DESC
    LIMIT 100
  ) x;

  SELECT COALESCE(jsonb_agg(row_to_json(x)::jsonb), '[]'::jsonb) INTO v_connectors
  FROM (
    SELECT
      ch.channel,
      COALESCE(s.configured, false) AS configured,
      COALESCE(s.explicitly_authorized, false) AS explicitly_authorized
    FROM (VALUES ('sms'), ('whatsapp'), ('email')) AS ch(channel)
    LEFT JOIN public.message_connector_settings s
      ON s.organization_id = v_org AND s.channel = ch.channel
  ) x;

  SELECT enabled, minor_units_per_point INTO v_enabled, v_rate
  FROM public.loyalty_program_settings
  WHERE organization_id = v_org;

  RETURN jsonb_build_object(
    'consents', v_consents,
    'templates', v_templates,
    'history', v_history,
    'connectors', v_connectors,
    'loyalty', jsonb_build_object(
      'enabled', COALESCE(v_enabled, false),
      'minor_units_per_point', COALESCE(v_rate, 1000)
    )
  );
END;
$fn$;

CREATE OR REPLACE FUNCTION public.set_loyalty_program(
  p_enabled boolean,
  p_minor_units_per_point integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_org uuid;
BEGIN
  PERFORM public.assert_payment_reminder_staff();
  v_org := public.get_user_organization_id();
  IF p_enabled IS NULL OR p_minor_units_per_point IS NULL OR p_minor_units_per_point < 1 THEN
    RAISE EXCEPTION 'invalid_amount';
  END IF;

  INSERT INTO public.loyalty_program_settings (organization_id, enabled, minor_units_per_point)
  VALUES (v_org, p_enabled, p_minor_units_per_point)
  ON CONFLICT (organization_id) DO UPDATE
  SET enabled = EXCLUDED.enabled,
      minor_units_per_point = EXCLUDED.minor_units_per_point,
      updated_at = now();

  RETURN jsonb_build_object(
    'ok', true,
    'enabled', p_enabled,
    'minor_units_per_point', p_minor_units_per_point
  );
END;
$fn$;

-- Idempotent earn for one sale number. The amount is read from the sale row.
CREATE OR REPLACE FUNCTION public.earn_loyalty_points_for_sale(
  p_sale_id uuid,
  p_sale_number text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_org uuid;
  v_sale public.sales%ROWTYPE;
  v_existing_points integer;
  v_enabled boolean;
  v_rate integer;
  v_amount bigint;
  v_points integer;
  v_customer_id uuid;
  v_phone text;
  v_match_count integer;
  v_account_id uuid;
  v_balance integer;
  v_new_balance integer;
BEGIN
  v_org := public.get_user_organization_id();
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'missing_organization';
  END IF;
  IF p_sale_number IS NULL OR btrim(p_sale_number) = '' OR p_sale_id IS NULL THEN
    RAISE EXCEPTION 'missing_sale_number';
  END IF;

  SELECT * INTO v_sale
  FROM public.sales
  WHERE id = p_sale_id
    AND organization_id = v_org
    AND sale_number = p_sale_number
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'sale_not_found';
  END IF;

  -- Replay of the same sale number returns the points already stored.
  SELECT points INTO v_existing_points
  FROM public.loyalty_transactions
  WHERE organization_id = v_org
    AND sale_number = p_sale_number
    AND type = 'earn';

  IF v_existing_points IS NOT NULL THEN
    RETURN jsonb_build_object(
      'idempotent_replay', true,
      'points', v_existing_points,
      'reason', 'already_earned'
    );
  END IF;

  IF v_sale.total_amount IS NULL
     OR v_sale.total_amount <= 0
     OR v_sale.total_amount <> trunc(v_sale.total_amount) THEN
    RAISE EXCEPTION 'invalid_amount';
  END IF;
  v_amount := v_sale.total_amount::bigint;

  SELECT enabled, minor_units_per_point INTO v_enabled, v_rate
  FROM public.loyalty_program_settings
  WHERE organization_id = v_org;

  IF NOT COALESCE(v_enabled, false) THEN
    RETURN jsonb_build_object('idempotent_replay', false, 'points', 0, 'reason', 'loyalty_disabled');
  END IF;
  IF v_rate IS NULL OR v_rate < 1 OR v_amount / v_rate > 2147483647 THEN
    RAISE EXCEPTION 'invalid_amount';
  END IF;
  v_points := (v_amount / v_rate)::integer;

  IF v_sale.customer_id IS NOT NULL THEN
    SELECT id, btrim(phone) INTO v_customer_id, v_phone
    FROM public.customers
    WHERE id = v_sale.customer_id AND organization_id = v_org;
    IF v_customer_id IS NULL THEN
      RAISE EXCEPTION 'customer_unresolved';
    END IF;
    IF v_sale.customer_phone IS NOT NULL
       AND btrim(v_sale.customer_phone) <> ''
       AND v_phone IS DISTINCT FROM btrim(v_sale.customer_phone) THEN
      RETURN jsonb_build_object('idempotent_replay', false, 'points', 0, 'reason', 'customer_unresolved');
    END IF;
  ELSIF v_sale.customer_phone IS NOT NULL AND btrim(v_sale.customer_phone) <> '' THEN
    SELECT count(*) INTO v_match_count
    FROM public.customers
    WHERE organization_id = v_org AND btrim(phone) = btrim(v_sale.customer_phone);
    IF v_match_count <> 1 THEN
      RETURN jsonb_build_object('idempotent_replay', false, 'points', 0, 'reason', 'customer_unresolved');
    END IF;
    SELECT id INTO v_customer_id
    FROM public.customers
    WHERE organization_id = v_org AND btrim(phone) = btrim(v_sale.customer_phone);
  ELSE
    RETURN jsonb_build_object('idempotent_replay', false, 'points', 0, 'reason', 'customer_required');
  END IF;

  INSERT INTO public.loyalty_accounts (organization_id, customer_id, points_balance, total_points_earned)
  VALUES (v_org, v_customer_id, 0, 0)
  ON CONFLICT (organization_id, customer_id) DO NOTHING;

  SELECT id, points_balance INTO v_account_id, v_balance
  FROM public.loyalty_accounts
  WHERE organization_id = v_org AND customer_id = v_customer_id
  FOR UPDATE;

  v_new_balance := v_balance + v_points;
  IF v_new_balance > 2147483647 THEN
    RAISE EXCEPTION 'invalid_amount';
  END IF;

  BEGIN
    INSERT INTO public.loyalty_transactions (
      organization_id, account_id, customer_id, type, points, balance_after,
      description, sale_id, sale_number, amount_minor, created_by
    ) VALUES (
      v_org, v_account_id, v_customer_id, 'earn', v_points, v_new_balance,
      'sale_earn', p_sale_id, p_sale_number, v_amount, auth.uid()
    );

    UPDATE public.loyalty_accounts
    SET points_balance = points_balance + v_points,
        total_points_earned = total_points_earned + v_points
    WHERE id = v_account_id;
  EXCEPTION
    WHEN unique_violation THEN
      SELECT points INTO v_existing_points
      FROM public.loyalty_transactions
      WHERE organization_id = v_org
        AND sale_number = p_sale_number
        AND type = 'earn';
      RETURN jsonb_build_object(
        'idempotent_replay', true,
        'points', COALESCE(v_existing_points, 0),
        'reason', 'already_earned'
      );
  END;

  IF v_points > 0 THEN
    PERFORM public.update_loyalty_tier(v_account_id);
  END IF;

  RETURN jsonb_build_object(
    'idempotent_replay', false,
    'points', v_points,
    'balance', v_new_balance,
    'reason', 'earned'
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.assert_payment_reminder_staff() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.resolve_reminder_customer(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.grant_message_consent(text, text, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.unsubscribe_message_consent(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.save_message_template(text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_message_connector_settings(text, boolean, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.queue_payment_reminder(text, uuid, bigint, date, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.dispatch_payment_reminder(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.list_payment_reminder_desk() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_loyalty_program(boolean, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.earn_loyalty_points_for_sale(uuid, text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.grant_message_consent(text, text, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.unsubscribe_message_consent(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_message_template(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_message_connector_settings(text, boolean, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.queue_payment_reminder(text, uuid, bigint, date, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_payment_reminder(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_payment_reminder_desk() TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_loyalty_program(boolean, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.earn_loyalty_points_for_sale(uuid, text) TO authenticated;
