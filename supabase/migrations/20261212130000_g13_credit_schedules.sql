-- G13 credit schedules.
--
-- Adds an optional integer ceiling and an optional term (days) on the
-- customer, a due date and an open amount on each credit line, and server
-- checks for a new credit and for a partial payment.
--
-- Existing customer_credits rows are not rewritten. A historical credit
-- whose due_date is null stays null. credit_term_days is applied only when
-- a new credit row is inserted and the caller did not supply a due date.
-- A later call to set_credit_due_date writes only the date that call passes.
-- No BEGIN/COMMIT wrapper: the native snapshot runs this file inside its
-- own transaction and rejects an explicit COMMIT.

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS credit_ceiling integer,
  ADD COLUMN IF NOT EXISTS credit_term_days integer;

ALTER TABLE public.customers
  DROP CONSTRAINT IF EXISTS customers_credit_ceiling_check;
ALTER TABLE public.customers
  ADD CONSTRAINT customers_credit_ceiling_check
  CHECK (credit_ceiling IS NULL OR credit_ceiling >= 0);

ALTER TABLE public.customers
  DROP CONSTRAINT IF EXISTS customers_credit_term_days_check;
ALTER TABLE public.customers
  ADD CONSTRAINT customers_credit_term_days_check
  CHECK (credit_term_days IS NULL OR (credit_term_days >= 0 AND credit_term_days <= 3650));

ALTER TABLE public.customer_credits
  ADD COLUMN IF NOT EXISTS due_date date,
  ADD COLUMN IF NOT EXISTS open_amount integer;

ALTER TABLE public.customer_credits
  DROP CONSTRAINT IF EXISTS customer_credits_open_amount_check;
ALTER TABLE public.customer_credits
  ADD CONSTRAINT customer_credits_open_amount_check
  CHECK (open_amount IS NULL OR open_amount >= 0);

CREATE INDEX IF NOT EXISTS customer_credits_open_schedule_idx
  ON public.customer_credits (organization_id, customer_id)
  WHERE type = 'credit' AND open_amount IS NOT NULL AND open_amount > 0;

-- Blocks a balance increase that is not a positive integer, or that would
-- pass the customer's ceiling. A null ceiling means there is no ceiling.
-- A decrease (a payment) is left to process_credit_payment.
CREATE OR REPLACE FUNCTION public.enforce_customer_credit_ceiling()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $g13$
DECLARE
  v_delta numeric;
BEGIN
  IF NEW.total_credit IS NOT DISTINCT FROM OLD.total_credit
     AND NEW.total_credit IS DISTINCT FROM 'NaN'::numeric THEN
    RETURN NEW;
  END IF;

  IF NEW.total_credit = 'NaN'::numeric OR OLD.total_credit = 'NaN'::numeric THEN
    RAISE EXCEPTION 'Le montant du crédit doit être un entier positif';
  END IF;

  IF NEW.total_credit > OLD.total_credit THEN
    IF auth.uid() IS NULL THEN
      RAISE EXCEPTION 'Non authentifié';
    END IF;
    IF OLD.organization_id IS DISTINCT FROM public.get_user_organization_id()
       AND NOT public.is_super_admin() THEN
      RAISE EXCEPTION 'Accès refusé à cette organisation' USING ERRCODE = '42501';
    END IF;

    v_delta := NEW.total_credit - OLD.total_credit;
    IF v_delta <> trunc(v_delta) OR v_delta <= 0 OR v_delta > 2147483647 THEN
      RAISE EXCEPTION 'Le montant du crédit doit être un entier positif';
    END IF;
    IF NEW.credit_ceiling IS NOT NULL AND NEW.total_credit > NEW.credit_ceiling THEN
      RAISE EXCEPTION 'Plafond de crédit dépassé' USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$g13$;

DROP TRIGGER IF EXISTS enforce_customer_credit_ceiling ON public.customers;
CREATE TRIGGER enforce_customer_credit_ceiling
  BEFORE UPDATE OF total_credit, credit_ceiling ON public.customers
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_customer_credit_ceiling();

-- New credit lines record an integer open amount. A due date is copied from
-- the caller or, when the caller omits it and the customer has a term, from
-- the sale date plus that term. A null due_date stays null when there is no term.
CREATE OR REPLACE FUNCTION public.prepare_credit_schedule_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $g13$
DECLARE
  v_org uuid;
  v_term integer;
  v_anchor date;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Non authentifié';
  END IF;
  v_org := public.get_user_organization_id();
  IF NEW.organization_id IS NULL THEN
    RAISE EXCEPTION 'Organisation introuvable';
  END IF;
  IF NEW.organization_id IS DISTINCT FROM v_org AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Accès refusé à cette organisation' USING ERRCODE = '42501';
  END IF;

  IF NEW.type = 'credit' THEN
    IF NEW.amount IS NULL OR NEW.amount = 'NaN'::numeric OR NEW.amount <= 0
       OR NEW.amount <> trunc(NEW.amount) OR NEW.amount > 2147483647 THEN
      RAISE EXCEPTION 'Le montant du crédit doit être un entier positif';
    END IF;
    NEW.open_amount := NEW.amount::integer;
    IF NEW.due_date IS NULL THEN
      SELECT c.credit_term_days, (s.created_at AT TIME ZONE 'UTC')::date
        INTO v_term, v_anchor
      FROM public.customers c
      LEFT JOIN public.sales s
        ON s.id = NEW.sale_id
       AND s.organization_id = NEW.organization_id
      WHERE c.id = NEW.customer_id
        AND c.organization_id = NEW.organization_id
      FOR UPDATE OF c;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Client introuvable';
      END IF;
      IF v_term IS NOT NULL THEN
        NEW.due_date := COALESCE(v_anchor, CURRENT_DATE) + v_term;
      END IF;
    END IF;
  ELSIF NEW.type = 'payment' THEN
    IF NEW.amount IS NULL OR NEW.amount = 'NaN'::numeric OR NEW.amount <= 0
       OR NEW.amount <> trunc(NEW.amount) OR NEW.amount > 2147483647 THEN
      RAISE EXCEPTION 'Le montant du paiement doit être un entier positif';
    END IF;
  END IF;

  RETURN NEW;
END;
$g13$;

DROP TRIGGER IF EXISTS prepare_credit_schedule_insert ON public.customer_credits;
CREATE TRIGGER prepare_credit_schedule_insert
  BEFORE INSERT ON public.customer_credits
  FOR EACH ROW
  EXECUTE FUNCTION public.prepare_credit_schedule_insert();

-- A payment reduces open_amount on scheduled lines, earliest due date first.
-- Lines with no due date are last. The statement does not write due_date.
-- Any amount beyond those lines stays on the customer balance, which
-- process_credit_payment has already reduced in the same transaction.
CREATE OR REPLACE FUNCTION public.allocate_credit_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $g13$
DECLARE
  v_org uuid;
  v_remaining integer;
  v_line record;
  v_take integer;
BEGIN
  IF NEW.type IS DISTINCT FROM 'payment' THEN
    RETURN NULL;
  END IF;
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Non authentifié';
  END IF;
  v_org := public.get_user_organization_id();
  IF NEW.organization_id IS NULL
     OR (NEW.organization_id IS DISTINCT FROM v_org AND NOT public.is_super_admin()) THEN
    RAISE EXCEPTION 'Accès refusé à cette organisation' USING ERRCODE = '42501';
  END IF;

  v_remaining := NEW.amount::integer;
  FOR v_line IN
    SELECT id, open_amount
    FROM public.customer_credits
    WHERE customer_id = NEW.customer_id
      AND organization_id = NEW.organization_id
      AND type = 'credit'
      AND open_amount IS NOT NULL
      AND open_amount > 0
    ORDER BY due_date NULLS LAST, created_at, id
    FOR UPDATE
  LOOP
    EXIT WHEN v_remaining = 0;
    v_take := LEAST(v_line.open_amount, v_remaining);
    UPDATE public.customer_credits
    SET open_amount = open_amount - v_take
    WHERE id = v_line.id
      AND organization_id = NEW.organization_id;
    v_remaining := v_remaining - v_take;
  END LOOP;

  RETURN NULL;
END;
$g13$;

DROP TRIGGER IF EXISTS allocate_credit_payment ON public.customer_credits;
CREATE TRIGGER allocate_credit_payment
  AFTER INSERT ON public.customer_credits
  FOR EACH ROW
  EXECUTE FUNCTION public.allocate_credit_payment();

-- Writes the due date the caller sends, including NULL to clear one line.
-- It does not choose a date of its own.
CREATE OR REPLACE FUNCTION public.set_credit_due_date(
  p_credit_id uuid,
  p_due_date date
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $g13$
DECLARE
  v_org uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Non authentifié';
  END IF;
  v_org := public.get_user_organization_id();
  IF v_org IS NULL AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Organisation introuvable';
  END IF;
  IF NOT (
    public.is_super_admin()
    OR public.has_role(auth.uid(), 'admin')
    OR public.has_role(auth.uid(), 'manager')
  ) THEN
    RAISE EXCEPTION 'Accès refusé à cette organisation' USING ERRCODE = '42501';
  END IF;

  UPDATE public.customer_credits
  SET due_date = p_due_date
  WHERE id = p_credit_id
    AND organization_id = v_org
    AND type = 'credit';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Crédit introuvable';
  END IF;
END;
$g13$;

REVOKE ALL ON FUNCTION public.enforce_customer_credit_ceiling() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.prepare_credit_schedule_insert() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.allocate_credit_payment() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_credit_due_date(uuid, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.enforce_customer_credit_ceiling() TO authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_credit_schedule_insert() TO authenticated;
GRANT EXECUTE ON FUNCTION public.allocate_credit_payment() TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_credit_due_date(uuid, date) TO authenticated;
