# Performance (R90-20)

**Aucune mesure réalisée** : pas de cible de recette autorisée pour une campagne de charge.

## Constat statique
- `scripts/load_test.py` ne cible que les endpoints publics ; aucune RPC de vente ou de rapport n'est testée.
- Index présents : `sales(organization_id, created_at DESC)`, `sales(store_id)`, `sale_items(*)`, `products(organization_id, is_active)`, `products(store_id)`, `products(barcode)`.
- Index manquants probables : `sales(store_id, created_at)` et `products(organization_id, barcode)`. Plusieurs index sont en doublon (`idx_sales_org` / `idx_sales_organization_id`…).
- Caisse : pagination serveur (24/30) ; `Products.tsx` charge en lots complets (`fetchAllRows`).
- Frontend : `charts` et `pdf` ne sont plus préchargés (phase 7).

## Plan
Jeux de 1 000, 10 000 et 100 000 produits générés sur une base jetable ; k6 ou un script Node authentifié ; mesure des p50/p95, du taux d'erreur et de `pg_stat_statements` ; puis ajout des index **après** observation.
