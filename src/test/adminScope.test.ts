import { describe, expect, it } from "vitest";
import { resolveAdminScope } from "../../supabase/functions/_shared/adminScope";

// R90-18: owning an organization must never grant platform (super_admin) scope
// in the admin edge functions (list/export/create/manage users).
describe("resolveAdminScope", () => {
  const org = "20000000-0000-4000-8000-000000000001";

  it("grants platform scope only to an explicit super_admin row", () => {
    expect(resolveAdminScope(["super_admin"], null)).toEqual({ kind: "platform" });
  });

  it("keeps platform scope when the user holds both admin and super_admin (was a maybeSingle() fall-through)", () => {
    expect(resolveAdminScope(["admin", "super_admin"], null)).toEqual({ kind: "platform" });
    expect(resolveAdminScope(["super_admin", "admin", "admin"], org)).toEqual({ kind: "platform" });
  });

  it("scopes an admin to their own organization, owner or not", () => {
    expect(resolveAdminScope(["admin"], null)).toEqual({ kind: "organization" });
    expect(resolveAdminScope(["admin"], org)).toEqual({ kind: "organization" });
  });

  it("pins an owner without any admin row to the organization they own — never platform", () => {
    const scope = resolveAdminScope([], org);
    expect(scope).toEqual({ kind: "owned_organization", organizationId: org });
    expect(scope.kind).not.toBe("platform");
  });

  it("forbids everyone else", () => {
    expect(resolveAdminScope([], null)).toEqual({ kind: "forbidden" });
    expect(resolveAdminScope(["manager", "vendeur"], null)).toEqual({ kind: "forbidden" });
  });
});
