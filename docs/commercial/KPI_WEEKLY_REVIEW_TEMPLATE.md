# Revue hebdomadaire des KPI commerciaux — Modèle

> Ce modèle applique le framework défini dans
> [`COMMERCIAL_KPI_FRAMEWORK.md`](./COMMERCIAL_KPI_FRAMEWORK.md) (fusionné,
> PR #230) : mêmes définitions, mêmes requêtes SQL exactes, même cadence.
> Une revue par semaine, consignée dans le journal du pilote. Ne rien
> inventer : chaque valeur vient de la requête SQL du framework, citée
> sous le tableau.

## En-tête de revue

| Champ | Valeur |
| --- | --- |
| Semaine couverte | 【semaine — ex. « semaine du 23 au 29 novembre 2026 »】 |
| Boutique / organisation | 【nom du magasin pilote】 |
| Participants | 【propriétaire, manager — noms】 |
| Connexion de la semaine (jours offline) | 【nombre de jours avec panne constatée】 |

## 1. KPI consignés du framework

Reprendre les indicateurs du framework, un par ligne. Pour chaque valeur :
la requête SQL exacte du framework est exécutée sur la base, la valeur est
recopiée **sans arrondi ni estimation**, et l'écart avec la semaine
précédente est commenté en une ligne.

| KPI (définition du framework) | Valeur de la semaine | Semaine précédente | Écart / commentaire |
| --- | --- | --- | --- |
| 【KPI 1 — libellé exact du framework】 | 【valeur SQL】 | 【valeur SQL】 | 【une ligne】 |
| 【KPI 2 — libellé exact du framework】 | 【valeur SQL】 | 【valeur SQL】 | 【une ligne】 |
| 【KPI 3 — libellé exact du framework】 | 【valeur SQL】 | 【valeur SQL】 | 【une ligne】 |

> Rappel du framework : tant qu'un indicateur n'est pas instrumenté, sa
> ligne reste vide et marquée « non instrumenté » — jamais estimée.

## 2. Incidents et synchronisation de la semaine

| Jour | Incident (offline, conflit, caisse) | Résolution | Action de suivi |
| --- | --- | --- | --- |
| 【jour】 | 【fait, pas d'interprétation】 | 【ce qui a été fait】 | 【si nécessaire】 |

Les conflits de synchronisation acquittés dans la supervision sont listés
un par un : un conflit appliqué en silence est une régression, pas une
résolution.

## 3. Décisions de la revue

Une décision par ligne, datée, avec responsable. Une revue sans décision
consignée est une revue non tenue.

1. 【décision, responsable, échéance】
2. 【…】

## 4. Points à instrumenter avant la prochaine revue

Renvoi au framework : toute demande de nouvel indicateur passe d'abord par
sa définition et sa requête SQL exactes dans le framework, puis par
l'instrumentation. 【listes à compléter, ou « aucune »】

---

*Modèle livré avec le framework des KPI (PR #230) : il n'ajoute aucune
définition — il organise la collecte hebdomadaire et les décisions. Les
champs 【…】 sont à remplir par le propriétaire à chaque revue ; aucun
chiffre d'exemple n'est fourni pour éviter toute re-copie de valeur
inventée dans le journal du pilote.*
