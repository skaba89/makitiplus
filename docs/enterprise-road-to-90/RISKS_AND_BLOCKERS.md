# Risques et blocages

| # | Risque ou blocage | Impact | Responsable | Levée |
|---|---|---|---|---|
| B1 | Schéma servi en production non comparé au dépôt (MKP-006) | toute migration peut diverger | propriétaire + accès Supabase | lire `supabase_migrations.schema_migrations` en lecture seule |
| B2 | Migration de sécurité #404 non appliquée | les failles critiques restent ouvertes en production | propriétaire | fusion puis application selon la procédure |
| B3 | Fusion sur `main` = déploiement automatique Render | les boutiques pilotes reçoivent chaque fusion | propriétaire | branche d'intégration ou `autoDeploy: false` |
| B4 | Aucun accès aux opérateurs Mobile Money | R90-07 bloqué | commercial | contrat et sandbox |
| B5 | Pas d'appareils | R90-22 non qualifié | terrain | prêt d'appareils |
| B6 | Grille de prix EUR / USD / GNF incohérente | R90-24 bloqué | propriétaire | décision sur une grille en GNF |
| B7 | ~~Modèle des paiements fractionnés non validé~~ **levé le 17/12/2026** | R90-06 livré | métier | modèle « standard caisse », sans crédit |
| B8 | DSIG AI Gateway : aucun contrat d'API | R90-15 limité | DSIG | spécification de l'API |
| B9 | `crypt()` sans préfixe dans G15 (pgcrypto dans `extensions` sur Supabase) | définition du PIN peut-être en échec en production | technique | test sur la base hébergée |
| R1 | Test Vitest intermittent (1 sur 5) | CI instable | technique | identification (R90-01) |
| R2 | Node 22 sur Render (#403) | changement de l'environnement de build | technique | CI #403 verte avant fusion |
| R3 | Retour d'une vente fractionnée remboursé en espèces | écart de caisse non expliqué | métier | règle de remboursement à décider (moyen par moyen, ou espèces déduites de la caisse). Comportement actuel mesuré : règlement `tender`, non déduit des espèces attendues |
| R5 | 111 fonctions `SECURITY DEFINER` exécutables par `anon` (droits par défaut, mesuré sur le rejeu) | surface d'attaque ; la garde repose sur le corps (« Non authentifié » vérifié sur les RPC crédit) | sécurité | inventaire des fonctions publiques légitimes (vitrine) puis révocation ciblée |
| R6 | Magasin archivé encore compté par la limite de magasins du plan (`check_plan_limit` compte toutes les lignes de `stores`) | un client qui archive un magasin ne peut pas en créer un nouveau sans changer de plan | commercial | décider si les magasins archivés comptent dans la limite |
| R4 | Retour d'une vente à crédit déjà partiellement payée | refus si le remboursement dépasse la dette restante (22023) | métier | règle à décider : rendre la part déjà payée en espèces, ou la garder en avoir |
