-- Traitement quotidien de la facturation : journal des passages et mise en route.
-- Cette migration ne planifie rien. Mise en route, une seule fois, par l'administrateur
-- de la base :  SELECT public.schedule_saas_billing();

CREATE TABLE IF NOT EXISTS public.saas_billing_runs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  day date NOT NULL,
  invoiced integer NOT NULL,
  suspended integer NOT NULL,
  -- [{organization_id, code}] : organisations non traitées ce jour-là, reprises au passage suivant.
  errors jsonb NOT NULL DEFAULT '[]'::jsonb,
  ran_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.saas_billing_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saas_billing_runs FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.saas_billing_runs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.saas_billing_runs TO authenticated;
GRANT SELECT, INSERT ON TABLE public.saas_billing_runs TO service_role;
DROP POLICY IF EXISTS saas_billing_runs_select ON public.saas_billing_runs;
CREATE POLICY saas_billing_runs_select ON public.saas_billing_runs
  FOR SELECT TO authenticated USING (public.is_super_admin());

-- Même traitement qu'avant, avec une trace.
CREATE OR REPLACE FUNCTION public.run_saas_billing()
RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_result jsonb := public.saas_billing_run_at(public.saas_billing_today());
BEGIN
  INSERT INTO public.saas_billing_runs (day, invoiced, suspended, errors)
  VALUES ((v_result ->> 'day')::date, (v_result ->> 'invoiced')::integer, (v_result ->> 'suspended')::integer, v_result -> 'errors');
  RETURN v_result;
END;
$$;

-- Chaque heure, à la minute 20 : un passage manqué est rattrapé dans l'heure, et un second
-- passage le même jour ne change rien. Rappeler la fonction remplace la tâche.
CREATE OR REPLACE FUNCTION public.schedule_saas_billing()
RETURNS bigint LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_job bigint;
BEGIN
  EXECUTE 'SELECT cron.schedule($1, $2, $3)' INTO v_job
    USING 'saas-billing', '20 * * * *', 'SELECT public.run_saas_billing()';
  RETURN v_job;
END;
$$;

REVOKE ALL ON FUNCTION public.run_saas_billing() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_saas_billing() TO service_role;
REVOKE ALL ON FUNCTION public.schedule_saas_billing() FROM PUBLIC, anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';
