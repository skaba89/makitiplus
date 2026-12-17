# Architecture des données (R90-13) — constat et cible

## Constat
- Source opérationnelle unique : PostgreSQL (Supabase), multi-tenant par `organization_id` puis `store_id`, avec RLS.
- Pas de vue matérialisée ni de couche analytique. Une seule vue : `offline_queue_supervision`.
- Les indicateurs sont calculés par RPC : `get_dashboard_stats`, `get_enhanced_dashboard_stats`, `get_reports_stats`, `get_*_kpis*`, `get_dashboard_operating_inputs`, `get_cash_closing_summary`.
- Le tableau de bord combine une RPC et une requête directe sur `sales` (`Dashboard.tsx:102, 247`). Les rapports utilisent une autre RPC, et la caisse et la clôture d'autres encore. **Il n'existe pas de couche métier unique.**

## Cible proposée, sans infrastructure supplémentaire
1. **Couche certifiée en SQL** : un schéma `analytics` de vues sécurisées (`security_invoker`), avec une vue par fait (ventes, lignes, règlements, mouvements de stock, achats, dépenses, créances). Chaque KPI est défini une seule fois.
2. **Contrats de données** : un fichier YAML par vue (grain, clés, colonnes, règles de qualité), vérifié en CI sur la base rejouée.
3. **Contrôles de qualité** exécutés par le harnais PostgreSQL existant : unicité, intégrité référentielle, complétude (coûts NULL), cohérence financière (somme des lignes = total de la vente) et isolation tenant.
4. **Performance** : aucune requête analytique sur les tables chaudes de caisse pendant les heures d'ouverture. Vues matérialisées seulement après mesure (R90-20).

Pas d'entrepôt externe tant que le volume ne le justifie pas.
