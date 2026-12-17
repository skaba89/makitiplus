// Shared helper to enforce strict admin + organization scope on edge functions.
// Returns context with adminClient + actorProfile (incl. organization_id).

import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.93.3';
import { resolveAdminScope } from './adminScope.ts';

export interface AdminCtxOk {
  ok: true;
  user: { id: string; email?: string | null };
  adminClient: SupabaseClient;
  actorProfile: {
    owner_name: string | null;
    business_name: string | null;
    organization_id: string | null;
  };
  isSuperAdmin: boolean;
  ipAddress: string | null;
}

export interface AdminCtxErr {
  ok: false;
  error: string;
  status: number;
}

/**
 * Best-effort client IP extraction from common proxy headers.
 * Returns null when nothing usable is found.
 */
export function extractClientIp(req: Request): string | null {
  const candidates = [
    req.headers.get('cf-connecting-ip'),
    req.headers.get('x-real-ip'),
    req.headers.get('x-forwarded-for'),
    req.headers.get('forwarded'),
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    // x-forwarded-for can be a comma list — first entry is the originating client
    const first = raw.split(',')[0]?.trim();
    if (first && first.length <= 64) return first;
  }
  return null;
}

export async function requireAdminContext(req: Request): Promise<AdminCtxOk | AdminCtxErr> {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return { ok: false, error: 'Missing authorization', status: 401 };

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const anonKey = Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? Deno.env.get('SUPABASE_ANON_KEY')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });

  const { data: { user }, error: userError } = await userClient.auth.getUser();
  if (userError || !user) return { ok: false, error: 'Invalid session', status: 401 };

  const adminClient = createClient(supabaseUrl, serviceKey);

  // Read every admin-level row: maybeSingle() errors (and yields null) when a
  // user holds both 'admin' and 'super_admin', which used to fall through to
  // the owner branch below.
  const { data: roleRows, error: roleError } = await adminClient
    .from('user_roles').select('role')
    .eq('user_id', user.id).in('role', ['admin', 'super_admin']);
  if (roleError) return { ok: false, error: 'Rôle introuvable', status: 500 };

  const roles = (roleRows ?? []).map((r: { role: string }) => r.role);
  let ownedOrgId: string | null = null;
  if (roles.length === 0) {
    const { data: ownedOrg } = await adminClient
      .from('organizations')
      .select('id')
      .eq('owner_user_id', user.id)
      .limit(1)
      .maybeSingle();
    ownedOrgId = ownedOrg?.id ?? null;
  }

  // super_admin = platform operator (sees every organization). Only an explicit
  // user_roles row grants it — never organization ownership (see adminScope.ts).
  const scope = resolveAdminScope(roles, ownedOrgId);
  if (scope.kind === 'forbidden') {
    return { ok: false, error: 'Forbidden: admin or super_admin only', status: 403 };
  }
  const isSuperAdmin = scope.kind === 'platform';
  if (scope.kind === 'owned_organization') ownedOrgId = scope.organizationId;
  else ownedOrgId = null;

  const { data: actorProfile } = await adminClient
    .from('profiles')
    .select('owner_name, business_name, organization_id, is_active')
    .eq('user_id', user.id).maybeSingle();

  if (!actorProfile) {
    return { ok: false, error: 'Profil admin introuvable', status: 403 };
  }
  if (actorProfile.is_active === false) {
    return { ok: false, error: 'Compte admin désactivé', status: 403 };
  }
  if (ownedOrgId && actorProfile.organization_id !== ownedOrgId) {
    return { ok: false, error: 'Profil hors de votre organisation', status: 403 };
  }
  if (!actorProfile.organization_id && !isSuperAdmin) {
    return { ok: false, error: 'Admin sans boutique associée', status: 403 };
  }

  return {
    ok: true,
    user: { id: user.id, email: user.email },
    adminClient,
    actorProfile: {
      owner_name: actorProfile.owner_name ?? null,
      business_name: actorProfile.business_name ?? null,
      organization_id: actorProfile.organization_id,
    },
    isSuperAdmin,
    ipAddress: extractClientIp(req),
  };
}

export async function loadTargetInSameOrg(
  adminClient: SupabaseClient,
  targetUserId: string,
  actorOrgId: string,
) {
  const { data: targetProfile } = await adminClient
    .from('profiles')
    .select('user_id, owner_name, phone, organization_id, is_active')
    .eq('user_id', targetUserId)
    .maybeSingle();

  if (!targetProfile) return { ok: false as const, error: 'Utilisateur introuvable', status: 404 };
  if (targetProfile.organization_id !== actorOrgId) {
    return { ok: false as const, error: 'Utilisateur hors de votre boutique', status: 403 };
  }
  return { ok: true as const, targetProfile };
}
