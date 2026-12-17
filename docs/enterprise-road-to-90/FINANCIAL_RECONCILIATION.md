# Rapprochement financier

## Constat
Le POS, le tableau de bord, les rapports et la clôture de caisse lisent la même table `sales`, mais par des RPC différentes. Aucun test ne vérifie que leurs totaux concordent pour une même période et une même boutique.

## Plan (R90-03, après R90-02)
1. Sonde PostgreSQL réelle : jeu de ventes déterministe (espèces, Mobile Money, crédit, remise, retour partiel), puis comparaison des totaux de `get_reports_stats`, `get_dashboard_stats` et `get_cash_closing_summary` au centime près.
2. Les écarts attendus (périmètre, fuseau horaire, retours) sont documentés plutôt que masqués.
3. Une donnée de coût absente reste « non disponible » et n'est jamais affichée comme 0 (déjà le cas avec `DataErrorNotice` et le comptage des coûts NULL).

Statut : **non commencé**.
