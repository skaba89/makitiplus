# Enterprise qualification gates — V05

Status: proposed; no production qualification claimed.

| Gate | Required evidence | Blocking failure |
|---|---|---|
| Tenant security | Native authenticated two-organization CRUD and RPC negative tests | Unauthorized read or write |
| Financial integrity | PostgreSQL receipt, cost history, refund, cash and credit concurrency tests | Incorrect money or inventory |
| Offline | E2E disconnect/reconnect, duplicate replay and conflict resolution | Lost or duplicated sale |
| Recovery | Authorized isolated staging restore, measured RTO/RPO and reconciled row counts | Missing or inconsistent data |
| Release | Commit SHA, migration state, CI and smoke test evidence | Version mismatch or failing check |
| UX | Keyboard, reduced motion, FR/EN, small phone and tablet visual review | Critical inaccessible workflow |
| Devices | Actual barcode scanner, thermal printer, Android/iOS device tests | Unsupported critical device |
| Commercial | Isolated demo, onboarding, subscription/quotas and pilot acceptance | Unresolved billing or onboarding defect |

Record each gate with date, environment, commit SHA, command or workflow URL, result, reviewer and limitations. Unknown is not PASS. Do not execute destructive drills on production. Proposed targets require owner review; no SLA or 99/100 score is implied by this document.
