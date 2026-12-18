-- R90-09 — le remboursement d'une vente à crédit ne soldait pas son échéance.
-- create_sale_return (R90-08) baisse customers.total_credit et écrit une ligne
-- customer_credits de type 'refund', mais allocate_credit_payment n'imputait
-- que les 'payment' : la ligne de crédit de la vente retournée gardait son
-- open_amount. L'écran Clients affichait alors un reste dû (et un retard)
-- supérieur au solde réel. Constaté par scripts/test-credit-schedules-real.mjs.
--
-- Correctif : le même déclencheur impute aussi les 'refund', d'abord sur la
-- ligne de crédit de la vente retournée, puis comme un paiement (échéance la
-- plus proche d'abord, lignes sans échéance en dernier). L'ordre d'imputation
-- des paiements est inchangé. Aucune donnée existante n'est réécrite. Avant
-- 20261220100000, un retour de vente à crédit créée par
-- create_credit_sale_atomic était toujours refusé ; un éventuel 'refund'
-- antérieur n'est pas réimputé (requête de contrôle dans TEST_RESULTS.md).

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
  IF NEW.type IS NULL OR NEW.type NOT IN ('payment', 'refund') THEN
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
    ORDER BY CASE WHEN NEW.type = 'refund' AND sale_id IS NOT DISTINCT FROM NEW.sale_id THEN 0 ELSE 1 END,
      due_date NULLS LAST, created_at, id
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

REVOKE ALL ON FUNCTION public.allocate_credit_payment() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.allocate_credit_payment() TO authenticated;
