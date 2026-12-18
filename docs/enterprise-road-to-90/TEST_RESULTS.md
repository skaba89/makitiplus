# Résultats de tests — Phase 8 (17/12/2026)

Tous les chiffres ci-dessous ont été mesurés pendant la session. Rien n'est extrapolé. Poste local : Windows 11, Node 20.19.6, clone LF avec `npm ci`.

## Unitaires (Vitest 4)
| Branche | Réussis | Échoués | Ignorés | Remarque |
|---|---|---|---|---|
| `main` @ bf22e0b, clone CRLF | 3792 | 4 | 0 | échecs dus à l'environnement Windows (voir AUDIT_INITIAL) |
| #403 `r90/01-ci-baseline`, clone LF | 3796 | 0 | 0 | 4 exécutions sur 5 ; 1 exécution à 3795/3796 (test intermittent non identifié) |
| #404 `r90/18-security-hardening` | 3802 | 1 | 0 | l'échec est `noSecretsContract` (séparateur Windows), corrigé par #403 |
| #405 `r90/22-native-camera` | 63/63 (fichiers ciblés) | 0 | 0 | |
| #406 `r90/15-ai-resilience` | 29/29 (IA) | 0 | 0 | |
| #407 `r90/11-transfers-screen` | 3829 | 1 | 0 | même échec Windows corrigé par #403 |

## PostgreSQL réel (rejeu des 178 migrations, PostgreSQL 16 + pg_cron)
| Sonde | Résultat |
|---|---|
| Rejeu des migrations (liste des échecs historiques connus inchangée) | `unexpected: []` |
| Crédit, concurrence crédit, intégrité stock/crédit, concurrence caisse, commandes fournisseur, supervision de la file hors ligne | OK |
| RLS lots 1 à 3 (19 tables, deux organisations) | OK |
| **Sécurité R90-18** (#404) : RPC révoquées, `search_path`, `decrement_stock` inter-tenant → 42501, journal d'activité forgé → 42501 | **OK** |
| Code de sortie du harnais | **0** |

## Playwright (build local, Supabase intercepté)
| Spec | Chromium | Mobile Chrome |
|---|---|---|
| `stock-transfers.spec.ts` (#407) | ✅ | ✅ |
| `all-pages-smoke.spec.ts`, 34 pages dont `/dashboard/transfers` | ✅ | ✅ |

Exclusions connues : `pilot-critical` 1–2, `staging-real-flow`, `seller-activity` et `offline-supervision` ont besoin d'identifiants de recette. Ils ne sont pas exécutés localement et tournent en CI avec les secrets.

## R90-06 paiements fractionnés (branche `r90/06-split-payments`, 17/12/2026)
| Vérification | Résultat mesuré |
|---|---|
| Rejeu PostgreSQL 16 + pg_cron de toutes les migrations, toutes sondes existantes | OK |
| Sonde `test-split-payments-real.mjs` : vente fractionnée, rejeu identique, rejeu modifié (23505), 15 refus (22023), RLS, clôture répartie (caisse attendue 4 000) | OK |
| Vitest `splitPayment.test.ts` | 15/15 |
| Playwright `split-payment.spec.ts` (Chromium + Mobile Chrome), avec `pos`, `mobile-cart`, `cash-closing`, `all-pages-smoke` | tout vert |

## R90-08 retours (branche `r90/08-returns-credit-probes`, 17/12/2026)
| Vérification | Résultat mesuré |
|---|---|
| Ancienne fonction `create_sale_return` sur une vente à crédit créée par `create_credit_sale_atomic` | **refus** : `Client requis pour un remboursement de crédit` (`sales.customer_id` vide sur 8 ventes à crédit sur 8) |
| Rejeu PostgreSQL 16 + pg_cron de toutes les migrations avec le correctif `20261220100000`, toutes sondes | OK |
| Sonde `test-sale-returns-real.mjs` : part nette historique (875 sur 2 625), rejeu identique, rejeu modifié (23505), sur-retour (22023), deux retours concurrents (un passe, l'autre attend puis 22023), `restock=false`, somme exacte 7 000, 7 demandes invalides (22023), comptable sans droit de retour (42501), autre organisation (P0002), insertion directe (42501) | OK |
| Règlements : espèces déduites de la caisse (attendu 4 000), carte en `tender`, crédit qui réduit la dette de 1 000 avec écriture `refund`, vente fractionnée en `tender` non déduite (R3) | OK |
| Vitest (234 fichiers) | 3 933/3 933 |
| typecheck, lint CI (0 erreur, 10 avertissements comme main), build | OK |

## R90-09 crédit (branche `r90/09-credit-probe`, 18/12/2026)
| Vérification | Résultat mesuré |
|---|---|
| Sans correctif : retour d'une vente à crédit de 1 000, solde 1 100 → 100 | **reste dû affiché 1 100** : la ligne de la vente retournée gardait `open_amount` 1 000 |
| Rejeu PostgreSQL 16 + pg_cron avec `20261220110000`, toutes sondes, puis exercice de restauration MKP-005 | OK (restauration 18 s) |
| Sonde `test-credit-schedules-real.mjs` : échéance = date de vente + 30 j, plafond 2 500 (vente refusée 23514, rien écrit, stock inchangé), paiement 1 500 imputé échéance d'abord, surpaiement refusé, deux paiements concurrents (un passe, l'autre attend puis refus), date d'échéance (admin OK, comptable 42501, autre organisation introuvable), retour à crédit imputé sur sa propre ligne, somme des restes dus = solde | OK |
| Appel anonyme de `process_credit_payment` / `set_credit_due_date` | refusé par le corps (« Non authentifié ») ; droit `EXECUTE` encore présent (risque R5) |
| Vitest (234 fichiers) | 3 936/3 936 |
| typecheck, lint CI (0 erreur, 10 avertissements), build | OK |

Contrôle avant d'appliquer `20261220110000` en production (lecture seule) : `SELECT count(*) FROM customer_credits WHERE type = 'refund';` — si le résultat n'est pas 0, ces remboursements antérieurs ne sont pas réimputés ; les signaler avant de continuer.

## CI GitHub
Voir `PR_TRACKING.md` pour l'état des checks par SHA.

## Non exécuté
- `npm run check:production`, `check:staging`, `check:national-readiness` : leurs volets e2e réels exigent les secrets de recette.
- Tests sur appareils (Android, iOS, douchette, imprimante) : aucun appareil disponible.
- Campagne de charge : aucune cible de recette autorisée.
