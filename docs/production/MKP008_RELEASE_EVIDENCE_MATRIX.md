# MKP-008 — Release gate et matrice de preuves (NO-GO)

> Référence de revue exclusivement. **Aucun GO n'est accordé par la fusion des PR de tests.**
> Le journal, la fonction interne et le wrapper UUID sont encore des `.sql.example`.

## Priorités bloquantes P0

| Porte | Preuve attendue | État |
| --- | --- | --- |
| G1 — SQL métier | Migration versionnée et revue en tenant compte de l'historique existant ; fonction UUID + coût + stock + journal dans **une seule transaction** | NON |
| G2 — ACL/RLS | Aucun ancien chemin de réception client ne contourne UUID ; `anon/authenticated` ne lisent ni n'écrivent directement le journal ; tenant/role/store vérifiés | NON |
| G3 — Concurrence métier | Deux **sessions PostgreSQL** exécutent la **vraie RPC** en simultané (même UUID, UUID différents, reliquat épuisé, commandes différentes même produit). Aucun double stock ni double journal | NON |
| G4 — Calcul monétaire | Choix explicite de l'unité GNF, arrondi, précision du type `products.cost_price`, devise, coût nul, taxes et frais ; test d'arrondi réel sur la RPC | NON |
| G5 — Historique/marge | Les coûts historiques des ventes restent inchangés et l'audit des ventes existantes est sans anomalie financière critique | NON |
| G6 — Rollback | Sauvegarde reproductible, restauration isolée testée, préflight de données historiques et procédure de retour arrière approuvée | NON |
| G7 — Clients PWA | Tous les clients utilisent la réception UUID ; clients obsolètes échouent sans modifier le stock et sans réessai dangereux | NON |
| G8 — Autorisation | Validation humaine explicite des preuves, migration et bascule avant toute action de production | NON |

## Ce qui est déjà exploré — pas équivalent à un GO

- Scénarios jetables sur le schéma reconstitué : calcul pondéré, rejouement UUID, permissions, journal, quantités et annulation multiligne.
- Détection d'anomalies du journal par requête `audit_mkp008_cost_history_consistency.sql.example` (candidate, **lecture seule**, encore non exécutée sur le journal de production).
- Verrous PostgreSQL à deux connexions **synthétiques**, à distinguer des appels concurrents à `receive_purchase_order_once`.
- Tests NUMERIC : caractérisation des frontières PostgreSQL, **sans** décision de politique monétaire.

## Séquence de validation et de bascule envisagée

1. CI complète (unitaires, TypeScript, lint, native snapshot) sur la SHA exacte de chaque PR, puis sur le merge de recette.
2. Revue des DDL, fonctions et droits ; preuves de l'absence de chemins RPC historiques encore accessibles.
3. Jeu de données synthétiques multi-tenant, multi-magasin, quantités nulles/positives, retours, plusieurs lignes.
4. Concurrence PostgreSQL réelle à deux connexions sur la RPC avec vérification stock/PO/journal/UUID après chaque interleaving.
5. Audit des données existantes en lecture seule, sauvegarde préalable et restauration dans un environnement isolé.
6. Déploiement en recette sur un clone sécurisé puis contrôles PWA ; répétition du rollback.
7. Validation humaine et GO formel. En l'absence de tous les éléments, **NO-GO**.

## Politique multi-PR sans régression

- Une PR = un sujet ; branches issues du dernier `main`, sans migrations ni modifications de production.
- Conserver les tests existants lors des synchronisations ; pas de `git reset --hard` de `main`.
- Ne pas fusionner automatiquement les PR, ne pas déployer ni exécuter les `.sql.example` sur une base distante.
- Recontrôler les trois workflows sur la SHA de HEAD **après** chaque synchronisation et avant toute fusion.
