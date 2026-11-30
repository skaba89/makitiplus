# Matrice fonctionnelle — 2026-11-30

Base : `CURRENT_STATE.md` §4, mise à jour par l'audit du 2026-11-30. Pas de pourcentage fin : il ne serait adossé à aucune mesure. Repères : COMPLETE = 100, PARTIELLE = entamée, NON IMPLEMENTEE = 0.

| Module | Fonctionnalité | État | Preuve | Reste à faire | Priorité |
|---|---|---|---|---|---|
| POS | Vente comptant atomique, idempotente | COMPLETE | rejeu : courses « Cash race 1-3 » | preuve en production | P0 |
| POS | Vente à crédit atomique | COMPLETE | rejeu : « Race 1-3 » | preuve en production | P0 |
| POS | Retours, avoirs, annulation | NON IMPLEMENTEE | aucun appel RPC | #89 | P0 |
| POS | Paiement mixte | NON IMPLEMENTEE | `payment_method` unique | à spécifier | P1 |
| Offline | File persistante, rejeu | PARTIELLE | tests unitaires et rejeu | appareil réel, coupure brutale | P0 |
| Offline | Arbitrage des conflits de stock | PARTIELLE | écran local | décision métier #82 | P0 |
| Offline | Supervision des appareils | COMPLETE | « Supervision race 1-4 » | — | — |
| Stock | Ajustements et journal | EN REGRESSION | écart 0 reproduit | #261 | P0 |
| Stock | Inventaire physique | PARTIELLE | ajustement unitaire | #90 | P1 |
| Stock | Transferts | PARTIELLE | RPC sans interface | #92 | P1 |
| Stock | Coût moyen pondéré | NON IMPLEMENTEE | candidat non activé | #88 | P0 |
| Stock | Lots, séries, FEFO | NON IMPLEMENTEE | date au niveau produit | à spécifier | P2 |
| Achats | Commandes, réception partielle | PARTIELLE | `ReceiveOrderForm` | bascule atomique documentée | P0 |
| Catalogue | Produits, catégories, import | EN REGRESSION | échecs silencieux | #260 | P0 |
| Catalogue | Variantes, unités, prix de gros | NON IMPLEMENTEE | #95 | #95 | P1 |
| Clients | Fiches, crédit, paiements | EN REGRESSION | échecs silencieux, surpaiement | #260, #261 | P0 |
| Clients | Fidélité | PARTIELLE | RPC sans appel UI | #91 | P1 |
| Clients | Plafond, échéances, balance âgée | NON IMPLEMENTEE | #94 | #94 | P1 |
| Paiements | Mobile Money par API | NON IMPLEMENTEE | référence saisie | #96, contrat | P1 |
| Finance | Clôture de caisse | COMPLETE | tests dédiés et E2E | — | — |
| Finance | Export SYSCOHADA | NON IMPLEMENTEE | #100 | #100 | P1 |
| RH | Rôles | COMPLETE | rejeu « Login roles » | PIN, permissions fines #93 | P1 |
| BI | Tableaux de bord | PARTIELLE | erreurs affichées comme 0 | audit §6 | P1 |
| IA | Assistant | NON TESTEE | jamais validé en réel | #101 | P2 |
| Omnicanal | Catalogue public | NON IMPLEMENTEE | #98 | #98 | P1 |
| Matériel | Imprimantes, lecteurs | NON TESTEE | code seulement | matrice réelle | P1 |
| SaaS | Inscription libre-service | BLOQUEE | déclencheur | audit §4 | P0 |
| SaaS | Abonnements manuels | EN REGRESSION | échec annoncé comme réussi | #260 | P0 |
| Afrique | Multi-pays, Country Packs | NON IMPLEMENTEE | #102 | #102 | P2 |
| Exploitation | Restauration réelle | BLOQUEE | drill synthétique seulement | #85, projet de recette | P0 |
| Site | SEO, vitrine | PARTIELLE | page d'accueil et tarifs | contenus, CMS | P2 |
