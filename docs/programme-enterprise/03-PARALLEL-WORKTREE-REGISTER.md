# Registre des worktrees et du travail actif

Relevé après `git fetch origin`, 11 décembre 2026 (Europe/Paris). `origin/main` = `2abeb319050fd9a8ee3be5ac539526ccfe9019c0`.

## Branche de cet audit

| Branche | Base | Réservation | Périmètre |
|---|---|---|---|
| `feature/enterprise-g0-baseline` | `main` | `docs/programme-enterprise/**` uniquement | documentation G0, aucune modification produit |

`AGENTS.md` est absent. Le backlog demande `type/mkp-xxx-description`. Le nom `feature/enterprise-g0-baseline` est celui demandé pour cette baseline ; le dépôt a déjà 18 têtes `feature/`.

## Pull requests ouvertes

Premier relevé (`state=open`) : #347 et #349 seulement. À 22:53 Europe/Paris, #349 est fusionnée et #347 est la seule PR produit encore ouverte, avec un HEAD nouveau.

| PR | Branche | HEAD | Base | État fusion | CI |
|---|---|---|---|---|---|
| [#347](https://github.com/skaba89/makitiplus/pull/347) | `feature/mkp-ux42-stock-filter` | `a4f327d2be8f55893db5d982d8418948cd8e16b5` (précédent `b293afbd`) | `248995d4` | ouverte, `mergeable: true`, `mergeable_state: blocked`, 14 commits, +356/−55, 7 fichiers | ancien HEAD : `pilot-e2e` failure (apt 403). Nouveau HEAD : `build-and-test` et `native-snapshot` in_progress à 22:53 |
| [#349](https://github.com/skaba89/makitiplus/pull/349) | `feature/mkp-ux45-offline-supervision` | `b4635b0ed38a610e476362c60e5eade2139e3395` | était `2abeb319` | **fusionnée** 22:51, commit `248995d4`, par `skaba89` | 13/13 verts avant fusion |

Détail et reste à faire : `11-PR-TRACKER.md`. Ne pas pousser sur ces branches.

## Branches distantes

251 têtes distantes hors `HEAD` symbolique. Ce n'est pas du travail actif : ce sont des historiques. Préfixes dominants observés : `test/` (72), `feat/` (52), `fix/` (51), `feature/` (18), `docs/` (7), `audit/` (4), plus des familles `pr-*` et `ci/`.

Zones déjà occupées par ces historiques, à ne pas réécrire en parallèle :

- coût et réception : `feature/mkp-008-*`, `test/mkp-008-*`, `test/po-receipt-*`, `feature/po-receipt-*`, `audit/p0-purchase-order-receipts`
- offline : `fix/offline-sale-zero-loss`, `feat/mkp-004-local-offline-queue`, `pr-t/offline-queue-supervision`, `pr-v/offline-supervision-ui`
- tenant et replay : `fix/mkp-007-*`, `test/mkp-native-*`, `ci/mkp-postgres-replay`
- UX produits / supervision : les deux branches des PR #347 et #349

## Travail actif retenu

Travail actif à 22:53 Europe/Paris : #347 (ouverte, CI en cours sur `a4f327d2`) et cette baseline. #349 est fusionnée. Les autres têtes distantes ne réservent pas de fichier tant qu'aucune PR n'est ouverte, mais leurs sujets (réception, coût, replay) restent des zones de collision si quelqu'un les réveille.
