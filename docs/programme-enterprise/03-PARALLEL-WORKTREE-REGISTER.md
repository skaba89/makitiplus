# Registre des worktrees · 12 décembre 2026

Le dépôt de campagne est isolé dans `~/mkp-campaign`. Les fichiers package.json et package-lock.json modifiés dans makitiplus-deps avant la campagne restent intacts. Les worktrees makitiplus et makitiplus-strategy sont restés inchangés. Attribution des modifications à un outil précis inconnue. Les changements distants en cours imposent une nouvelle lecture du SHA avant publication.

| Lot | Branche | Worktree | Réservation |
|---|---|---|---|
| G0 et G04 | feature/mkp-enterprise-evidence | audit | lecture, tests de référence |
| Suivi | feature/mkp-enterprise-g0-update | live | docs/programme-enterprise |
| G02 | feature/mkp-004-supervision-scope | scope | OfflineQueueSupervision.tsx et test des états |
| G10 | feature/mkp-g10-stock-transfers | g10 | ci.yml, rejeu, transferts après restauration |
| G15 | feature/mkp-g15-staff-limits | g15 | staffLimitsServer.test.ts |
| G18 | feature/mkp-g18-brand-scope | brand | ThemeContext, BrandingContext, brandScope.test.tsx |
| G05 | feature/mkp-g05-atomic-purchase-orders | pr361 | registre SQL, tests de commandes |
| G08 | feature/mkp-g08-returns-refunds | pr363 | registre SQL, tests des retours |
| G13 | feature/mkp-g13-credit-schedules | pr364 | registre SQL, tests de crédit |
| G14 | feature/mkp-g14-reminders-loyalty | pr359 | registre, version de migration et test du contrat |
| G03 | feature/mkp-sql-ddl-check | ddl | check_undefined_functions.py et test_migration_safety.py |

Le registre des migrations est traité séquentiellement. Les branches et preuves des autres lots sont détaillées dans [le suivi](11-PR-TRACKER.md).

---

## Archive du 11 décembre 2026

Les constats qui suivent décrivent la référence antérieure.

# Registre des worktrees et du travail actif

Relevé après `git fetch origin`, 11 décembre 2026 (Europe/Paris). `origin/main` = `2abeb319050fd9a8ee3be5ac539526ccfe9019c0`.

## Branche de cet audit

| Branche | Base | Réservation | Périmètre |
|---|---|---|---|
| `feature/enterprise-g0-baseline` | `main` | `docs/programme-enterprise/**` uniquement | documentation G0, aucune modification produit |

`AGENTS.md` est absent. Le backlog demande `type/mkp-xxx-description`. Le nom `feature/enterprise-g0-baseline` est celui demandé pour cette baseline ; le dépôt a déjà 18 têtes `feature/`.

## Pull requests

Premier relevé (`state=open`) : #347 et #349 seulement. À 22:53 Europe/Paris, #349 est fusionnée. Après 23:06, #356, #357 et #358 sont ouvertes en plus de #347. Aucune n'est poussée depuis cette branche.

| PR | Porte | Branche | HEAD | État |
|---|---|---|---|---|
| [#347](https://github.com/skaba89/makitiplus/pull/347) | G01 (workflows G03 et filtre G17 tant que la PR est ouverte) | `feature/mkp-ux42-stock-filter` | `a4f327d2be8f55893db5d982d8418948cd8e16b5` | ouverte, `mergeable: true`, `mergeable_state: blocked`. CI du HEAD encore `in_progress` au relevé de 22:53 |
| [#349](https://github.com/skaba89/makitiplus/pull/349) | G02, partie fusionnée | `feature/mkp-ux45-offline-supervision` | `b4635b0` avant fusion, commit `248995d4` | **fusionnée** 22:51, par `skaba89`. 13/13 verts avant fusion |
| [#356](https://github.com/skaba89/makitiplus/pull/356) | G02, tests | `feature/mkp-offline-supervision-tests` | `6158cade0df98eb7c2621b1b732c7f273acb19de` | ouverte, 1 fichier de test, `mergeable_state: unstable`. Checks non relus |
| [#357](https://github.com/skaba89/makitiplus/pull/357) | G16 affichage. Le contrôle d'accès reste ouvert | `feature/mkp-g16-store-display` | `2df81d4edc1b17ba374f5ef8bf89d3d715d0f2f3` | ouverte, 13 fichiers, `mergeable_state: blocked`. Checks non relus |
| [#358](https://github.com/skaba89/makitiplus/pull/358) | G25, alertes déterministes, pas un export CSV | `feature/mkp-g25-commercial-alerts` | `8385cc7ecda0164d075c77b8b32be7a5560916c4` | ouverte, 13 fichiers, `mergeable_state: blocked`. Checks non relus |

#357 et #358 modifient toutes les deux `src/App.tsx`, `DashboardLayout.tsx` et `MobileBottomNav.tsx`.

Détail : `11-PR-TRACKER.md`. Ne pas pousser sur ces branches.

## Branches distantes

251 têtes distantes hors `HEAD` symbolique. Ce n'est pas du travail actif : ce sont des historiques. Préfixes dominants observés : `test/` (72), `feat/` (52), `fix/` (51), `feature/` (18), `docs/` (7), `audit/` (4), plus des familles `pr-*` et `ci/`.

Zones déjà occupées par ces historiques, à ne pas réécrire en parallèle :

- coût et réception : `feature/mkp-008-*`, `test/mkp-008-*`, `test/po-receipt-*`, `feature/po-receipt-*`, `audit/p0-purchase-order-receipts`
- offline : `fix/offline-sale-zero-loss`, `feat/mkp-004-local-offline-queue`, `pr-t/offline-queue-supervision`, `pr-v/offline-supervision-ui`
- tenant et replay : `fix/mkp-007-*`, `test/mkp-native-*`, `ci/mkp-postgres-replay`
- UX produits / supervision : #347, #349 (fusionnée), #356
- multi-magasins et alertes : #357 et #358

## Travail actif retenu

Travail actif après 23:06 Europe/Paris : #347 (G01), #356 (tests G02), #357 (affichage G16), #358 (G25) et cette baseline. #349 est fusionnée. Les autres têtes distantes ne réservent pas de fichier tant qu'aucune PR n'est ouverte, mais leurs sujets (réception, coût, replay) restent des zones de collision si quelqu'un les réveille.
