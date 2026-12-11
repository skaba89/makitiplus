# Suivi des pull requests

Relevé API le 11 décembre 2026 au soir (Europe/Paris). Base commune : `main` @ `2abeb319050fd9a8ee3be5ac539526ccfe9019c0`.

## #347 — filtre de disponibilité

- URL : https://github.com/skaba89/makitiplus/pull/347
- Titre : `feat(products): server-side stock availability filter and reset`
- État : ouverte, pas brouillon, pas fusionnée. `mergeable: true`, `mergeable_state: unstable`.
- Branche : `feature/mkp-ux42-stock-filter`
- HEAD : `b293afbd5b743f11f7d544eb34cad1a24bbf6f01`
- Créée : 11 déc. 2026, 11:48 UTC (12:48 Europe/Paris). Mise à jour : 22:22 Europe/Paris.
- Volume : 12 commits, 3 fichiers, +29/−1.
- Fichiers : `src/pages/Products.tsx`, `src/i18n/locales/fr/products.json`, `src/i18n/locales/en/products.json`.
- Contenu du diff : état `stockFilter`, filtres PostgREST `stock_quantity` `gt 0` / `lte 0`, bouton reset, `aria-pressed` sur les catégories, libellés fr/en.
- Corps : qualification et revue navigateur requises, pas de déploiement production.
- Revue : 0 commentaire, 0 reviewer demandé.
- CI (13 checks, filtre latest) : 12 `success`. **`pilot-e2e` failure.**
- Cause lue dans le journal du job `150316006793` (run `48878575838`), fin 22:28 Europe/Paris : `sudo apt-get update` quitte 100 parce que `https://packages.microsoft.com/ubuntu/24.04/prod noble InRelease` répond 403. Playwright n'est pas installé. Les tests pilotes ne démarrent pas. Le message suivant « Pilot critical E2E tests completed » est l'étape `if: always()` et ne signifie pas que les tests ont passé.
- Reste : relancer `pilot-e2e` (échec d'infra, pas un échec d'assertion lu), revue navigateur annoncée par l'auteur, accord du propriétaire. Ne pas pousser sur cette branche.

## #349 — supervision offline

- URL : https://github.com/skaba89/makitiplus/pull/349
- Titre : `fix(offline): distinguish unavailable supervision from empty queue`
- État : ouverte, pas brouillon, pas fusionnée. `mergeable: true`, `mergeable_state: clean`.
- Branche : `feature/mkp-ux45-offline-supervision`
- HEAD : `b4635b0ed38a610e476362c60e5eade2139e3395`
- Créée : 11 déc. 2026, 11:49 UTC (12:49 Europe/Paris). Mise à jour : 22:22 Europe/Paris.
- Volume : 7 commits, 1 fichier, +6/−6.
- Fichier : `src/pages/OfflineQueueSupervision.tsx`.
- Contenu du diff : `min-w-0`, titre responsive, alerte encadrée, noms de magasin qui peuvent casser, nombres tabulaires, message « aucun appareil » masqué quand `error` est vrai.
- Corps : QA navigateur requise.
- Revue : 0 commentaire, 0 reviewer demandé.
- CI : 13/13 `success`, y compris `pilot-e2e`, `e2e`, `build-and-test`, `native-snapshot`, et les jobs Release Readiness (`Lint + Typecheck + Build + Unit tests`, `npm audit + secret scan`, `SQL migrations + undefined functions`, `Release Readiness Summary`, E2E pilot / seller / staging / sales store scope / cash closing).
- Reste : la QA navigateur demandée dans le corps n'est pas jointe. Aucun reviewer. Le backlog interdit la fusion sans accord explicite du propriétaire. `mergeable_state: clean` ne vaut pas cet accord. Ne pas pousser sur cette branche.

## Autres PR

Aucune autre PR ouverte au relevé. Les PR #350, #348, #353, #346, #345 apparaissent dans `git log` de `main` comme déjà fusionnées ; elles ne sont pas re-qualifiées ici.
