# Feuille de route — vers 80, 85 puis 90/100

Baseline : 56/100, barème historique sur dix axes, inchangé (voir `MATURITY_SCORE.md`). Les paliers ne se franchissent **qu'avec des preuves** : un développement fusionné mais non qualifié ne compte pas.

## Vague A — Fondations (en cours)
| Chantier | Livré pendant cette session | Reste |
|---|---|---|
| R90-01 Baseline | #403 : tests verts sous Windows, Node 22 LTS (CI, Render, `.nvmrc`) | identifier le test Vitest intermittent ; CI au vert sur la baseline cumulée |
| R90-18 Sécurité | #404 : 6 failles corrigées, sonde PostgreSQL réelle | FORCE RLS sur 10 tables, droits par défaut, PIN par boutique, `crypt()` à vérifier sur la base hébergée |
| R90-19 Sauvegarde | — | exercice de restauration sur un projet isolé (accès Supabase requis) |
| R90-13 Données (audit) | constats dans `DATA_ARCHITECTURE.md` | contrat de données, tests de rapprochement |

## Vague B — Fiabilité métier
| Chantier | Livré | Prochaine étape |
|---|---|---|
| R90-11 Transferts | #407 : écran complet et e2e | qualification sur la base de recette |
| R90-04 Inventaires | — | migration `inventory_sessions` / `inventory_counts` et RPC transactionnelles (ouvrir, compter, valider, annuler), avec sonde réelle de concurrence vente/inventaire |
| R90-08 Retours | sonde PostgreSQL réelle ; correctif : les retours de ventes à crédit étaient refusés | appliquer la migration `20261220100000` ; règle de remboursement des ventes fractionnées (R3) |
| R90-09 Crédit | sonde réelle (plafond, échéances, imputation, concurrence) ; correctif : un retour à crédit ne soldait pas l'échéance | appliquer la migration `20261220110000` ; qualification sur la base de recette |
| R90-10 Achats | — | factures et avoirs fournisseur (modèle à valider) |
| R90-12 Offline | — | e2e d'une vente hors ligne rejouée avec le service worker actif ; garde de changement de boutique dans la file |
| R90-02 Coût moyen | — | décision du propriétaire sur la bascule MKP-008 (`MKP008_RELEASE_EVIDENCE_MATRIX.md`) |

## Vague C — Extensions
R90-05 grossiste, R90-06 paiements fractionnés, R90-07 Mobile Money, R90-14 data marts, R90-15 IA (#406 livré : socle de résilience), R90-17 CRM, R90-21 Sahel Pro (#401, #402), R90-22 mobile (#405), R90-24 commercialisation.

**Décisions du propriétaire requises avant développement :** grille de prix en GNF, contrats avec les opérateurs Mobile Money, contrat d'API de la DSIG AI Gateway, règles SYSCOHADA.

## Vague D — Consolidation
R90-03 après R90-02 ; R90-16 après les données qualifiées ; R90-20 sur une baseline intégrée et une cible autorisée ; R90-23 après validation comptable ; R90-25 en dernier.

## Conditions de franchissement
- **80/100** : P0 levés (sécurité #404 fusionnée et appliquée en production, restauration exercée, schéma servi comparé au dépôt), CI verte sur la baseline cumulée, transferts / retours / crédit qualifiés sur la base de recette.
- **85/100** : inventaires et coût moyen qualifiés, e2e offline réel, campagne de performance mesurée, 2 appareils qualifiés.
- **90/100** : Mobile Money en sandbox opérateur, grille commerciale unique publiée, SYSCOHADA validé, exploitation (alertes, RPO/RTO) démontrée.

Modèle des paiements fractionnés décidé le 17/12/2026 (« standard caisse », sans crédit) : R90-06 livré, voir `PAYMENT_QUALIFICATION.md`.
