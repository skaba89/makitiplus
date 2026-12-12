# Maturité · 12 décembre 2026

Le barème historique ci-dessous totalise 56/100. Il reste une évaluation datée sur dix axes. Le chiffre provisoire de 73/100 fourni pour la mission ne dispose pas ici de la même méthode de calcul. Aucune nouvelle note attribuée. Les résultats CI améliorent les preuves d’industrialisation, mais ne certifient pas les intégrations métier, la restauration hébergée ni les appareils.

80 exige la levée des blocages P0 et une référence commune qualifiée. Les paliers 85, 90, 95 et 99 restent à mesurer après vérification des écarts de chaque axe.

---

## Archive du 11 décembre 2026

Les constats qui suivent décrivent la référence antérieure.

# Score de maturité — 11 décembre 2026

SHA inspecté : `2abeb319050fd9a8ee3be5ac539526ccfe9019c0`.

## Méthode

Dix axes, chacun de 0 à 10. Le score est la **somme**. 10 = critère du backlog tenu, testé, et vérifié en production. 0 = absent. Un document qui se contredit avec l'arbre ne donne pas de points.

Le 73/100 annoncé est **provisoire et non retenu**. Aucune feuille de calcul antérieure n'est dans l'arbre pour le justifier. Cette note est 56/100. Elle n'est pas un objectif commercial et elle baisse dès qu'une preuve de production contredit l'arbre.

Le remplacement des intitulés de portes par les identifiants G01–G32 de la mission ne change pas ces notes ni les preuves de ce fichier.

| Axe | /10 |
|---|---|
| Architecture | 7 |
| CI | 7 |
| Tests automatisés | 6 |
| Complétude métier | 6 |
| Sécurité | 6 |
| UI / UX | 6 |
| Mobile / offline | 6 |
| IA | 4 |
| Exploitation / continuité | 4 |
| Maturité commerciale | 4 |
| **Somme** | **56** |

Les plus faibles, à égalité : **IA**, **exploitation / continuité**, **maturité commerciale** (4/10).

## Architecture — 7

Le découpage lu est réel : React/Vite, Supabase (RPC, RLS, 13 Edge Functions), file IndexedDB, Capacitor, Render. 31 pages, 171 migrations numérotées. `package.json` (blob `dfd8ae0f`) aligne les versions majeures citées par l'architecture (React 18, Vite 6, supabase-js 2.93).

Écarts qui retirent les points : `docs/ARCHITECTURE.md` (blob `d3ec336c`) parle de 88 migrations, 780 tests, 12 functions et PostgreSQL 15, alors que la CI utilise `postgres:16` et que l'arbre a 171 migrations et 13 functions. Deux dumps SQL combinés doublonnent l'historique. Défaut `plans.currency = USD` à côté d'un affichage GNF.

## CI — 7

Trois workflows de fond plus deux workflows annexes. Sur le SHA : `build-and-test`, `pilot-e2e`, `e2e`, `native-snapshot` verts le 11 déc. 2026 entre 22:22 et 22:30 (Europe/Paris). La garde tenant, le SHA de build, l'audit npm prod et le replay SQL sont dans le même job.

Retrait : `pilot-e2e` de #347 échoue sur `apt-get` 403 avant tout test (job `150316006793`). Node 20 contre le moteur Capacitor `>=22`. MKP-007 ne couvre que le diff. Release Readiness ne fait pas partie des 4 checks du push sur `main` (il est sur les PR).

## Tests automatisés — 6

185 fichiers portent 1433 déclarations `it`/`test`. 22 specs e2e. Le job qui lance Vitest est vert. Des tests natifs Postgres et un snapshot Supabase local passent en CI.

Retrait : ce nombre n'est pas un nombre de tests passés (le rapporteur n'a pas été relu ; `it.each` n'est pas déroulé). Une part des tests relit le source au lieu d'exécuter le métier (`atomicCreditSale.test.ts`). Pas de campagne appareil. L'architecture qui annonce 780 tests est fausse dans les deux sens : il y a plus de déclarations, et on ne sait pas combien passent sans ouvrir le journal.

## Complétude métier — 6

Caisse, stock, achats, clients, crédit atomique, dépenses, fournisseurs, rapports, clôture, utilisateurs, magasins sont des pages réelles. MKP-001, MKP-003 et MKP-004 ont leur code principal sur `main`.

Retrait : retours, inventaire, fidélité, transferts (pas d'écran), coût moyen, SYSCOHADA, connecteur de paiement, export d'organisation et PIN sont absents ou réduits à une fonction pure. Le backlog P0 n'est donc pas clos.

## Sécurité — 6

RLS et rôles sont le modèle déclaré et partiellement codé. Les migrations de novembre 2026 durcissent l'écriture de vente et le crédit par téléphone. La CI refuse un diff `SECURITY DEFINER` sans garde, scanne des motifs de secrets, et bloque le npm prod hors une allowlist d'un seul GHSA, justifiée par l'absence de RSC.

Retrait : le corpus déjà fusionné n'est pas rebalayé. L'allowlist existe. Le schéma réellement servi est inconnu. 22 avis npm (dev inclus) ont été imprimés sur #347 sans être décomposés ici.

## UI / UX — 6

fr/en, composants de caisse et de liste, correctifs récents fusionnés (#346, #348, #350, #353), règles jsx-a11y présentes.

Retrait : ces règles sont des warnings. Aucune grille clavier / mouvement réduit / téléphone n'est cochée dans `ENTERPRISE_QUALIFICATION_GATES.md`. Le polish supervision #349 est arrivé sur `main` à 22:51 (`248995d4`) sans QA navigateur jointe. Le filtre produits reste sur #347, hors `main`.

## Mobile / offline — 6

File, idempotence de crédit, écran gérant, supervision serveur en lecture seule, specs offline, projets Android et iOS.

Retrait : MKP-002 n'a pas de décision comptable. La relance d'un conflit reste sur l'appareil. Aucun essai téléphone ou douchette n'est enregistré. Le décalage Node 20 / Capacitor 22 n'est pas traité.

## IA — 4

`supabase/functions/ai-assistant-chat/index.ts` (blob `b8534f47`) exige le JWT de l'appelant, `check_feature_access` sur `ai_assistant`, et un rate limit (20 requêtes / 5 min) avant Groq. La page `AIAssistant.tsx` existe.

Retrait : MKP-021 demande un compte payant, un coût par requête et des garde-fous qualifiés. Rien de cela n'est daté dans le dépôt. Cette function n'a pas été appelée. 4 et non 2, parce que le contrôle d'accès serveur est écrit ; 4 et non 7, parce que la qualification est absente.

## Exploitation / continuité — 4

Il existe une procédure, un comparateur de restauration, un replay CI synthétique, et un contrôle de SHA au build.

Retrait : `RESTORE_DRILL_MKP005.md` dit qu'aucun exercice réel n'a été fait. Le journal MKP-006 est vide. Les 171 migrations ne sont pas rapprochées du projet hébergé. Sans ces trois preuves, la continuité ne dépasse pas la préparation.

## Maturité commerciale — 4

Pages légales, facturation Stripe, plans en base, onboarding, et `docs/commercial/GO_NO_GO.md` (blob `a72a17a6`, 30 nov. 2026) qui conclut **NO-GO**. L'affichage sait montrer des GNF.

Retrait : ce NO-GO n'est pas levé par un document plus récent. Les prix écrits le 5 juil. 2026 sont commentés en euros (39,90 / 99,90) alors que la colonne vaut des USD par défaut. Pas d'abonnement mobile money, pas d'entretiens versionnés pour MKP-015 ou MKP-024, pas de preuve pilote relue (données réelles exclues de cet audit).

## Ce qui bloque 80/100

56 + 24 = 80. Monter les trois axes à 4 jusqu'à 8 n'ajoute que 12 points (68). Il faut en plus remonter des axes aujourd'hui à 6, surtout la complétude métier, la sécurité prouvée et l'offline.

Bloque concrètement :

1. Journal SHA production et liste des migrations appliquées (exploitation).
2. Drill de restauration daté, données synthétiques seulement (exploitation).
3. Cutover MKP-008, sinon les marges restent un coût simple (métier et finance).
4. Retours, inventaire, transferts, fidélité encore non livrés (métier).
5. Décision de grille GNF et levée du NO-GO commercial du 30 nov. 2026.
6. Qualification IA sur compte payant, ou retrait de l'axe si le produit ne le vend pas encore — aujourd'hui la function est sur `main`, donc l'axe compte.
7. `pilot-e2e` fragile et garde tenant incomplète (CI et sécurité).

Aucun de ces points n'est inventé pour atteindre un chiffre. Le 73 annoncé compterait comme faits des vérifications de production qui ne sont pas dans le dépôt.
