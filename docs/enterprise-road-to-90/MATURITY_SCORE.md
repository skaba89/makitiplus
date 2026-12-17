# Score de maturité — 17/12/2026

Barème historique, sur dix axes de 10 points chacun, sans changement de méthode (`docs/programme-enterprise/13-MATURITY-SCORE.md`). Une note ne monte qu'avec une **preuve sur `main`**. Une PR ouverte ne compte pas.

## Score officiel sur `main` @ bf22e0b : **56/100** (inchangé)
Les fusions de décembre (Sahel Pro, logos, Vitest 4) améliorent l'UI, mais elles n'ont pas fait l'objet d'une qualification en magasin. La note UI/UX reste donc à 6.

| Axe | Note sur main | Note si #403–#407 sont fusionnées avec CI verte | Ce qui la justifierait |
|---|---|---|---|
| Architecture | 7 | 7 | — |
| CI/CD | 7 | 8 | tests verts sous Windows et Linux, Node 22 aligné (#403) |
| Tests automatisés | 6 | 6,5 | sonde sécurité réelle, 32 tests transferts et un e2e, mais le test intermittent n'est toujours pas identifié |
| Complétude métier | 6 | 6,5 | transferts utilisables (#407) ; inventaire, paiements fractionnés et coût moyen absents |
| Sécurité | 6 | 7 | 2 failles critiques et 4 moyennes corrigées, prouvées sur PostgreSQL réel (#404), **à condition que la migration soit appliquée en production** |
| UI/UX | 6 | 6 | pas de nouvelle qualification en magasin |
| Mobile/offline | 6 | 6 | permission caméra corrigée (#405) mais aucun appareil qualifié |
| IA | 4 | 4,5 | délai max et historique assaini (#406) ; pas de quota ni de gateway |
| Exploitation | 4 | 4 | restauration jamais exercée |
| Commercial | 4 | 4 | grille de prix non tranchée |
| **Total** | **56** | **≈ 59,5** | |

## Écart vers 80
Il manque environ 20 points. Ils dépendent surtout d'éléments **hors code** :
- accès à la base hébergée (schéma servi, application des migrations, exercice de restauration) ;
- décisions du propriétaire (prix, paiements fractionnés, bascule MKP-008) ;
- appareils ;
- contrats avec les opérateurs.

Aucune note n'est attribuée pour un travail non vérifié.
