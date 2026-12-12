# Intégrité financière · 12 décembre 2026

À 713882e, PurchaseOrders.tsx insère encore séparément l’en-tête et les lignes. #361 porte la création atomique. Condition de sortie obligatoire pour G05, prouver qu’un rejeu concurrent produit une seule commande et qu’une ligne invalide laisse zéro écriture.

La [checklist MKP-008](../production/WEIGHTED_COST_CUTOVER_CHECKLIST.md) reste bloquante. Vérifier en staging le coût historique après réception partielle et vente simultanée. Aucun candidat de bascule activé.

#365 sépare le résultat opérationnel du bénéfice net. Le chiffre d’affaires diminué du coût des marchandises vendues donne la marge brute. Après dépenses opérationnelles, on obtient le résultat opérationnel. Les encaissements, décaissements et créances ont des dates et des effets différents. Contrôler les retours #363 et crédits #364 sur une même vente, par devise, sans réécrire les échéances historiques.

Les versions proposées pour G05 et G14 se chevauchaient. #359 déplace la migration G14 de 20261211230000 à 20261211230100, sans changer le SQL. G05 garde 20261211230000. Vérifier l’absence de l’ancienne G14 dans l’historique de toute cible avant promotion. Si elle y figure, bloquer la bascule et réconcilier l’historique.
