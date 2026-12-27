"""Regression tests for MKP-007 SQL tenant guard lint."""
import importlib.util
from pathlib import Path
import unittest

SPEC = importlib.util.spec_from_file_location(
    "tenant_guard", Path(__file__).with_name("check_tenant_rpc_guard.py")
)
guard = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(guard)

def sql(body, delim="$$"):
    return f"""CREATE OR REPLACE FUNCTION public.change_credit(
p_organization_id UUID, p_amount NUMERIC)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS {delim} BEGIN {body} RETURN gen_random_uuid(); END; {delim};"""

def sql_no_org_param(body, delim="$$"):
    return f"""CREATE OR REPLACE FUNCTION public.rebuild_store_stats(
p_store_id UUID)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS {delim} BEGIN {body} RETURN; END; {delim};"""

class TenantGuardTests(unittest.TestCase):
    # Functions without p_organization_id: writing without any server-side
    # identity guard is now captured too (previously escaped the audit).
    def test_rejects_write_without_param_or_guard(self):
        body = ("UPDATE public.products SET stock_quantity = stock_quantity + 1 "
                "WHERE store_id = p_store_id;")
        self.assertEqual(len(guard.audit_change("", sql_no_org_param(body))), 1)

    def test_rejects_delete_without_param_or_guard(self):
        body = "DELETE FROM public.products WHERE store_id = p_store_id;"
        self.assertEqual(len(guard.audit_change("", sql_no_org_param(body))), 1)

    def test_accepts_write_without_param_with_server_guard(self):
        body = ("""v_org := public.get_user_organization_id();
UPDATE public.products SET stock_quantity = 0
WHERE store_id = p_store_id AND organization_id = v_org;""")
        self.assertEqual(guard.audit_change("", sql_no_org_param(body)), [])

    def test_accepts_readonly_without_param(self):
        self.assertEqual(guard.audit_change("", sql_no_org_param("PERFORM 1;")), [])

    def test_write_without_param_and_no_definer_ignored(self):
        body = "UPDATE public.products SET stock_quantity = 0 WHERE store_id = p_store_id;"
        self.assertEqual(guard.audit_change("", sql_no_org_param(body).replace(
            "SECURITY DEFINER", "SECURITY INVOKER")), [])

    # H3: the scope equality must protect the write itself, not only a read
    # or a check elsewhere in the body.
    def test_rejects_write_not_scoped_by_equality(self):
        body = ("IF p_organization_id = public.get_user_organization_id() THEN "
                "UPDATE public.products SET stock_quantity = 0 "
                "WHERE store_id = p_store_id; END IF;")
        self.assertEqual(len(guard.audit_change("", sql(body))), 1)

    def test_accepts_write_scoped_by_equality(self):
        body = ("""v_org := public.get_user_organization_id();
UPDATE public.products SET stock_quantity = 0
WHERE organization_id = p_organization_id AND store_id = p_store_id;""")
        self.assertEqual(guard.audit_change("", sql(body)), [])

    def test_accepts_readonly_with_equality(self):
        body = "PERFORM 1 WHERE p_organization_id = public.get_user_organization_id();"
        self.assertEqual(guard.audit_change("", sql(body)), [])

    def test_rejects_missing_guard(self):
        self.assertEqual(len(guard.audit_change("", sql("PERFORM 1;"))), 1)

    def test_accepts_explicit_membership(self):
        body = """IF NOT public.is_member_of_organization(p_organization_id)
THEN RAISE EXCEPTION 'denied' USING ERRCODE='42501'; END IF;"""
        self.assertEqual(guard.audit_change("", sql(body)), [])

    def test_rejects_super_admin_only(self):
        self.assertEqual(len(guard.audit_change("", sql("PERFORM public.is_super_admin();"))), 1)

    def test_rejects_comments_containing_fake_guard(self):
        self.assertEqual(len(guard.audit_change("", sql(
            "-- public.is_member_of_organization(p_organization_id)\n PERFORM 1;"))), 1)

    def test_rejects_plain_auth_uid(self):
        self.assertEqual(len(guard.audit_change("", sql("PERFORM auth.uid();"))), 1)

    def test_unchanged_historical_function_not_reported(self):
        definition = sql("PERFORM 1;")
        self.assertEqual(guard.audit_change(definition, definition), [])

    def test_modified_historical_function_is_checked(self):
        self.assertEqual(len(guard.audit_change(sql("PERFORM 2;"), sql("PERFORM 1;"))), 1)

    def test_dollar_tag_delimiter(self):
        self.assertEqual(len(guard.audit_change("", sql("PERFORM 1;", "$fn$"))), 1)

    def test_not_definer_is_ignored(self):
        self.assertEqual(guard.audit_change("", sql("PERFORM 1;").replace(
            "SECURITY DEFINER", "SECURITY INVOKER")), [])

GATE = "IF NOT public.is_super_admin() THEN RAISE EXCEPTION 'denied'; END IF;"
WRITE = "UPDATE public.organizations SET name = 'x' WHERE id = p_organization_id;"

def admin_sql(body, name="admin_update_organization_subscription", declare=""):
    return (sql(body).replace("change_credit", name)
            .replace("$$ BEGIN", f"$$ {declare} BEGIN", 1))

class SuperAdminExemptionTests(unittest.TestCase):
    """The exemption is one exact name AND a super_admin gate placed first."""
    def findings(self, *args, **kwargs):
        return len(guard.audit_change("", admin_sql(*args, **kwargs)))

    def test_accepts_listed_rpc_with_gate_first(self):
        self.assertEqual(self.findings(GATE + WRITE), 0)
        self.assertEqual(self.findings(GATE + WRITE, declare="DECLARE v_old TEXT;"), 0)

    def test_rejects_same_gate_on_any_other_function(self):
        self.assertEqual(self.findings(GATE + WRITE, name="change_credit"), 1)
        self.assertEqual(self.findings(
            GATE + WRITE, name="admin_update_organization_subscription_v2"), 1)

    def test_rejects_listed_rpc_without_gate(self):
        self.assertEqual(self.findings(WRITE), 1)
        self.assertEqual(self.findings("PERFORM public.is_super_admin();" + WRITE), 1)

    def test_rejects_gate_after_a_write(self):
        self.assertEqual(self.findings(WRITE + GATE), 1)
        self.assertEqual(self.findings(GATE, declare="DECLARE v INT := public.f();"), 1)

    def test_rejects_weakened_gate(self):
        self.assertEqual(self.findings(GATE.replace("()", "() AND FALSE") + WRITE), 1)
        self.assertEqual(self.findings(GATE.replace("EXCEPTION", "NOTICE") + WRITE), 1)
        self.assertEqual(self.findings("-- " + GATE + "\n" + WRITE), 1)

if __name__ == "__main__":
    unittest.main()
