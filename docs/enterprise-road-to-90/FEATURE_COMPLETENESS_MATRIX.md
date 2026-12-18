# Matrice de complétude fonctionnelle — 17/12/2026

Statuts : COMPLETE_VERIFIED, IMPLEMENTED_NOT_VERIFIED, PARTIAL, MISSING, BLOCKED_EXTERNAL_DEPENDENCY.

COMPLETE_VERIFIED exige que les trois conditions soient réunies :
- le code est présent de bout en bout ;
- un test **exécute** le comportement (et non une expression régulière sur le source) ;
- le parcours a été qualifié sur un environnement réel.

Aucune ligne n'atteint ce niveau aujourd'hui, faute de base de recette hébergée et d'appareils.

| # | Chantier | Statut au 17/12 | Preuves | Manque | PR Phase 8 |
|---|---|---|---|---|---|
| R90-02 | Coût moyen pondéré (MKP-008) | PARTIAL, bascule NO-GO | `receive_purchase_order` en production sans formule ; candidat `scripts/admin/*.sql.example` ; `weightedAverageCost.ts` jamais importé | migration écrivant le coût et l'historique, preuve de concurrence, décision du propriétaire | — |
| R90-03 | Marges, coût des ventes, valorisation | IMPLEMENTED_NOT_VERIFIED | instantané `sale_items.cost_price`, `get_dashboard_operating_inputs` (comptage des coûts NULL) | coûts non pondérés, aucun test SQL exécuté, rapprochement dashboard / rapports | — |
| R90-04 | Inventaires physiques | IMPLEMENTED_NOT_VERIFIED (production) | #409 : `inventory_counts`, RPC de comptage par écart (ventes pendant le comptage préservées), écran `/dashboard/inventory-counts`, sonde PostgreSQL réelle | application de la migration `20261218100000`, essai en boutique pilote | #409 |
| R90-05 | Caisse grossiste | PARTIAL (estimation) | `wholesaleBreakdown.ts`, `WholesaleEstimateDialog` | unités, paliers de prix, minimums, devis | — |
| R90-06 | Paiements fractionnés | IMPLEMENTED_NOT_VERIFIED (production) | `sale_payments`, `create_sale_with_limit(p_payments)`, onglet « Fractionné » de la caisse, clôture répartie, sonde PostgreSQL réelle | application des migrations `20261219100000` et `20261219100100`, essai en boutique pilote, règle de remboursement (R3) | — |
| R90-07 | Mobile Money réel | BLOCKED_EXTERNAL_DEPENDENCY (référence manuelle présente) | `20260731020000_add_mobile_money_payment_reference.sql` | contrats et accès sandbox des opérateurs | — |
| R90-08 | Retours et remboursements | VERIFIED_LOCALLY | `create_sale_return` (#363), page `/dashboard/returns` ; sonde réelle `test-sale-returns-real.mjs` ; correctif des retours de ventes à crédit (migration `20261220100000`) | qualification sur la base de recette ; règle des ventes fractionnées (R3) | — |
| R90-09 | Crédit et recouvrement | VERIFIED_LOCALLY (échéancier, plafond) ; envoi WhatsApp BLOCKED | `allocate_credit_payment`, plafond (#364), relances (#359), `external_dispatch='disabled'` ; sonde réelle `test-credit-schedules-real.mjs` ; correctif de l'imputation des remboursements (`20261220110000`) | qualification sur la base de recette, fournisseur WhatsApp autorisé | — |
| R90-10 | Achats et fournisseurs | PARTIAL | `create_purchase_order_atomic` (#361), réception partielle | factures et avoirs fournisseur ; réception atomique encore désactivée par défaut | — |
| R90-11 | Transferts multi-boutiques | **IMPLEMENTED_NOT_VERIFIED** (était PARTIAL) | moteur G10 exécuté sur PostgreSQL réel en CI ; **écran livré** | qualification sur une base hébergée | **#407** |
| R90-12 | Offline-first | PARTIAL | file IndexedDB, déduplication serveur `sales_org_sale_number_unique`, tests unitaires fake-indexeddb | e2e vente hors ligne puis rejeu ; garde de changement de boutique ; rejeu concurrent | — |
| R90-13/14 | Données et data marts | PARTIAL | RPC de KPI, pas de couche métier unique | contrats de données, tests de rapprochement | — |
| R90-15 | IA | IMPLEMENTED_NOT_VERIFIED | Groq, JWT utilisateur, plan, limite de débit | **délai max et historique assaini livrés** ; quota par organisation ; contrat DSIG AI Gateway | **#406** |
| R90-16 | Prévisions | MISSING | suggestion de réassort déterministe (#358) | backtesting | — |
| R90-17 | Fidélité et CRM | PARTIAL | gain de points via G14 ; RPC héritées dangereuses | échange de points, segmentation ; **RPC héritées révoquées** | **#404** |
| R90-18 | Sécurité | PARTIAL → renforcé | voir `SECURITY_AUDIT.md` | FORCE RLS et droits par défaut à mesurer | **#404** |
| R90-19 | Sauvegarde et restauration | PARTIAL | restauration synthétique en CI (MKP-005) | exercice réel, RPO et RTO mesurés | — |
| R90-20 | Performance | MISSING (script public seul) | `load_test.py` | campagne authentifiée | — |
| R90-21 | Sahel Pro | IMPLEMENTED_NOT_VERIFIED | phases 1 à 7, #401, #402 | i18n de l'écran transferts ; WCAG 2.2 non démontré | #401, #402 |
| R90-22 | Mobile et équipements | PARTIAL, appareils BLOCKED | Capacitor 8, Android minSdk 24 / targetSdk 36 | **permission caméra livrée** ; imprimante ESC/POS absente ; aucun appareil qualifié | **#405** |
| R90-23 | SYSCOHADA | MISSING | — | règles métier validées par un expert-comptable | — |
| R90-24 | Commercialisation | PARTIAL ; prix BLOCKED | Stripe, cycle de vie de l'abonnement | grille de prix unique en GNF (décision du propriétaire) | — |
| R90-01 | Baseline et industrialisation | **IMPLEMENTED_NOT_VERIFIED** → vert sous Windows | 3796/3796 en local | CI Node 22 sur la PR | **#403** |
