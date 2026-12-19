import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const sql = fs.readFileSync(
  path.join(process.cwd(), "supabase/migrations/20261221100000_r90_store_delete_or_archive.sql"),
  "utf8",
);
const page = fs.readFileSync(path.join(process.cwd(), "src/pages/Stores.tsx"), "utf8");

describe("store removal contract (delete if empty, archive otherwise)", () => {
  it("never deletes business history", () => {
    expect(sql).not.toMatch(/DELETE\s+FROM\s+public\.(sales|sale_items|stock_movements|products|customer_credits|cash_register_sessions)\b/i);
    expect(sql).toContain("IF public.store_has_activity(p_store_id) THEN");
    expect(sql).toContain("UPDATE public.stores SET is_active = false");
  });

  it("detects activity from the catalog, so future tables count too", () => {
    expect(sql).toContain("c.confrelid = 'public.stores'::regclass");
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.store_has_activity(uuid) FROM PUBLIC, anon, authenticated;");
    // Config cleanup reads the real FK column: store_settings has no store_id.
    expect(sql).toContain("EXECUTE format('DELETE FROM %s WHERE %I = $1', v_ref.tbl, v_ref.col) USING p_store_id;");
    expect(sql).not.toMatch(/DELETE FROM public\.store_settings WHERE store_id/);
  });

  it("is reserved to an organization admin or the super admin and keeps one active store", () => {
    expect(sql).toContain("public.has_role(auth.uid(), 'admin'::public.app_role)");
    expect(sql).toContain("v_store.organization_id = public.get_user_organization_id()");
    expect(sql).toContain("Impossible de retirer le dernier magasin actif");
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.delete_store(uuid) FROM PUBLIC, anon;");
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.reactivate_store(uuid) FROM PUBLIC, anon;");
  });

  it("tells the admin whether the store was deleted or archived, and offers reactivation", () => {
    expect(page).toContain('action === "archived"');
    expect(page).toContain('supabase.rpc("reactivate_store"');
    expect(page).toContain("Archivé");
  });
});
