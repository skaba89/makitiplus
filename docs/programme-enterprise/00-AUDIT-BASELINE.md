# Audit de référence · 12 décembre 2026

L’arbre de référence du 11 décembre est conservé ci-dessous. Le 12 décembre 2026, la campagne a vérifié le commit signé `713882e213f89aa43922caa0e8bb78473f5f6ba3` et son arbre `67a9778646e7b3866b345c6a7af39dc628f72eea`. Le sommet suivant `a1099a5a6b32b5b386fea19f4886904982016c8e` ajoute les 15 documents de #355. Le diff entre les deux ne modifie aucun fichier exécutable.

Git direct indisponible par DNS. Reconstruction dans un dépôt isolé à partir de GitHub et de blobs locaux de même empreinte. Les empreintes des arbres et des commits correspondent à GitHub. Historique local partiel. Aucune donnée pilote, migration hébergée ou console de production consultée.

Le premier arbre contient 191 fichiers sous src/test, 23 sous e2e, 70 sous scripts, 20 sous supabase/functions, cinq workflows et 172 migrations SQL numérotées. Aucun AGENTS.md ni règle Cursor dans l’arbre. Les contrôles et limitations figurent dans [les preuves](10-TEST-EVIDENCE.md).

Nouvelle référence après fusion externe de #367, `5b5dcfaa9c6c9668d4b62581208b5fb2190123d2`. Deux fichiers modifiés par rapport à a1099a5. Le nouveau worktree a été vérifié et les 29 tests de supervision ont réussi en 21,15 s. Voir [CI](https://github.com/skaba89/makitiplus/actions/runs/48947888514).

---

## Archive du 11 décembre 2026

Les constats qui suivent décrivent la référence antérieure.

# G0 — Audit de baseline MakitiPlus

Date de référence : 11 décembre 2026 (Europe/Paris). Propriétaire : sekouna KABA, DSIG Consulting. Dépôt : `skaba89/makitiplus`. Branche auditée : `main`.

Cet audit lit l'arbre. Il ne reprend pas comme fait le score provisoire 73/100, ni les compteurs de `docs/ARCHITECTURE.md`.

## 1. Commit inspecté

`git fetch origin` le 11 décembre 2026, puis :

| Réf | SHA | Date (Europe/Paris) | Sujet |
|---|---|---|---|
| `HEAD` et `origin/main` | `2abeb319050fd9a8ee3be5ac539526ccfe9019c0` | 11 déc. 2026, 22:22 | `test(ui): verify landing page viewport containment (#350)` |

Le SHA annoncé comme « dernière baseline auditée » **était** le sommet de `origin/main` au premier fetch. Cette égalité est vérifiée. Elle ne prouve pas qu'un audit antérieur a eu lieu, ni que 73/100 a été calculé.

Pendant la rédaction, `main` a avancé d'un commit : `248995d4c26715c89615ab1226c461701bafea22` (11 déc. 2026, 22:51 Europe/Paris), fusion de la PR #349. Le diff est celui déjà lu sur la PR (6 lignes dans `src/pages/OfflineQueueSupervision.tsx`). L'arbre parcouru ligne à ligne reste `2abeb319`. Le blob `6bff922f` cité pour cet écran est celui d'avant la fusion.

Au même moment, #347 a avancé de `b293afbd` à `a4f327d2` et a ajouté le correctif apt (porte G01) sans le fusionner. Sa nouvelle CI était `in_progress` à 22:53. Ce correctif n'est pas dans l'arbre audité.

Les identifiants G01–G32 de ce dossier sont ceux de la mission (voir `01-MASTER-ROADMAP.md`). Une rédaction antérieure leur avait donné d'autres intitulés ; ces intitulés sont retirés. Le score 56/100 et les preuves ci-dessous ne changent pas.

Auteur du commit : `SK_DATA_ENGINEER` (`64856267+skaba89@users.noreply.github.com`).

Checks GitHub Actions sur ce SHA (filtre `latest`, 4 runs, tous `success`) :

- `build-and-test` — run `48878540957`, job `150313629411`, 22:22–22:25
- `pilot-e2e` — même run, job `150315527170`, 22:25–22:28
- `e2e` — même run, job `150315527218`, 22:25–22:30
- `native-snapshot` — run `48878541286`, job `150313629353`, 22:22–22:25

Le journal Vitest n'a pas été extrait. « Success » du job n'est pas un nombre de tests.

## 2. Ce qui a été lu

Aucun `AGENTS.md`, aucun `.cursorrules`, aucun fichier `.cursor/**/*.mdc`. La convention de branche du backlog (`docs/strategy/PRIORITIZED_BACKLOG.md`, blob `ae44e76d`) est `type/mkp-xxx-description`. Le dépôt utilise déjà le préfixe `feature/` (18 branches distantes). Cette baseline suit le nom demandé : `feature/enterprise-g0-baseline`.

Documents lus en entier ou sur les sections citées :

| Chemin | Blob |
|---|---|
| `docs/ARCHITECTURE.md` | `d3ec336c375011a7171fa54671853b3ca3bb18b1` |
| `docs/strategy/PRIORITIZED_BACKLOG.md` | `ae44e76d5bc59b7faf12a41890b0b38353fe3d80` |
| `docs/production/WEIGHTED_COST_CUTOVER_CHECKLIST.md` | `209df9a6df76e990ab174e2dddc07163e7988899` |
| `docs/production/ENTERPRISE_QUALIFICATION_GATES.md` | `35ea29e2d83eeb2badbd390fe596d64eeaf2d088` |
| `docs/production/MKP006_DEPLOYMENT_ALIGNMENT.md` | `7f66aefa23f14bb0b3d87529801f2400c27bb805` |
| `docs/production/RESTORE_DRILL_MKP005.md` | `a09ce2d18269ac17c9af0fde68263e5eab29f456` |
| `docs/production/BACKUP_RESTORE_PROCEDURE.md` | procédure tableau de bord, pas une preuve d'exercice |
| `docs/commercial/GO_NO_GO.md` | `a72a17a650569d7e2a02d25cdaefd96edcd40e41` |
| `package.json` | `dfd8ae0f83af5da336df6b3e5552ec994e73859d` |
| `package-lock.json` | `c48d11d8da4be40931a56c95562a61e04cba432f` |
| `.github/workflows/ci.yml` | `c987663abb6a2aeb7adab3c1a346dca6a79e1abc` |
| `.github/workflows/release-readiness.yml` | `c1da515fb4cf78fb532d47a1685867c80abdb8b2` |
| `.github/workflows/supabase-native.yml` | `5ffc1e54c4312a3efd68df9be74e70a4395d56a2` |
| `scripts/check_tenant_rpc_guard.py` | `42310832eae64b7ff3fa50a7b3380df7911eef91` |
| `scripts/check_npm_audit.py` | `5f1639c9897aeaba36f5d502861fb21ddf5a940b` |
| `scripts/check-build-sha.mjs` | `379d55be9f688632ea32c9ac282350982b9561b0` |

Code et schéma parcourus par recherche ciblée : `src/pages/` (31 fichiers `.tsx`), `src/test/`, `e2e/`, `supabase/migrations/`, `supabase/functions/`, `scripts/`, hooks offline et invalidation React Query. Aucun test n'a été relancé sur cette machine. Aucun appel production, aucun secret, aucune donnée pilote.

## 3. Écart entre l'architecture écrite et l'arbre

`docs/ARCHITECTURE.md` décrit encore 88 migrations, 68 fichiers de test, 780 tests, 10 scénarios e2e, 12 Edge Functions, PostgreSQL 15, et des prix 39,90 € / 99,90 €. L'arbre au SHA ci-dessus :

| Fait mesuré | Valeur | Méthode |
|---|---|---|
| Fichiers SQL dans `supabase/migrations/` | 173 | `*.sql` |
| Migrations numérotées | 171 | hors `_combined_remaining_migrations.sql` et `_deploy_combined.sql` |
| Edge Functions | 13 + `_shared` | répertoires sous `supabase/functions/` |
| Pages | 31 | `src/pages/**/*.tsx` |
| Fichiers `src/test` | 186 | `.ts`/`.tsx` |
| Fichiers avec au moins un `it`/`test` | 185 | expressions en début de ligne, y compris `.each`/`.skip` |
| Appels `it`/`test` déclarés | 1433 | un `it.each` compte pour 1, pas pour les cas déroulés |
| Specs Playwright | 22 | `e2e/*.spec.ts` |
| Scripts | 68 fichiers, dont 39 `.py`/`.mjs`/`.sh` | `scripts/` |
| Postgres du job CI | image `postgres:16` | `.github/workflows/ci.yml` |

Versions alignées avec `package.json` : React `^18.3.1`, Vite `^6.4.3`, `@supabase/supabase-js` `^2.93.3`, Vitest `^3.2.4`, Playwright `^1.61.1`, Capacitor `^8.6.0`. Le commentaire de migration `20260705010000_update_pricing_and_starter_trial.sql` (blob `58abbddd`) écrit 39,90 € et 99,90 €. La colonne `plans.currency` est créée avec défaut `USD` (`20260702110000_saas_foundation_plans_subscriptions.sql`). L'affichage visiteur convertit vers GNF par défaut (`src/pages/Pricing.tsx`, `src/utils/currencies.ts`, test `DEFAULT_CURRENCY.code === "GNF"`).

Les 1433 appels ne sont pas un résultat d'exécution. Le job `build-and-test` vert lance `npx vitest run` ; le total du rapporteur n'a pas été relu.

## 4. Périmètres inspectés

Frontend : caisse, produits, commandes, rapports, clients, dépenses, fournisseurs, magasins, utilisateurs, clôture, file offline, supervision, conflits, facturation, assistant, diagnostic. Backend : RPC de vente (`create_full_sale` durci par `20261121201546`, `20261122220633`, `20261122231130`), crédit atomique (`20261103160000`, blob `8d67b825`), crédit téléphone idempotent (`20261102100000`, blob `d7a555e2`). Multi-tenant : RLS décrite dans l'architecture ; garde CI `scripts/check_tenant_rpc_guard.py` sur le **diff** des fonctions `SECURITY DEFINER`, pas sur le corpus entier déjà en place. Auth : rôles `super_admin`, `admin`, `manager`, `vendeur`, `comptable` utilisés dans les pages. Stock et coût : réceptions historiques, snapshot de `cost_price` à la vente, **pas** de formule de coût moyen pondéré dans les migrations numérotées. Offline : `src/lib/offlineQueue.ts` (blob `749d81b0`), écrans de file et de supervision. Cache : `invalidateQueries` dans `StoreContext`, `useOfflineSale`, `useOfflineMutation`. Rapports : `src/pages/Reports.tsx`. CI : trois workflows cités plus `generate-cash-replay-candidate.yml` et `prepare-dependency-security-patch.yml`. Dépendances : voir §6. Accessibilité : `eslint-plugin-jsx-a11y` en `warn` (`src/test/a11yLintHardening.test.ts`). Sauvegarde : script de comparaison et replay synthétique en CI ; journal RTO/RPO réel vide. Déploiement : `render.yaml` présent ; journal SHA production de MKP-006 vide.

## 5. MKP-001 à MKP-024

Légende : **intégré** = le code d'acceptation principal est sur `main`. **partiel** = une brique existe, le critère du backlog n'est pas tenu. **absent** = pas de réalisation trouvée. **prod** = déploiement et vérification production. « Terminé » dans le backlog exige fusion **et** déploiement **et** vérification. Aucun item n'atteint ce dernier mot : le journal MKP-006 est vide.

| ID | État code sur `main` | Preuve lue | Manque |
|---|---|---|---|
| MKP-001 | intégré, prod non prouvée | migration `20261102100000` ; `src/test/offlineSaleZeroLoss.test.ts` ; file dans `src/lib/offlineQueue.ts` | preuve que la migration est appliquée en production |
| MKP-002 | partiel | `docs/production/OFFLINE_STOCK_RECONCILIATION_MKP002.md` ; quarantaine locale dans `src/pages/OfflineSalesQueue.tsx` (blob `1a16cf7e`) | décision (a) stock négatif ou (b) arbitrage ; pas de mouvement `stock_movements` automatique ; alerte locale |
| MKP-003 | intégré, prod non prouvée | `20261103160000_atomic_credit_sale.sql` ; `src/hooks/useOfflineSale.ts` appelle `create_credit_sale_atomic` | absence de la RPC en production non contrôlée |
| MKP-004 | intégré côté code, prod non prouvée | liste, CSV, relance, rôle `MANAGEMENT_ROLES`, alerte 24 h dans `OfflineSalesQueue.tsx` ; vue serveur lecture seule lue au blob `6bff922f`. Le polish #349 est entré sur `main` à `248995d4` (22:51), après cette lecture | la relance reste sur l'appareil |
| MKP-005 | partiel | `scripts/test-postgres-restore.sh` dans `ci.yml` ; `scripts/verify_staging_restore.py` ; `RESTORE_DRILL_MKP005.md` dit qu'aucun exercice réel n'a été fait dans cette PR | RTO/RPO datés, projet staging isolé, approbation |
| MKP-006 | partiel | `scripts/check-build-sha.mjs` dans `ci.yml` ; méta `x-app-commit` décrite dans `MKP006_DEPLOYMENT_ALIGNMENT.md` | journal de preuve (table vide, ligne modèle) ; `/diagnostic` vs dernière migration prod non lu |
| MKP-007 | partiel | `scripts/check_tenant_rpc_guard.py` + tests `scripts/test_tenant_rpc_guard.py`, étape CI sur le diff | le script demandé `check_security_definer_tenant_guard.py` n'existe pas ; les fonctions déjà sur `main` ne sont pas rebalayées à chaque PR |
| MKP-008 | partiel (candidat) | checklist blob `209df9a6` : « production rollout and current sale snapshot coverage are unverified » ; `scripts/test-mkp008-native-cost.mjs` sur base locale jetable, SQL `ROLLBACK` | aucune migration numérotée de coût moyen ; pas de cutover |
| MKP-009 | partiel | `src/lib/returnRefundPreview.ts` et son test ; importé seulement par le test | pas de RPC de retour, pas d'écran, pas d'impact caisse |
| MKP-010 | partiel | `src/lib/inventoryVariance.ts` et son test | pas de session de comptage, pas de validation manager, pas de mouvement transactionnel |
| MKP-011 | absent côté caisse | drapeau `has_loyalty_program` sur les plans ; table citée dans un test RLS | pas de gain de points au POS |
| MKP-012 | partiel | tables SQL historiques `stock_transfers` ; types `StockTransferRpcRow` dans `src/types/index.ts` | aucune page `StockTransfer*` sous `src/` |
| MKP-013 | absent | rôles grossiers présents | pas de PIN vendeur ni de plafond de remise trouvé |
| MKP-014 | partiel | `src/lib/creditAging.ts`, `creditDueDate.ts`, `creditAgingSummary.ts` utilisés par leurs tests, pas par une page | pas de plafond serveur, pas de relance WhatsApp, pas d'écran de balance âgée |
| MKP-015 | partiel | `WholesaleEstimateDialog` branché dans `src/components/products/ProductList.tsx` | estimation d'emballage, pas une grille détail/demi-gros/gros appliquée au POS |
| MKP-016 | absent comme connecteur | méthodes `orange_money` / `mtn_money` et référence saisie à la main (`20260731020000`) | pas d'agrégateur, pas de webhook signé |
| MKP-017 | partiel | défaut d'affichage GNF ; prix stockés, commentaire de migration en euros, défaut SQL `USD` | une seule source en GNF non tenue ; paiement d'abonnement mobile money absent |
| MKP-018 | absent | `send-whatsapp` existe | pas de vitrine publique par boutique |
| MKP-019 | absent | exports CSV de file offline et de produits | pas d'archive organisation (ventes, dettes, lignes) |
| MKP-020 | absent | — | pas de journal SYSCOHADA |
| MKP-021 | partiel | `supabase/functions/ai-assistant-chat/index.ts` (blob `b8534f47`) : JWT appelant, `check_feature_access`, rate limit, Groq | pas de preuve de compte payant, ni de coût par requête, ni d'appel réel dans cet audit |
| MKP-022 | absent | devise d'affichage et pays magasin existent | pas de modèle fiscal par organisation |
| MKP-023 | absent | drapeau `has_api_access` | pas de clés, scopes, quotas, webhooks sortants |
| MKP-024 | absent | i18n `fr` et `en` seulement (`src/i18n/config.ts`) | pas de pular, malinké, soussou, ni prototype vocal |

Ne pas recréer : file offline, crédit atomique, supervision, clôture de caisse, réceptions de commande (plusieurs branches distantes déjà), estimation gros, conversion d'affichage, assistant Groq, garde tenant sur diff.

## 6. Dépendances

Sur le runner de la PR #347 (`npm ci`, 11 déc. 2026 22:28 Europe/Paris), npm a affiché **22 vulnérabilités (1 low, 15 moderate, 3 high, 3 critical)**. Ce total inclut les dépendances de développement. Le job s'est arrêté ensuite sur `apt-get`, pas sur l'audit.

Le gate bloquant est `scripts/check_npm_audit.py` : `npm audit --omit=dev`, avec une seule exception documentée, `GHSA-qwww-vcr4-c8h2` (CSRF React Router en mode RSC, jugée hors surface de cette SPA). `build-and-test` est vert sur `main` et sur les têtes #347 et #349, donc ce script n'a pas vu d'autre advisory high/critical de production à ces runs. Cet audit n'a pas relancé `npm audit` et ne publie pas une liste d'advisories inventée.

Avertissement moteur sur le même log : `@capacitor/cli@8.6.0` demande Node `>=22`, la CI installe Node 20.

## 7. Score

73/100 n'est pas retenu. Le calcul de cet audit est **56/100**, somme de dix axes notés sur 10, dans `13-MATURITY-SCORE.md`. Les trois axes à 4 sont l'IA, l'exploitation/continuité et la maturité commerciale.

## 8. Non vérifié

- SHA réellement servi par Render, et lignes de `supabase_migrations.schema_migrations` en production.
- Nombre de tests Vitest passés (seulement la conclusion du job).
- Liste nominative des CVE high/critical de dev.
- Parcours navigateur, lecteur de code-barres, imprimante, Android, iOS.
- Données du pilote Diallo & Frères (volontairement non lues).
- Coût réel Groq et validité de la clé.
- État « applied » des 171 migrations sur le projet hébergé.
