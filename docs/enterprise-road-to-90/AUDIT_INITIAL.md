# Audit initial — Phase 8 « Road to 90 »

Date : 17 décembre 2026. Baseline : `main` @ `bf22e0b393a3aa7e0d750f99d00bea42ea1f853e`, inchangé depuis la référence de la mission.

## Méthode
- `git fetch --prune` ; liste des PR ouvertes ; lecture de `docs/programme-enterprise/`, `docs/audit/` et `docs/production/`. Le dépôt ne contient ni `AGENTS.md` ni `CLAUDE.md`.
- Trois audits en lecture seule menés en parallèle : fonctionnalités, sécurité (migrations et edge functions), offline/données/IA/exploitation. Les constats ont été vérifiés dans le code avant d'être retenus.
- Suites exécutées sur un clone LF propre (Windows 11, Node 20.19.6 en local, `npm ci`) et dans un PostgreSQL 16 jetable (Docker, même procédure que la CI).
- Aucun accès à Render, à la base Supabase hébergée ni à un appareil mobile pendant cet audit. Le SHA déployé et l'état de `schema_migrations` en production ne sont **pas vérifiés**.

## État du dépôt
| Élément | Mesure |
|---|---|
| Migrations numérotées | 178, plus 2 fichiers combinés historiques (`_deploy_combined.sql`, `_combined_remaining_migrations.sql`) |
| Edge functions | 14 (+ `_shared`) |
| Pages | 35 |
| Fichiers de tests unitaires | 228 (3796 tests exécutés) |
| Specs Playwright | 27 |
| PR ouvertes au démarrage | #401 (drapeaux locaux, CLEAN), #402 (icône d'application, UNSTABLE puis vert) |

## Résultats des suites de référence (baseline `bf22e0b`)
| Suite | Résultat |
|---|---|
| lint (`--max-warnings 10`) | OK, 10 warnings |
| typecheck | 0 erreur |
| build | OK |
| Vitest, clone Windows CRLF | 3792 réussis, **4 échecs** (les « échecs historiques Windows ») |
| Vitest, clone LF + correctif #403 | **3796 / 3796** sur 4 exécutions, 1 échec intermittent sur 5 (test non identifié) |
| Rejeu SQL + sondes réelles (PostgreSQL 16) | exit 0 (crédit, caisse, stock, commandes fournisseur, file hors ligne, RLS lots 1 à 3) |

## Les quatre échecs Windows historiques
Ce n'étaient **pas** des défauts du produit :
1. `core.autocrlf=true` : le source est extrait en CRLF, et trois tests de contrat cherchent des fragments contenant `\n`. Corrigé par `.gitattributes` (LF).
2. `noSecretsContract` comparait des chemins `src\test\` à des listes POSIX. Corrigé par une normalisation des séparateurs.
3. Le même test relisait tout l'arbre à chaque cas et dépassait 5 s sous charge. Corrigé : le corpus est lu une seule fois.

Correctifs dans la PR #403.

## Constats majeurs
Voir `SECURITY_AUDIT.md` et `FEATURE_COMPLETENESS_MATRIX.md`. En résumé :
- **2 failles critiques** : escalade propriétaire → super_admin dans les edge functions admin, et `decrement_stock` qui écrit entre tenants. Corrigées dans #404 et prouvées sur PostgreSQL réel.
- **Aucune** fonctionnalité métier n'est COMPLETE_VERIFIED au sens strict (exécution réelle et qualification en magasin).
- Transferts : moteur SQL qualifié en CI mais **sans écran**. Écran livré dans #407.
- Scanner natif inutilisable : la permission caméra n'était pas déclarée. Corrigé dans #405.
- Node 20 en fin de vie, alors que Capacitor 8 exige Node ≥ 22. Corrigé dans #403.
