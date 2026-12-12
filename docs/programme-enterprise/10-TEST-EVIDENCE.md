# Résultats de tests · 12 décembre 2026

Après #367, [CI](https://github.com/skaba89/makitiplus/actions/runs/48947888514) et [Supabase Native Snapshot](https://github.com/skaba89/makitiplus/actions/runs/48947888576) réussis sur `5b5dcfaa9c6c9668d4b62581208b5fb2190123d2`. Vitest 3450 réussis, zéro échec et zéro ignoré en 63,44 s. Pilote 14 réussis en 1,0 min. E2E 98 réussis, 146 ignorés et zéro échec en 2,9 min.

Référence `713882e213f89aa43922caa0e8bb78473f5f6ba3` sur [GitHub Actions](https://github.com/skaba89/makitiplus/actions/runs/48939712988).

| Suite | Réussis | Échecs | Ignorés | Durée |
|---|---:|---:|---:|---:|
| Vitest CI, 190 fichiers | 3448 | 0 | 0 | 89,25 s |
| Pilote CI | 14 | 0 | 0 | 1,1 min |
| E2E CI | 98 | 0 | 146 | 3,4 min |
| Vitest local | 3447 | 1 | 0 | 208,58 s |
| Supervision #367 | 29 | 0 | 0 | 13,34 s |
| Thème #368 | 10 | 0 | 0 | 9,42 s |
| Transferts et restauration #366, contrats | 7 | 0 | 0 | 8,56 s |

npm ci --offline a échoué sur ws 8.23.1. La copie de secours diffère du lockfile pour ws, dompurify, react-router et react-router-dom. Typecheck et build locaux réussis en 62,40 et 57,95 s. L’échec securityP1Regression.test.ts vient du refus de spawnSync /bin/sh. La vérification directe git ls-files tool-results renvoie zéro fichier. E2E local arrêté au démarrage du serveur, sans transaction. Docker local refuse la création du conteneur G15. Six tests G15 réussis, trois ignorés et suite serveur en échec local en 13,39 s.

Sept tests Python de l’installeur Chromium réussis. validate_sql_migrations.py, check_migration_safety.py et check_undefined_functions.py réussis. La garde a lu 172 migrations. Les résultats des branches sont distincts et ne s’additionnent pas.

| Preuve par révision | Tests réussis | Durée | Contrôle associé |
|---|---:|---:|---|
| [#362 ba38081](https://github.com/skaba89/makitiplus/actions/runs/48946352203) | 3459 | 54,00 s | Trois scénarios serveur G15 exécutés |
| [#366 ecfc5f0](https://github.com/skaba89/makitiplus/actions/runs/48947412087) | 3453 | 55,71 s | Restauration puis refus double réception et magasin étranger |
| [#367 04cc37c](https://github.com/skaba89/makitiplus/actions/runs/48947062555) | 3450 | 54,44 s | Supervision et export |
| [#368 4ad0815](https://github.com/skaba89/makitiplus/actions/runs/48946782434) | 3452 | 64,39 s | Identité et onglet |

Contrôles locaux complémentaires sans échec ni test ignoré sur les sélections Vitest. G05 19 en 7,90 s, G08 16 en 28,12 s, G13 15 en 13,73 s, G14 32 en 12,98 s. Le registre de chaque lot a été confronté aux noms et empreintes des fichiers. Les simulations avec G07 comptent 173 migrations dont 171 après le préfixe. Cette comparaison statique ne remplace pas le rejeu cumulé.

[PR #369](https://github.com/skaba89/makitiplus/pull/369) sur `743712de9b77302e21d66281c0b15ad0b40695a4`. Le script de référence signalait 16 noms de relations comme fonctions absentes sur le jeu combiné. Après correction, 20 tests Python réussis en 0,158 s. Les trois contrôles statiques passent sur les 178 fichiers dans la copie isolée, sans appliquer de SQL.
