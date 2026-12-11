# Matrice de dépendances

Baseline `2abeb319050fd9a8ee3be5ac539526ccfe9019c0`. Une porte « parallélisable maintenant » ne touche pas les fichiers réservés, n'exige pas une décision du propriétaire pour **démarrer**, et n'édite pas les RPC de réception ni `create_full_sale`.

## Arêtes qui empêchent le parallèle

| Arête | Pourquoi ça sérialise | Fichiers chauds |
|---|---|---|
| G11 après cutover réception | `WEIGHTED_COST_CUTOVER_CHECKLIST.md` interdit le rollout tant que les clients n'ont pas le contrat d'UUID de réception. Des dizaines de branches `test/po-receipt-*` et `feature/po-receipt-*` existent déjà. | `supabase/migrations/**` qui remplacent `receive_purchase_order` ; `scripts/check-po-receipt-build-gate.mjs` |
| G12 après G17 | Le backlog lie MKP-009 aux permissions (remise, annulation, retour). | futures RPC de retour et `src/pages/POS.tsx` |
| G22, G06, G08, G03, G04 avant tout GO prod | Sans SHA Render et sans liste de migrations appliquées, deux chantiers ne peuvent pas déclarer « déployé ». | aucun fichier ; accès propriétaire |
| G10 avant GO continuité | Le drill synthétique CI ne mesure pas le RTO d'un projet Supabase. | `scripts/verify_staging_restore.py` (lecture) ; pas d'écriture prod |
| G27 après G11 | Le journal SYSCOHADA dépend d'un coût historique stable. | mêmes migrations de coût |
| G24 après contrat et G29 | Pas d'agrégateur dans l'arbre ; le backlog cite MKP-022. | nouvelles functions, pas les pages #347/#349 |
| G30 après G29 | Clés API sans modèle pays/devise. | — |
| G16 (relance auto) après modèle de message validé | La balance âgée **affichée** peut démarrer ; l'envoi WhatsApp non. | `supabase/functions/send-whatsapp/` |
| #347 et #349 | Autres workers. Ne pas pousser sur ces branches. | voir registre |

## Réservations de cette branche

`docs/programme-enterprise/**` est réservé à `feature/enterprise-g0-baseline`. Aucun autre chantier ne doit y commiter.

## Réservations déjà prises (PR ouvertes)

| PR | Branche | Fichiers |
|---|---|---|
| #347 | `feature/mkp-ux42-stock-filter` | `src/pages/Products.tsx`, `src/i18n/locales/fr/products.json`, `src/i18n/locales/en/products.json` |
| #349 | `feature/mkp-ux45-offline-supervision` | `src/pages/OfflineQueueSupervision.tsx` |

## Parallélisable maintenant

| Porte | Condition | Fichiers qu'elle réserverait |
|---|---|---|
| G02 | docs seulement | `docs/ARCHITECTURE.md` |
| G05 | workflows seulement, aucun autre PR ouvert ne les touche au 11 déc. 2026 | `.github/workflows/ci.yml`, `.github/workflows/release-readiness.yml` |
| G14 | nouvelle page, appels aux RPC déjà créées, **aucune** nouvelle migration de réception | `src/pages/` nouveau fichier, pas `Products.tsx` |
| G16 affichage | brancher `src/lib/creditAgingSummary.ts` sur l'écran clients | `src/pages/Customers.tsx` et ses locales, pas `products.json` |
| G20 | d'abord un rapport, sans durcir le corpus dans la même PR | `scripts/check_tenant_rpc_guard.py` |
| G25 | export scopé organisation, tests d'isolation | nouveau module `src/lib/` + page ou action réglages, pas les RPC de vente |

## Pas démarrable sans décision ou preuve

G03, G04, G07 (choix a/b), G10 (fenêtre staging), G11, G12, G17, G23 (grille GNF), G24, G26 (exposition publique), G27, G28 (compte payant), G29, G30, G31, G32.

G09 n'a plus de développement de fond : la suite est la revue de #349, pas une troisième copie de l'écran.

G15 peut être un audit de lectures croisées, mais toute correction dans `src/hooks/useOfflineSale.ts` ou `src/lib/offlineQueue.ts` entre en collision avec G06/G07/G08. Ces deux fichiers restent une seule file d'attente.
