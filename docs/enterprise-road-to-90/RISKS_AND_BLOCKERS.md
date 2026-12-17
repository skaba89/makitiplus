# Risques et blocages

| # | Risque ou blocage | Impact | Responsable | Levée |
|---|---|---|---|---|
| B1 | Schéma servi en production non comparé au dépôt (MKP-006) | toute migration peut diverger | propriétaire + accès Supabase | lire `supabase_migrations.schema_migrations` en lecture seule |
| B2 | Migration de sécurité #404 non appliquée | les failles critiques restent ouvertes en production | propriétaire | fusion puis application selon la procédure |
| B3 | Fusion sur `main` = déploiement automatique Render | les boutiques pilotes reçoivent chaque fusion | propriétaire | branche d'intégration ou `autoDeploy: false` |
| B4 | Aucun accès aux opérateurs Mobile Money | R90-07 bloqué | commercial | contrat et sandbox |
| B5 | Pas d'appareils | R90-22 non qualifié | terrain | prêt d'appareils |
| B6 | Grille de prix EUR / USD / GNF incohérente | R90-24 bloqué | propriétaire | décision sur une grille en GNF |
| B7 | Modèle des paiements fractionnés non validé | R90-06 bloqué | métier | atelier de validation |
| B8 | DSIG AI Gateway : aucun contrat d'API | R90-15 limité | DSIG | spécification de l'API |
| B9 | `crypt()` sans préfixe dans G15 (pgcrypto dans `extensions` sur Supabase) | définition du PIN peut-être en échec en production | technique | test sur la base hébergée |
| R1 | Test Vitest intermittent (1 sur 5) | CI instable | technique | identification (R90-01) |
| R2 | Node 22 sur Render (#403) | changement de l'environnement de build | technique | CI #403 verte avant fusion |
