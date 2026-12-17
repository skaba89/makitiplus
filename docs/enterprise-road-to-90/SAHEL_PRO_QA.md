# QA Sahel Pro (R90-21)

| Contrôle | État |
|---|---|
| Design system (tokens, primitives, modes clair, sombre et plein soleil) | livré, phases 1 à 7 |
| Smoke de 34 pages sans débordement (390 et 1280 via les projets Playwright) | ✅ le 17/12, transferts inclus |
| Écran transferts (#407) | captures 390 et 1440 px (`makitiplus-captures/r90-transfers/`) |
| Icône d'application (#402), drapeaux locaux (#401) | CI verte |
| Axe : règles restantes | `aria-hidden-focus` et `list` dans le viewport de toast Radix (bibliothèque) |
| Résolutions 430, 1024, 1920 | non recontrôlées pendant cette session |
| WCAG 2.2 AA | **non démontré**, aucune conformité revendiquée |
| Logos des opérateurs | sources et licences dans `public/payment-logos/SOURCES.md` ; usage de marques à confirmer auprès des opérateurs |
| i18n | écran transferts en français seulement |
