# 05 — Preuves de tests (relevé partiel)

SHA `2abeb319050fd9a8ee3be5ac539526ccfe9019c0`.

Ce fichier ne remplace pas un rapport Vitest. Les chiffres ci-dessous sont des comptes statiques ou des conclusions de jobs, pas une exécution locale.

- Déclarations `it`/`test` dans `src/test` : 1433, sur 185 fichiers (186 fichiers au total). Un `it.each` = 1 déclaration.
- `build-and-test` vert, run `48878540957`. Étapes lues dans `.github/workflows/ci.yml` : ESLint (max 10 warnings hors `src/test`), `tsc`, `vite build`, `scripts/check-build-sha.mjs`, `vitest run`, `validate_sql_migrations.py`, tests MKP-025, replay Postgres 16, restauration synthétique, garde tenant sur le diff, `check_npm_audit.py`.
- `e2e` et `pilot-e2e` verts sur ce SHA. 22 fichiers `e2e/*.spec.ts`. Nombre de cas non extrait.
- `native-snapshot` vert, run `48878541286` (`supabase-native.yml`, `scripts/test-supabase-native-snapshot.mjs`).
- Non fait ici : relancer Vitest, ouvrir le journal du rapporteur, compter les `test()` Playwright, jouer un appareil.

La PR #347 montre que `pilot-e2e` peut échouer avant les tests (apt 403). Un succès sur `main` le même soir ne rend pas le job stable.
