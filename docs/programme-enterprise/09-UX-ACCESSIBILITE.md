# 09 — UX et accessibilité (relevé partiel)

SHA `2abeb319050fd9a8ee3be5ac539526ccfe9019c0`.

- i18n fr/en branché dans `src/i18n/config.ts`. Pas d'autre locale.
- `eslint-plugin-jsx-a11y` est en dépendance. `src/test/a11yLintHardening.test.ts` exige `label-has-associated-control`, `tabindex-no-positive` et `aria-role` au niveau **warn**, et constate l'absence de `heading-has-content`. Warn n'est pas error. Le lint CI plafonne à 10 warnings hors tests.
- `ENTERPRISE_QUALIFICATION_GATES.md` demande clavier, mouvement réduit, téléphone et tablette. Le document se dit « proposed » et n'enregistre aucun PASS.
- Commits récents sur `main` avant la baseline : viewport landing (#350, ce SHA), thème (#348), aperçu gros (#353), contrôles panier (#346). Ce sont des fusions de correctifs UI, pas une qualification.
- #347 ajoute un filtre de stock et `aria-pressed` sur les catégories. Pas sur `main`.
- #349 ajuste contrastes et le vide vs l'erreur de supervision. Fusionnée à 22:51 dans `248995d4`, après la lecture du blob `6bff922f`.

Aucun parcours clavier ni capture d'écran n'a été produit par cet audit. C'est la porte G20, non qualifiée.
