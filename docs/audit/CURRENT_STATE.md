# MakitiPlus — État réel vérifié

- **Date** : 2026-11-03
- **Commit audité** : `main` @ `0d10567` (fusion de #113, 2026-11-03 17:24 UTC)
- **Auteur** : audit assisté par IA (Claude Code), à relire par le propriétaire
- **État de validation** : vérifié dans le dépôt, la CI et une base PostgreSQL 16 jetable. **Production (Supabase, Render) non vérifiée** : aucun accès dans cette session.
- **Documents liés** : détail par domaine et écarts concurrentiels dans
  `docs/strategy/MAKITIPLUS_GAP_ANALYSIS.md` (2026-11-02, @`a6cc74c`), que ce
  document **met à jour** pour la partie P0 ; backlog dans `docs/strategy/PRIORITIZED_BACKLOG.md`.

## 1. Méthode et sources

| Source | Ce qui a été fait |
|---|---|
| Git / GitHub | `git log main`, PR #105 à #113 (descriptions et fichiers), tickets #81 à #104, protection de `main`, runs CI |
| Code | lecture ciblée de `src/hooks/useOfflineSale.ts`, `src/lib/offlineQueue.ts`, migration MKP-003, scripts CI ; recherche par motif dans `src/`, `supabase/migrations/` (170 fichiers), `src/test/` (154), `e2e/` (13) |
| Base jetable | PostgreSQL 16 (Docker) + shim Supabase minimal (rôles, `auth.uid()`, `storage`), `supabase/00000_initial_schema.sql` puis rejeu de toutes les migrations |
| Tests locaux | `vitest run` : 128 fichiers / 3024 tests OK (branche #114, contenu identique à `main` côté `src/`) |

**Non fait** : requêtes sur la production, dashboard Render, exécution des E2E
(secrets uniquement dans GitHub Actions), test sur appareil Android/iOS réel,
mesures de performance et d'accessibilité, recherche concurrentielle nouvelle
(celle du 2026-11-03, #108, est reprise sans revérification).

## 2. CI et gouvernance

| Élément | État | Preuve |
|---|---|---|
| CI `main` | ✅ vert sur les 5 derniers commits | runs `CI` sur `0d10567`, `e7e16cf`, `c95f0ae`, `5bf7766`, `cf58379` |
| Checks requis | `build-and-test`, `Release Readiness Summary`, mode strict | API `branches/main/protection` |
| Relecture obligatoire | ❌ aucune | `required_pull_request_reviews` absent |
| Règles appliquées aux admins | ❌ `enforce_admins: false` | un admin peut fusionner malgré une CI rouge |
| Job `e2e` complet | 🔧 en échec sur `main`, `continue-on-error` | 2 tests instables (scénarios 6 et 7 de `e2e/pilot-critical.spec.ts`), réussis au 2ᵉ essai, mais l'étape sort en erreur |
| Migrations exécutées sur un vrai PostgreSQL en CI | ❌ | tous les contrôles SQL sont statiques (`validate_sql_migrations.py`, `check_undefined_functions.py`, garde MKP-007) |
| Schéma reconstructible depuis le dépôt | ⚠️ **reconstruit en CI avec adaptations documentées** (run vert : 2 migrations réconciliées, 7 wrappers de transaction adaptés, 4 vérifiées no-op, 1 inscription cron non exécutée) | les mêmes causes (doublons avec l'instantané `00000_initial_schema.sql`, extensions `pg_cron`/`supabase_realtime`, `stripe_events` absent, changements de type de retour, `app_role` vs `text`) sont traitées par des adaptations explicites et revues, bloquantes si une nouvelle défaillance apparaît ; le drill réel sur projet neuf reste à exécuter (MKP-005) |

## 3. Réconciliation des tickets MKP fusionnés le 2026-11-03

« Fusionné » ne veut pas dire « déployé » : aucune preuve de déploiement n'existe
pour ces PR.

| Ticket | PR | Fait (vérifié dans le code) | Reste à faire | Ticket |
|---|---|---|---|---|
| MKP-001 Zéro perte / doublon offline | #105 | file IndexedDB sans suppression des ventes, rejeu au même numéro, reprise des `syncing` bloqués, crédit par téléphone idempotent (migration `20261102100000`, testée sur Postgres jetable d'après la PR) | mesure en production du nombre de ventes en file depuis plus de 24 h | #81 fermé ✅ cohérent |
| MKP-007 Garde tenant SECURITY DEFINER | #109 | `scripts/check_tenant_rpc_guard.py` + 17 tests, bloquant en CI ; capture aussi les fonctions **sans** `p_organization_id` qui écrivent sans aucun garde serveur ; une écriture passant par la combinaison `get_user_organization_id()` + égalité doit scoper **l'instruction d'écriture elle-même** par `organization_id` (mesuré : 0 faux positif sur les 170 migrations) | analyse **limitée aux fonctions modifiées** par une PR (les fonctions existantes sont exemptées d'office) ; contrôle par motif, pas d'analyse d'exécution SQL réelle (les segments sont séparés par `;`) ; pour les fonctions sans `p_organization_id`, seule la **présence** d'un garde est exigée, pas son usage réel ; la règle `is_member_of_organization(p_organization_id)` n'exige pas d'écriture scopée ; aucun test SQL inter-organisations réel | #87 ouvert ✅ cohérent |
| MKP-004 Écran ventes en attente | #110 | `src/pages/OfflineSalesQueue.tsx` : file **de l'appareil courant**, export, relance au même numéro ; **côté serveur (nouveau)** : table `device_offline_queue_snapshots` (RLS FORCED, org remplie par défaut serveur, un snapshot par appareil), vue consolidée `offline_queue_supervision` (`security_invoker`), et publication par chaque appareil aux moments de refresh des compteurs (`publishOfflineQueueSnapshot`, fire-and-forget) ; **écran de supervision consolidée (nouveau)** : `src/pages/OfflineQueueSupervision.tsx` branché sur la vue serveur (lecture seule, garde manager, refresh 30 s aligné sur le battement de publication, alertes 24 h muet/retard, export CSV) ; **preuve native multi-sessions (nouveau, PR #224)** : courses 1-4 de publication concurrente, upsert sérialisé, refus 42501 de falsification de tenant et arithmétique exacte en PostgreSQL réel | les appareils non connectés ne publient pas (par conception) | #84 ouvert ✅ |
| MKP-005 Restauration | #111 | comparateur read-only `scripts/verify_staging_restore.py` + 8 tests, procédure `RESTORE_DRILL_MKP005.md` | **aucune restauration réelle exécutée**, RTO et RPO non mesurés | #85 ouvert ✅ |
| MKP-003 Vente + crédit atomiques | #112 | RPC `create_credit_sale_atomic` (une transaction, contrôle tenant, verrou `FOR UPDATE`, rejeu idempotent), appelée par `useOfflineSale.ts` pour toute vente à crédit en ligne et hors ligne ; **preuve SQL réelle (nouveau)** : courses non orchestrées sur le harnais CI — atomicité, idempotence, concurrence et tenant en PostgreSQL réel (PR #220), puis chaîne replay multi-sessions crédit/cash/supervision (PRs #222, #224) | **application en production non prouvée alors que le frontend en dépend** | #83 ouvert ✅ |
| MKP-002 Conflits de stock offline | #113 | vente refusée pour « Stock insuffisant » conservée et isolée pour arbitrage dans l'écran local | décision métier (stock négatif contrôlé ou arbitrage), mouvements d'écart `stock_movements`, visibilité serveur pour le responsable | #82 ouvert ✅ |

## 4. Matrice fonctionnelle

Légende (catégories de la mission) : **P** = fonctionnel et prouvé (code + tests
automatisés) · **ND** = fonctionnel mais non déployé ou déploiement non prouvé ·
**Pa** = partiel · **NT** = implémenté non testé · **UI** = interface seule ·
**DB** = base seule · **D** = défectueux · **A** = absent · **NV** = non vérifiable ici.

| Domaine | Fonction | Statut | Preuve |
|---|---|---|---|
| Vente | Vente en ligne atomique (vente, lignes, stock) | P | `create_sale_with_limit` → `create_full_sale` ; `e2e/pilot-critical.spec.ts`, `salesStoreScope.test.tsx` |
| Vente | Idempotence par numéro de vente | P | index `sales_org_sale_number_unique` présent après rejeu ; `20260723130000_fix_sale_idempotency.sql` |
| Vente | File offline sans perte, rejeu contrôlé | P (unitaire) / ND | #105 ; `offlineSaleZeroLoss.test.ts` ; pas de mesure terrain |
| Vente | Vente à crédit atomique | NT (SQL) / ND | #112 ; RPC présente après rejeu, jamais exécutée dans un test |
| Vente | Conflits de stock offline | Pa | #113 ; arbitrage local uniquement |
| Vente | Paiement fractionné (plusieurs moyens sur une vente) | A | `sales.payment_method` est une valeur unique ; aucun motif `split`/`payments[]` dans `src/` |
| Vente | Remise plafonnée | P | #74 ; `posCart*.test.ts` |
| Vente | Retours, remboursements, annulation | A | aucune RPC ni interface (#89) |
| Caisse | Clôture de caisse | P | `CashClosing.tsx` ; 12 fichiers de test ; `e2e/cash-closing.spec.ts` |
| Caisse | Reçus PDF/58-80 mm, partage WhatsApp | P | `receiptGenerator.ts` ; tests `receiptDelivery*` |
| Caisse | Lecteur de codes-barres | Pa | code présent (19 fichiers) ; **matériel réel non validé** |
| Stock | Ajustements et historique | P | `StockAdjustDialog.tsx`, `StockMovementHistory.tsx` |
| Stock | Réception fournisseur partielle | P | `e2e/stock-and-purchase-orders.spec.ts` |
| Stock | Transferts entre magasins | DB | RPC présentes dans les migrations ; seule référence `src/` = `types.ts` généré |
| Stock | Inventaire physique (session, écarts valorisés) | Pa | ajustement unitaire seulement (#90) |
| Stock | Lots et péremption | Pa | champs produit (`ProductForm.tsx`) ; pas de gestion par lot |
| Stock | Coût moyen pondéré | A | aucun motif dans `src/` ni dans les migrations (#88) |
| Clients | Fidélité | DB | tables et RPC `loyalty_*` ; `src/` ne les cite que dans les pages d'offre (#91) |
| Clients | Crédit, paiements partiels | P | `process_credit_payment` ; fiche client |
| Clients | Plafond, échéance, balance âgée, relances | A | #94 |
| Personnel | Rôles (admin, manager, vendeur, comptable, super_admin) | P | `authRlsPolicies.test.ts` |
| Personnel | PIN vendeur, permissions fines | A | aucun motif `pin` (#93) |
| Grossistes | Unités de conditionnement, grilles de prix | A | aucun motif (#95) |
| Omnicanal | Catalogue public / commande WhatsApp | A | WhatsApp = liens `wa.me` d'envoi seulement (#98) |
| Paiements | Mobile money intégré (Orange Money GN, MTN MoMo GN) | A | référence saisie à la main seulement (#96) |
| Comptabilité | Export SYSCOHADA | A | aucun motif (#100) |
| Sauvegarde | Restauration réelle chronométrée | A | #85 ; outils seulement |
| Sauvegarde | RPC `create_backup` / `restore_backup` | DB | aucune référence dans `src/` hors tests (vérifié le 2026-11-03) |
| Sécurité | RLS métier, corrections inter-organisations | P (statique) | tests Vitest de lecture des migrations ; **aucun test RLS exécuté sur PostgreSQL** |
| Sécurité | Scripts destructeurs dans les migrations | **D** | voir P0-1 ; corrigé dans #114 (non fusionnée) |
| IA | Assistant | Pa / NV | Edge function scopée ; jamais validé sur un compte payant (`AI_ASSISTANT_LIVE_VALIDATION.md`) |
| Mobile | Android / iOS (Capacitor 8.6) | NV | aucun test sur appareil dans le dépôt ; `npx cap sync` requis depuis #107 |
| Production | Alignement frontend et migrations ↔ `main` | NV | dernière preuve live 2026-08-22 (#86) |

## 5. Risques P0 non clôturés

Classés par gravité (perte d'argent ou de données, puis sécurité).

| # | Risque | Gravité | État | Action |
|---|---|---|---|---|
| P0-1 | **Migrations destructrices** : `20260713260000_clean_transactional_data.sql` (DELETE sans WHERE de toutes les données commerciales) et `CLEANUP_RESET_PROJECT` s'exécutent via `supabase db push` sur tout projet dont l'historique ne les connaît pas. Prouvé sur base jetable : 2 produits de 2 organisations → 0. | Critique | Corrigé dans **#114** (non fusionnée) | Fusion après accord, puis requête 1 de `docs/production/MIGRATION_SAFETY_MKP025.md` |
| P0-2 | **Comptes aux mots de passe publics** : `vendeur@/manager@/comptable@test.com`, mots de passe en clair dans un **dépôt public**, rattachés à l'organisation du super admin si la migration a tourné. | Critique (si présents en production) | Fichier neutralisé dans #114 ; **état de la production inconnu** | Propriétaire : requête 2 de la même note, puis désactivation ou rotation |
| P0-3 | **MKP-003 dépend d'une migration non prouvée en production** : toute vente à crédit en ligne appelle `create_credit_sale_atomic`. Si elle est absente, la vente à crédit échoue (rien n'est perdu, mais le crédit est bloqué). | Élevée | NV | Propriétaire : `SELECT to_regprocedure('public.create_credit_sale_atomic(text,numeric,numeric,jsonb,numeric,text,numeric,numeric,text,text,text,numeric,uuid,text)');` |
| P0-4 | **Preuve SQL d'exécution** pour l'atomicité, l'idempotence, la concurrence et le tenant de MKP-003 : **traité en CI (PRs #220, #222, #224)** — harnais PostgreSQL jetable + stack Supabase natif exécutant les 170 migrations et les courses réelles crédit/cash/supervision multi-sessions, bloquant en CI | Élevée | Traité ✅ (fusionné) | Couverture RLS : les cinq tables critiques (products, customers, sales, sale_items, stock_movements) fusionnées (#227) ; le batch 2 (expenses, customer_credits avec les rôles réels que les politiques exigent ; cash_register_sessions avec la preuve du contrat négatif — écriture directe refusée 42501, la RPC contrôlée est le seul chemin) **fusionné (#237)** ; le batch 3 (suppliers, supplier_products, categories, stock_transfers, stock_transfer_items, store_settings, loyalty_transactions — avec la mesure de la faille P0-10) est en revue (cycle 13) |
| P0-5 | **Schéma reconstructible depuis le dépôt avec adaptations documentées** : le stack natif CI applique `00000_initial_schema.sql` puis les 170 migrations au prix d'adaptations explicites et revues (2 migrations réconciliées, 7 wrappers de transaction adaptés, 4 vérifiées no-op, 1 inscription cron non exécutée — run vert) | Élevée | Partiellement traité ✅ (CI verte) | Le drill réel sur un projet neuf reste à exécuter : MKP-005 (décision et coût propriétaire) |
| P0-6 | **Restauration jamais exécutée**, RTO/RPO inconnus. | Élevée | Ouvert (#85) — mais le drill synthétique mesure désormais le RTO à chaque run CI avec un budget bloquant (600 s, échec ferme au-delà) et la perte nulle prouvée par fingerprints + watermark (**#231, fusionnée**) | Le drill réel sur un projet neuf reste à exécuter : MKP-005 (décision et coût propriétaire) |
| P0-7 | **Conflits de stock offline** : politique métier non décidée ; écarts non tracés en `stock_movements`. | Moyenne à élevée | Ouvert (#82) | Décision propriétaire |
| P0-8 | **Alignement production ↔ `main`** non prouvé depuis le 2026-08-22, alors que 6 PR P0 ont été fusionnées. | Élevée | Ouvert (#86) | |
| P0-9 | **Protection de branche contournable** par un admin (`enforce_admins: false`, aucune relecture requise). | Moyenne | Ouvert | Décision propriétaire (paramètre GitHub) |
| P0-10 | **Politiques `suppliers` sans check d'organisation sur INSERT/UPDATE/DELETE** (découvert et mesuré au cycle 13) : un admin d'une autre organisation peut modifier ou supprimer une ligne fournisseurs d'une organisation tierce ; la confidentialité (SELECT strictement scopé) tient et `supplier_products` est strictement scopée. | Élevée | Mesuré et épinglé par le probe batch 3 (cycle 13, en revue) — toute correction de politique casse le contrat | Correctif : appliquer à `suppliers` le gabarit des politiques de `supplier_products` (check d'organisation), puis mettre à jour le probe |

## 6. Scores

Aucun score global n'est donné : il n'existe pas encore de méthode
reproductible ni de mesures de production (latence de vente, taux de
synchronisation, incidents, rétention). Le framework de mesure est créé et
fusionné (#230, `docs/commercial/COMMERCIAL_KPI_FRAMEWORK.md` : définitions,
requêtes SQL exactes, cadence) ; la première collecte de production reste à
faire par le propriétaire — aucune valeur chiffrée n'existe encore.

## 7. Décisions attendues du propriétaire

1. Autoriser ou non la fusion de #114 (P0-1, P0-2).
2. Lancer les 3 requêtes de lecture en production (P0-1, P0-2, P0-3) et communiquer le résultat.
3. Politique des ventes offline refusées (P0-7).
4. Projet Supabase de staging pour la restauration (P0-6).
5. Activer `enforce_admins` et/ou une relecture obligatoire (P0-9).

## 8. Prochaines actions techniques (ordre proposé)

1. ~~**Harnais PostgreSQL jetable en CI**~~ **Fait (PRs #220, #222, #224)** : harnais PostgreSQL jetable + stack Supabase natif, construction du schéma avec liste explicite des migrations non rejouables et adaptations justifiées (toute nouvelle défaillance bloque), courses SQL réelles de MKP-003 (atomicité, idempotence, concurrence, isolement tenant, sessions concurrentes) puis cash et supervision multi-sessions. Traite P0-4 et prépare P0-5.
2. **Tests RLS inter-organisations sur ce harnais — faits par les courses réelles** : chaque course s'exécute sous des sessions authentifiées de deux organisations (organisation B rejetée 42501 et incapable de lire ou écrire les lignes de A, PRs #220, #222, #224) ; l'extension aux cinq tables métier critiques (products, customers, sales, sale_items, stock_movements : faits pg_catalog ENABLE+FORCED, forge 42501, lectures et écritures inter-organisations refusées) est **fusionnée (#227)** ; le batch 2 (expenses, customer_credits avec les rôles réels que les politiques exigent via user_roles ; cash_register_sessions avec la preuve du contrat négatif — aucun INSERT direct authentifié, la RPC contrôlée est le seul chemin de création) est **fusionné (#237)** ; le batch 3 (suppliers, supplier_products, categories, stock_transfers, stock_transfer_items, store_settings, loyalty_transactions) est en revue (cycle 13) — avec la découverte mesurée consignée en P0-10.
3. Rendre le schéma reconstructible (P0-5, adaptations documentées ci-dessus), puis drill de restauration MKP-005 (décision et coût propriétaire).
4. ~~Stabiliser les 2 E2E instables~~ : aucun échec e2e mesuré sur les 100 derniers runs CI (vérifié 2026-11-30) ; la cause historique n'est pas reproductible depuis la stabilisation #225–#229 — l'item reste ouvert en collecte de données, sans correctif aveugle.
5. **Couverture e2e élargie aux modules — fusion intégrale (#228, #233-#240, #242, #243, #252)** : supervision, produits, clients, dépenses, fournisseurs, catégories, rapports, paramètres et utilisateurs en lecture seule stricte — chaque spéc vérifie la navigation, le contrat d'affichage et, le cas échéant, le dialogue d'ajout fermé sans écriture (aucune donnée créée dans l'organisation de test) ; les champs de recherche (fournisseurs #252 ; clients et produits, cycle 13, en revue) vérifiés en filtrage pur sans écriture.
6. **Dimensions linguistique et formation verrouillées — fusion intégrale (#236, #244-#246, #248, #251)** : la parité fr/en de tous les namespaces i18n est vérifiée et verrouillée (mêmes clés, aucune valeur vide, mêmes variables d'interpolation ; #244) ; les guides de formation sont épinglés aux libellés réels de l'application (#236, #246) ; la série offline couvre les trois rôles (manager #229, vendeur #232, comptable #245) ; le processus d'arrivée d'un vendeur est documenté (guide d'onboarding #251) avec le modèle de revue KPI hebdomadaire (#248) ; le guide d'arrivée d'un manager est en revue (cycle 13).
7. **Découverte du cycle 13 (mesurée, épinglée, consignée en P0-10)** : les politiques INSERT/UPDATE/DELETE de `suppliers` acceptent « user_id = auth.uid() OU un rôle admin/manager » **sans vérification d'organisation** — un admin de l'organisation B peut modifier (et supprimer) une ligne fournisseurs de l'organisation A aujourd'hui. La confidentialité tient (les lectures restent strictement scopées : org B ne lit rien de org A) et `supplier_products` est strictement scopée. Le probe batch 3 (cycle 13, en revue) mesure et épingle ce comportement réel : toute correction de politique casse le contrat et force la mise à jour explicite du probe et de ce document. Correctif proposé : appliquer à `suppliers` le gabarit des politiques de `supplier_products`.
