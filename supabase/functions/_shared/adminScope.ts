// Pure role → scope decision for admin edge functions. No imports, so it runs
// unchanged under Deno (edge functions) and Vitest (src/test/adminScope.test.ts).

export type AdminScope =
  | { kind: 'platform' }                      // super_admin: every organization
  | { kind: 'organization' }                  // admin: their profile's organization
  | { kind: 'owned_organization'; organizationId: string } // owner without admin row
  | { kind: 'forbidden' };

/**
 * @param roles        every user_roles.role of the caller (any order, duplicates ok)
 * @param ownedOrgId   organizations.id the caller owns, or null
 *
 * Only an explicit 'super_admin' row grants platform scope. Owning an
 * organization never does: an owner without an admin row administers that one
 * organization, exactly like an admin.
 */
export function resolveAdminScope(roles: readonly string[], ownedOrgId: string | null): AdminScope {
  if (roles.includes('super_admin')) return { kind: 'platform' };
  if (roles.includes('admin')) return { kind: 'organization' };
  if (ownedOrgId) return { kind: 'owned_organization', organizationId: ownedOrgId };
  return { kind: 'forbidden' };
}
