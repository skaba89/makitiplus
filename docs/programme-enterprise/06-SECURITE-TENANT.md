# 06 — Sécurité et tenant (relevé partiel)

SHA `2abeb319050fd9a8ee3be5ac539526ccfe9019c0`.

Tenu dans l'arbre :

- Garde de diff : `scripts/check_tenant_rpc_guard.py` (blob `42310832`). Une fonction `SECURITY DEFINER` **modifiée** avec `p_organization_id` doit appeler `is_member_of_organization(p_organization_id)` ou combiner `get_user_organization_id()` et une égalité d'organisation. Les écritures sans aucun garde d'identité sont aussi signalées. Les fonctions inchangées ne sont pas revues. Exceptions nommées : `admin_update_organization_subscription` (décision du 27/12/2026, #97) et `admin_saas_billing_action` (à valider avec la PR de facturation), à condition que leur première instruction refuse tout appelant non super_admin.
- Tests du script : `scripts/test_tenant_rpc_guard.py`, lancés par `ci.yml`.
- Durcissements de vente lus par nom : `20261121201546_harden_sale_write_tenant_scope.sql`, `20261122220633_harden_sale_product_store_scope.sql`, `20261122231130_harden_cash_sale_replay.sql`, `20261102100000_credit_by_phone_idempotent.sql`.
- Scan de secrets dans `ci.yml` (motifs `sk_live_`, JWT de service role). Aucun secret n'a été extrait pour cet audit.
- `scripts/check_npm_audit.py` (blob `5f1639c9`) n'autorise que `GHSA-qwww-vcr4-c8h2`.

Non tenu :

- Balayage complet du corpus déjà fusionné (G23).
- Preuve que la production exécute ces définitions (G23 pour le schéma servi, G24 pour la restauration, G32 pour la qualification).
- Liste des CVE hors allowlist : le `npm ci` de #347 a affiché 22 avis en incluant le dev ; le gate prod était vert sur `main`, sans dump JSON relu ici.
- Revue navigateur des parcours d'élévation de rôle.
