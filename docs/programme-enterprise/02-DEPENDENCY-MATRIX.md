# Dépendances · 12 décembre 2026

G01 libère le travail de mutualisation. Le port renvoyé par Docker après le redémarrage doit être celui validé par TCP. La restauration MKP-005 précède les scénarios G10 qui valident leurs transactions.

Les PR SQL partagent le registre de scripts/test-supabase-native-snapshot.mjs. Sérialiser sa modification. Après chaque fusion autorisée, vérifier tous les noms, l’ordre et les SHA-256, puis exécuter le rejeu cumulé. La réussite sur deux branches isolées ne prouve pas leur compatibilité mutuelle.

G05 → G06 → G07. G15 et G23 → G08, G10, G13, G14 et G16. G13 → G14. G05 et G09 → G11. G12 et G17 → G19. G18 et G19 → G20. G21 → G22. G24 conditionne les bascules. G25 → G26. G27 et G28 demandent des contrats distincts. G29 à G31 dépendent des capacités effectivement qualifiées. G32 exige une nouvelle référence commune.

---

## Archive du 11 décembre 2026

Les constats qui suivent décrivent la référence antérieure.

# Matrice de dépendances

Baseline lue `2abeb319050fd9a8ee3be5ac539526ccfe9019c0`. Identifiants de mission uniquement.

Une porte démarrable maintenant ne touche pas les fichiers réservés, n'exige pas une décision du propriétaire pour commencer, et n'édite pas `receive_purchase_order` ni `create_full_sale`.

## Arêtes qui empêchent le parallèle

| Arête | Pourquoi | Fichiers chauds |
|---|---|---|
| G01 tient G03 tant que #347 est ouverte | Le correctif apt de #347 édite les workflows que G03 décrit comme déjà sur `main`. Une seconde PR workflows écrase G01. | `.github/workflows/ci.yml`, `.github/workflows/release-readiness.yml`, `scripts/install_playwright_chromium.py`, `scripts/test_install_playwright_chromium.py`, `src/pages/Products.tsx`, locales `products.json` |
| G06 après G05 | La checklist de coût moyen interdit le rollout tant que le contrat de réception n'est pas tenu. | migrations qui remplacent `receive_purchase_order` ; `scripts/check-po-receipt-build-gate.mjs` |
| G07 après G06 | Les marges de `Reports.tsx` lisent un coût simple ou un snapshot, pas une moyenne historisée. | RPC de coût et rapports |
| G08 après G15 | Le backlog lie les retours aux permissions (remise, annulation). | futures RPC de retour et `src/pages/POS.tsx` |
| G11 n'insère pas de commande avant G05 | Sur `main`, `recommendReorder` est un calcul. Le dialogue dit qu'aucune commande n'est créée. Créer le bon maintenant croise le cutover G05. | `src/components/products/ReorderEstimateDialog.tsx`, RPC d'achat |
| G25 ne double pas G11 | #358 calcule déjà une suggestion de réassort et une confirmation locale, sans insert. Ce n'est pas un export CSV. | fichiers de #358, listés plus bas |
| G16 affichage et G25 se gênent | #357 et #358 modifient toutes les deux `src/App.tsx`, `DashboardLayout.tsx` et `MobileBottomNav.tsx`. | ces trois fichiers |
| G23 et G24 avant tout GO production | Schéma hébergé non lu. Journal SHA MKP-006 vide. Aucun RTO/RPO. | aucun fichier ; accès propriétaire |
| G27 après contrat | Pas d'agrégateur dans l'arbre. | nouvelles functions |
| G32 après les portes ci-dessus | `ENTERPRISE_QUALIFICATION_GATES.md` n'a aucune ligne PASS. | — |

## Réservation de cette branche

`docs/programme-enterprise/**` uniquement, branche `feature/enterprise-g0-baseline`.

## Réservations lues, à ne pas pousser

| PR | Porte | Fichiers |
|---|---|---|
| #347 `feature/mkp-ux42-stock-filter` @ `a4f327d2` | G01, et les workflows de G03 le temps de la PR ; filtre catalogue G17 | `src/pages/Products.tsx`, `src/i18n/locales/{fr,en}/products.json`, `.github/workflows/ci.yml`, `.github/workflows/release-readiness.yml`, `scripts/install_playwright_chromium.py`, `scripts/test_install_playwright_chromium.py` |
| #356 `feature/mkp-offline-supervision-tests` @ `6158cade` | G02 (tests) | `src/test/offlineQueueSupervisionStates.test.tsx` |
| #357 `feature/mkp-g16-store-display` @ `2df81d4e` | G16 affichage | `src/App.tsx`, `src/components/dashboard/DashboardLayout.tsx`, `src/components/dashboard/MobileBottomNav.tsx`, `src/components/stores/StoreComparisonView.tsx`, `src/pages/StoreComparison.tsx`, `src/lib/loadStoreComparison.ts`, `src/lib/storeComparison.ts`, locales `storeComparison.json`, `src/i18n/config.ts`, trois tests |
| #358 `feature/mkp-g25-commercial-alerts` @ `8385cc7e` | G25, pas un export | `src/App.tsx`, `DashboardLayout.tsx`, `MobileBottomNav.tsx`, `src/pages/CommercialAlerts.tsx`, `src/components/commercial-alerts/CommercialAlertsPanel.tsx`, `src/lib/commercialAlerts.ts`, `commercialAlertAi.ts`, `commercialAlertSnapshot.ts`, `.env.example`, `src/vite-env.d.ts`, tests associés |
| #349 | G02, fusionnée | réservation levée. `src/pages/OfflineQueueSupervision.tsx` est sur `main` |

Le contrôle d'accès de G16 n'est pas dans #357. Il reste ouvert, et il ne se fait pas en ajoutant une RLS dans la PR d'affichage.

## Démarrable sans ces fichiers

| Porte | Condition | Fichiers qu'elle réserverait |
|---|---|---|
| G13 affichage | brancher la balance âgée déjà calculée sur l'écran clients, sans nouvelle route | `src/pages/Customers.tsx` et ses locales |
| G23 rapport | balayer le corpus `SECURITY DEFINER` déjà fusionné, sans le réécrire dans la même PR | `scripts/check_tenant_rpc_guard.py` |
| G09, G10 | seulement sans `src/App.tsx`, `DashboardLayout.tsx` et `MobileBottomNav.tsx`, tant que #357 et #358 ne sont pas fusionnées | une page nouvelle qui n'est pas encore routée, ou après ces PR |

## Pas démarrable

G01, G03 (workflows), G05, G06, G07, G08, G11 (création de commande), G16 (la PR d'affichage et le contrôle d'accès), G17 filtre, G25, G26 qualification, G27, G28 (absent de l'arbre), G30 (décision de prix), G32.
