# Feuille de route — portes G01 à G32

Baseline : `2abeb319050fd9a8ee3be5ac539526ccfe9019c0` (11 déc. 2026, 22:22 Europe/Paris).

Chaque porte est jugée sur huit états, dans l'ordre : préparé, développé, intégré (sur `main`), testé (test dédié dans l'arbre et job CI vert qui l'inclut), qualifié (preuve datée hors simple présence d'un test), fusionné, déployé, vérifié. Un état non coché est faux. Inconnu n'est pas un succès.

Les portes ne recréent pas la caisse, la file offline, le crédit atomique, la clôture, l'estimation gros ni l'assistant déjà présents.

## V01 — Vérité d'exploitation

| Porte | Objet | États tenus | Reste |
|---|---|---|---|
| G01 | Cet audit G0 sous `docs/programme-enterprise/` | préparé, développé (cette branche) | fusion, revue |
| G02 | Recaler `docs/ARCHITECTURE.md` sur les compteurs réels (171 migrations, 13 functions, Postgres 16 en CI) | — | tout |
| G03 | Remplir le journal SHA Render de MKP-006 | dispositif préparé et intégré (`scripts/check-build-sha.mjs`) | preuve prod, donc non qualifié |
| G04 | Comparer `schema_migrations` hébergé aux 171 fichiers | — | lecture seule propriétaire |
| G05 | Rendre `pilot-e2e` insensible au 403 `packages.microsoft.com` | développé sur #347 (`a4f327d2`), pas sur `main` | CI de ce HEAD encore en cours à 22:53 ; non intégré |

## V02 — Fiabilité des ventes

| Porte | Objet | États tenus | Reste |
|---|---|---|---|
| G06 | MKP-001 : prouver en prod la migration `20261102100000` et l'absence de perte | développé, intégré, testé (`offlineSaleZeroLoss.test.ts`), fusionné | déployé, vérifié |
| G07 | MKP-002 : décision produit puis régularisation de stock tracée | préparé (doc + quarantaine locale) | décision, mouvement serveur |
| G08 | MKP-003 : prouver `create_credit_sale_atomic` en prod | développé, intégré, testé (`atomicCreditSale.test.ts`), fusionné | déployé, vérifié |
| G09 | MKP-004 : file gérant | développé, intégré, testé par les tests de file, fusionné. Le polish #349 est sur `main` depuis `248995d4` (22:51) | relance inter-appareils ; QA navigateur non jointe |
| G10 | MKP-005 : restauration staging chronométrée, données synthétiques | préparé ; replay synthétique testé en CI | RTO/RPO, qualifié, aucun déploiement de drill |

## V03 — Stock, coût, retours

| Porte | Objet | États tenus | Reste |
|---|---|---|---|
| G11 | MKP-008 : cutover coût moyen, après la checklist | candidat testé sur base locale (`test-mkp008-native-cost.mjs`) | migration revue, non intégré, non déployé |
| G12 | MKP-009 : retours stock + caisse + audit | précalcul développé (`returnRefundPreview.ts`) | RPC, permission, écran |
| G13 | MKP-010 : session d'inventaire | helper développé (`inventoryVariance.ts`) | session, transaction, hors-ligne |
| G14 | MKP-012 : UI sur les RPC de transfert déjà là | tables et types intégrés | page absente |
| G15 | Invalidation de cache après vente, stock, crédit, changement de magasin | développé et intégré (`StoreContext`, `useOfflineSale`) | qualifié sur parcours réel non fait |

## V04 — Crédit, personnel, gros

| Porte | Objet | États tenus | Reste |
|---|---|---|---|
| G16 | MKP-014 : plafond, échéance, balance âgée, relances | lib de seaux développée, non branchée à une page | serveur, WhatsApp, écran |
| G17 | MKP-013 : PIN, remise max, journal des actions sensibles | — | tout ; bloque G12 |
| G18 | MKP-015 : grilles de prix au POS | dialogue d'estimation intégré (`WholesaleEstimateDialog`) | grilles et application caisse |
| G19 | MKP-011 : fidélité au POS, y compris hors-ligne | drapeau de plan intégré | moteur de points |

## V05 — Sécurité tenant

| Porte | Objet | États tenus | Reste |
|---|---|---|---|
| G20 | MKP-007 : rapport sur **tout** le corpus `SECURITY DEFINER`, pas seulement le diff | garde de diff intégrée, testée, fusionnée | balayage complet, script au nom du backlog absent |
| G21 | Relecture des fonctions déjà grand-pères sans garde explicite | — | liste à produire par G20 |
| G22 | Prouver en prod les durcissements `create_full_sale` (`20261121201546`, `20261122220633`, `20261122231130`) | intégré, fusionné | déployé, vérifié |

## V06 — Offre Guinée

| Porte | Objet | États tenus | Reste |
|---|---|---|---|
| G23 | MKP-017 : une grille `plans` en GNF, sans double devise USD/EUR | affichage GNF par défaut intégré | décision de prix, source unique |
| G24 | MKP-016 : connecteur signé | saisie manuelle de référence intégrée | contrat agrégateur |
| G25 | MKP-019 : export CSV d'organisation | exports locaux partiels | archive scopée et journalisée |
| G26 | MKP-018 : vitrine publique WhatsApp | function `send-whatsapp` intégrée | page publique et RLS de vue |
| G27 | MKP-020 : journal SYSCOHADA | — | dépend de G11 |

## V07 — Plateforme

| Porte | Objet | États tenus | Reste |
|---|---|---|---|
| G28 | MKP-021 : coût par requête, plafond, preuve de compte | function développée, intégrée (`ai-assistant-chat`) | qualifié sur compte payant |
| G29 | MKP-022 : pays, devise, fiscalité par organisation | devise magasin partielle | modèle fiscal |
| G30 | MKP-023 : clés API, scopes, quotas, webhooks | drapeau `has_api_access` | tout le reste, dépend de G29 |
| G31 | MKP-024 : usage pular / malinké / soussou | i18n fr/en intégré | étude et prototype |

## V08 — Qualification

| Porte | Objet | États tenus | Reste |
|---|---|---|---|
| G32 | Portes `docs/production/ENTERPRISE_QUALIFICATION_GATES.md` (blob `35ea29e2`) : tenant, finance, offline, reprise, release, UX, appareils, commercial | document préparé, statut « proposed » | aucune ligne PASS datée |

Aucun déploiement ni vérification production n'est coché sur G01–G32. Le seul objet développé dans cette branche est G01.
