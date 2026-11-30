# Score de maturité — 2026-11-30

**Décision : NO-GO** (P0 ouverts). Score partiel : **43 / 85**. La sécurité (15 points) n'est pas notée publiquement. Estimation d'auditeur fondée sur `FEATURE_MATRIX.md`, pas une mesure.

| Axe | Note | Justification |
|---|---|---|
| Fonctionnalités métier | 7/15 | vente, caisse et crédit présents ; retours, CMP, variantes, gros absents |
| Offline | 9/15 | file et rejeu testés ; aucun appareil réel, conflits non tranchés |
| Intégrité financière et stocks | 4/10 | ventes atomiques ; journal, paiements et CMP défaillants ou absents |
| UX et accessibilité | 5/10 | échecs silencieux, zoom bloqué, aucun audit WCAG |
| Tests | 7/10 | 3216 tests, rejeu réel, E2E ; couverture non mesurée, contrats textuels nombreux |
| Exploitation | 4/8 | CI solide ; restauration réelle jamais faite, pas de recette |
| Adaptation africaine | 3/7 | GNF, français, crédit ; pas d'API Mobile Money |
| Commercialisation | 2/5 | guides présents ; inscription bloquée, prix non arrêtés |
| Innovation | 2/5 | assistant non validé, pas d'API publique |

Les points de #260 et #261 ne seront comptés qu'après fusion, déploiement et vérification.
