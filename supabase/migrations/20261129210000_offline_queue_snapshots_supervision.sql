-- MKP-004: consolidated multi-device offline queue supervision, server side.
-- Today OfflineSalesQueue only shows the queue of the CURRENT device (the
-- pending mutations live in each device's IndexedDB and are invisible to the
-- supervisor). This migration gives devices a place to publish a snapshot of
-- their own queue (pending mutation count + oldest pending mutation) and
-- gives the supervisor a consolidated, tenant-scoped view over all devices
-- of the organization. No definer-rights function is involved: writes go
-- through RLS on the authenticated member's own organization, and the view
-- runs with security_invoker so the table RLS always applies.

CREATE TABLE IF NOT EXISTS public.device_offline_queue_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Filled server-side from the authenticated member's organization, so the
  -- device never chooses (and never forges) its tenant.
  organization_id UUID NOT NULL DEFAULT public.get_user_organization_id()
    REFERENCES public.organizations(id) ON DELETE CASCADE,
  store_id UUID REFERENCES public.stores(id) ON DELETE SET NULL,
  device_id TEXT NOT NULL,
  device_name TEXT,
  pending_mutations_count INT NOT NULL DEFAULT 0 CHECK (pending_mutations_count >= 0),
  oldest_pending_mutation_at TIMESTAMPTZ,
  -- Written by the device on every publish; the snapshot is an upsert, not a
  -- log, so there is exactly one row per device (see the unique index below).
  reported_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One snapshot per device per organization (the device may move between
-- stores; the last reported store wins).
CREATE UNIQUE INDEX IF NOT EXISTS device_offline_queue_snapshots_org_device_uq
  ON public.device_offline_queue_snapshots (organization_id, device_id);

-- ─── RLS: device_offline_queue_snapshots ────────────────────
ALTER TABLE public.device_offline_queue_snapshots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Org members can view device queue snapshots" ON public.device_offline_queue_snapshots;
CREATE POLICY "Org members can view device queue snapshots"
  ON public.device_offline_queue_snapshots FOR SELECT
  USING (organization_id = public.get_user_organization_id());

DROP POLICY IF EXISTS "Org members can publish device queue snapshots" ON public.device_offline_queue_snapshots;
CREATE POLICY "Org members can publish device queue snapshots"
  ON public.device_offline_queue_snapshots FOR INSERT
  WITH CHECK (organization_id = public.get_user_organization_id());

DROP POLICY IF EXISTS "Org members can update device queue snapshots" ON public.device_offline_queue_snapshots;
CREATE POLICY "Org members can update device queue snapshots"
  ON public.device_offline_queue_snapshots FOR UPDATE
  USING (organization_id = public.get_user_organization_id())
  WITH CHECK (organization_id = public.get_user_organization_id());

-- Owners/superuser must not bypass the tenant scoping.
ALTER TABLE public.device_offline_queue_snapshots FORCE ROW LEVEL SECURITY;

-- ─── Consolidated supervision view ──────────────────────────
-- One row per organization/store: devices that reported in the last 24 hours
-- are considered alive; totals and oldest pending age only count alive ones.
-- security_invoker keeps the table RLS in charge for every caller.
CREATE VIEW public.offline_queue_supervision
  WITH (security_invoker = true)
AS
SELECT
  d.organization_id,
  d.store_id,
  (SELECT s.name FROM public.stores s WHERE s.id = d.store_id) AS store_name,
  count(*) FILTER (WHERE d.reported_at > now() - INTERVAL '24 hours') AS devices_reporting_24h,
  count(*) AS devices_known,
  COALESCE(
    sum(d.pending_mutations_count) FILTER (WHERE d.reported_at > now() - INTERVAL '24 hours'),
    0
  ) AS pending_mutations_total,
  min(d.oldest_pending_mutation_at) FILTER (WHERE d.reported_at > now() - INTERVAL '24 hours') AS oldest_pending_mutation_at,
  max(d.reported_at) AS last_report_at
FROM public.device_offline_queue_snapshots d
GROUP BY d.organization_id, d.store_id;

-- ─── ACL ─────────────────────────────────────────────────────
-- Tables created by raw migrations have no default ACL for the Supabase
-- roles: without an explicit grant, authenticated gets "permission denied"
-- even before the RLS is evaluated. The device publishes (upsert) its own
-- snapshot and reads the consolidated view; anonymous gets nothing —
-- publication requires an authenticated session by design. No DELETE grant:
-- the snapshot is an upsert, not a log.
GRANT SELECT, INSERT, UPDATE ON public.device_offline_queue_snapshots TO authenticated;
GRANT SELECT ON public.offline_queue_supervision TO authenticated;
