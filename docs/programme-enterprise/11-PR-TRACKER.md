# Suivi des pull requests

Deux relevés le 11 décembre 2026 (Europe/Paris).

- Premier fetch : `main` = `2abeb319050fd9a8ee3be5ac539526ccfe9019c0`. #347 et #349 ouvertes.
- 22:51 : #349 fusionnée. `main` = `248995d4c26715c89615ab1226c461701bafea22`. #347 toujours ouverte au second appel API.

## #347 — filtre de disponibilité

- URL : https://github.com/skaba89/makitiplus/pull/347
- Titre : `feat(products): server-side stock availability filter and reset`
- État au 11 déc. 2026, 22:53 Europe/Paris : ouverte, pas brouillon, pas fusionnée. `mergeable: true`, `mergeable_state: blocked`. Base désormais `248995d4` (après #349).
- Branche : `feature/mkp-ux42-stock-filter`
- HEAD précédent (CI lue) : `b293afbd5b743f11f7d544eb34cad1a24bbf6f01` — 12 commits, 3 fichiers, +29/−1.
- HEAD actuel : `a4f327d2be8f55893db5d982d8418948cd8e16b5` — 14 commits, 7 fichiers, +356/−55.
- Créée : 11 déc. 2026, 12:48 Europe/Paris. Mise à jour : 22:53 Europe/Paris.
- Fichiers au HEAD actuel : `src/pages/Products.tsx`, `src/i18n/locales/fr/products.json`, `src/i18n/locales/en/products.json`, `.github/workflows/ci.yml`, `.github/workflows/release-readiness.yml`, `scripts/install_playwright_chromium.py` (ajout), `scripts/test_install_playwright_chromium.py` (ajout).
- Contenu : filtre `stock_quantity` et `aria-pressed` inchangés, plus un installeur Chromium qui retire le dépôt apt `packages.microsoft.com` avant `apt-get update`. C'est le correctif du 403 lu sur l'ancien job. Il n'est pas sur `main`.
- Corps : qualification et revue navigateur requises, pas de déploiement production.
- Revue : 0 commentaire, 0 reviewer demandé.
- CI de l'ancien HEAD `b293afbd` : 12 `success`, **`pilot-e2e` failure**. Journal du job `150316006793` (run `48878575838`), fin 22:28 Europe/Paris : `apt-get update` quitte 100, `packages.microsoft.com` répond 403. Playwright ne s'installe pas. Les tests pilotes ne démarrent pas. La ligne « Pilot critical E2E tests completed » est l'étape `if: always()`.
- CI du HEAD `a4f327d2`, relevé 22:53 Europe/Paris : `build-and-test` et `native-snapshot` **in_progress** (runs `48883654374` et `48883654516`). Les autres jobs ne sont pas encore conclus. `mergeable_state: blocked` vient de là, pas d'un conflit git (`mergeable: true`).
- Reste : attendre la nouvelle CI, revue navigateur du filtre, accord du propriétaire. Ne pas pousser. Les workflows et `scripts/install_playwright_chromium.py` sont réservés par cette PR (porte G05).

## #349 — supervision offline

- URL : https://github.com/skaba89/makitiplus/pull/349
- Titre : `fix(offline): distinguish unavailable supervision from empty queue`
- État au premier relevé : ouverte, pas brouillon, `mergeable: true`, `mergeable_state: clean`.
- État à 22:51 Europe/Paris : **fusionnée** dans `248995d4c26715c89615ab1226c461701bafea22`.
- Branche : `feature/mkp-ux45-offline-supervision`
- HEAD avant fusion : `b4635b0ed38a610e476362c60e5eade2139e3395`
- Créée : 11 déc. 2026, 11:49 UTC (12:49 Europe/Paris). Mise à jour : 22:22 Europe/Paris.
- Volume : 7 commits, 1 fichier, +6/−6.
- Fichier : `src/pages/OfflineQueueSupervision.tsx`.
- Contenu du diff : `min-w-0`, titre responsive, alerte encadrée, noms de magasin qui peuvent casser, nombres tabulaires, message « aucun appareil » masqué quand `error` est vrai.
- Corps : QA navigateur requise.
- Revue : 0 commentaire, 0 reviewer demandé.
- CI : 13/13 `success`, y compris `pilot-e2e`, `e2e`, `build-and-test`, `native-snapshot`, et les jobs Release Readiness (`Lint + Typecheck + Build + Unit tests`, `npm audit + secret scan`, `SQL migrations + undefined functions`, `Release Readiness Summary`, E2E pilot / seller / staging / sales store scope / cash closing).
- Au moment de la fusion, la QA navigateur demandée dans le corps n'était pas jointe à la PR (0 commentaire de revue). Le commit est sur `main`. La qualification écran reste non prouvée. Ne plus pousser sur l'ancienne branche.

## Autres PR

Aucune autre PR ouverte au relevé. Les PR #350, #348, #353, #346, #345 apparaissent dans `git log` de `main` comme déjà fusionnées ; elles ne sont pas re-qualifiées ici.
