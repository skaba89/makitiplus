# MKP-006 — Preuve d'alignement production ↔ main

**Statut** : dispositif prêt, preuve à collecter par le propriétaire (aucun accès production depuis l'audit).
**Date** : 2026-11-29 — associé au rapport de diagnostic Phase 0 (P0-1) et à la PR `pr-c/mkp006-deploy-alignment`.

## 1. Problème

Depuis le 22 août 2026, aucune preuve directe ne relie le code de `main` à ce qui tourne réellement sur Render et Supabase. Plus de quarante PR ont été fusionnées depuis, dont des correctifs de périmètre de ventes et d'isolation tenant. Tant que l'alignement n'est pas prouvé, « la production exécute le code de main » reste une hypothèse.

## 2. Dispositif de preuve (cette PR)

Chaque build de production est désormais estampillé :

- le plugin vite `inject-deployment-sha` ajoute `<meta name="x-app-commit" content="<SHA>">` dans `dist/index.html` ;
- le SHA résolu suit la priorité `RENDER_GIT_COMMIT` (injecté automatiquement par Render) > `GITHUB_SHA` (GitHub Actions) > `git rev-parse HEAD` (build local) ;
- la CI bloque (`scripts/check-build-sha.mjs`) tout build sans SHA traçable ou incohérent.

## 3. Procédure de preuve (lecture seule, ~5 minutes)

### 3.1 Alignement Render

```bash
# 1. SHA attendu (à exécuter sur une copie locale à jour de main)
git fetch origin && git rev-parse origin/main

# 2. SHA réellement servi en production (aucune authentification requise)
curl -s https://<URL-RENDER-DU-PILOTE>/ | grep -o '<meta name="x-app-commit" content="[^"]*"'

# 3. Comparer : les deux SHA doivent être IDENTIQUES.
```

> Vérifier une fois dans le tableau de bord Render que la variable d'environnement `RENDER_GIT_COMMIT` est bien injectée au build (Render la fournit par défaut sur les déploiements Git). Si le site est servi derrière un cache CDN, forcer `Cache-Control: no-cache` sur la requête.

### 3.2 Alignement Supabase (schéma)

```sql
-- Lecture seule, sur le projet de production (exxntkuursgwhxvehekr)
SELECT version, name, applied_at
FROM supabase_migrations.schema_migrations
ORDER BY applied_at DESC
LIMIT 10;
```

Comparer les versions retournées aux noms de fichiers de `supabase/migrations/` du commit SHA prouvé en 3.1. Toute migration présente dans le dépôt mais absente en production (ou l'inverse) est une dérive à documenter avant tout déploiement correctif.

### 3.3 Présence des RPC critiques (P0-2)

```sql
-- Lecture seule : le frontend dépend de ces deux RPC pour chaque vente
SELECT proname FROM pg_proc
WHERE proname IN ('create_sale_with_limit', 'create_credit_sale_atomic');
```

### 3.4 Comptes de test historiques (P0-2)

```sql
-- Lecture seule : comptes à mots de passe publics neutralisés dans le dépôt par la PR #114
SELECT email, created_at FROM auth.users
WHERE email LIKE '%test%' OR email LIKE '%demo%' OR email LIKE '%admin@%';
```

## 4. Matrice d'interprétation

| Constat | Interprétation | Action |
|---|---|---|
| SHA meta = HEAD de main | Aligné | Consigner la preuve (date + URL + SHA) dans ce document |
| SHA meta ≠ HEAD de main | Dérive de déploiement | Déclencher un déploiement Render, re-vérifier |
| Pas de balise `x-app-commit` | Version déployée antérieure à cette PR | Déploiement requis avant toute preuve |
| Migration absente en production | Dérive de schéma | Ne pas déployer de code sans remettre le schéma au niveau (migration additive uniquement) |
| RPC `create_credit_sale_atomic` absente | Ventes à crédit cassées en production | Correctif P0 immédiat avant toute nouvelle vente crédit |

## 5. Journal des preuves

| Date | SHA Render | SHA main | Schéma Supabase aligné | Vérifié par |
|---|---|---|---|---|
| 【date】 | 【SHA】 | 【SHA】 | 【oui/non】 | 【nom】 |

> Règle de gouvernance : aucune décision GO pilote/commercial ne peut s'appuyer sur ce document tant que la première ligne du journal n'est pas remplie par le propriétaire.
