# Préparation à la production · 12 décembre 2026

Aucune action de production. La réussite de CI ne démontre ni l’alignement du schéma hébergé ni la version réellement servie. Avant toute intervention, rapprocher SHA applicatif, historique des migrations, état du stockage et sauvegarde isolée. Qualifier les mêmes artefacts en staging et obtenir l’autorisation du propriétaire. Ne pas activer les connecteurs payants, la bascule des coûts ou les flux Mobile Money.

**Blocage de bascule SQL.** Les migrations historiques 20260719130000_add_sale_items_cost_price_snapshot.sql et 20260719130000_product_kpis_fix_rownumber.sql partagent une version. Les 178 fichiers de la simulation comportent 177 versions distinctes malgré les contrôles statiques verts. Comparer les deux définitions à l’état effectif et à l’historique de staging. Ne pas renommer une migration historique appliquée.
