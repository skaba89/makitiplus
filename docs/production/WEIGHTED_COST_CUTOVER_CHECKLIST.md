# MKP-008 — Weighted cost cutover checklist

Baseline: 792f3fcbebb320f8083e996e759408b3fcabac05.

## Existing evidence
- scripts/test-supabase-native-snapshot.mjs exercises sequential weighted receipts, zero opening stock, receipt replay, invalid costs and transactional rollback.
- scripts/admin/receive_purchase_order_atomic_cutover.sql.example is review-only; it is not a production migration.
- supabase/migrations/20260719140000_update_create_full_sale_cost_price.sql introduces a historical sale cost snapshot; verify the effective function bodies and every overload before claiming current coverage.

## Mandatory gates
1. Inspect effective receipt and sale RPC definitions, grants and organization/store restrictions in isolated staging.
2. Confirm all browser/PWA clients use the stable receipt UUID contract before retiring legacy RPCs.
3. Reconcile historical order quantities, negative costs, missing cost snapshots and duplicate order lines without rewriting history automatically.
4. Verify simultaneous receipts and sales of the same product, exact cost snapshots, rollback, replay, and cross-tenant refusal.
5. Restore an isolated backup and record SHA, migration state, test results, RTO/RPO and operator approval.
6. Only after explicit owner approval, prepare a reviewed numbered migration and rollback procedure. No production execution from this checklist.

Status: candidate evidence exists; production rollout and current sale snapshot coverage are unverified.
