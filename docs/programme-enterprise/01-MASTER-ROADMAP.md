# Feuille de route · 12 décembre 2026

G01 et G02 sont fusionnés. Le travail de supervision est intégré dans #367. G07 a avancé avec #365. Les décisions plus anciennes ci-dessous sont datées. Voir le [registre des PR](11-PR-TRACKER.md) avant de démarrer un développement.

1. Priorité P0. Requalifier les scripts transactionnels après chaque intégration. Traiter les erreurs de CI avant les revues métier.
2. Priorité P1. Vérifier les scénarios combinés de réception, remboursement et crédit. Tester les identités visuelles et la supervision dans le navigateur.
3. Priorité P2. Activer uniquement après validation métier les nouveaux canaux d’échange. Conserver les connecteurs désactivés et les démonstrations privées.

---

## Archive du 11 décembre 2026

Les constats qui suivent décrivent la référence antérieure.

# Feuille de route — portes G01 à G32

Baseline lue : `2abeb319050fd9a8ee3be5ac539526ccfe9019c0` (11 déc. 2026, 22:22 Europe/Paris). `main` a ensuite reçu #349 (`248995d4`, 22:51). Le score 56/100 ne change pas.

Les identifiants sont ceux de la mission. Une rédaction antérieure de ce fichier leur avait donné d'autres intitulés : ces intitulés sont retirés.

Chaque porte est jugée sur huit états : préparé, développé, intégré (sur `main`), testé (test dédié dans l'arbre et job CI vert qui l'inclut), qualifié (preuve datée hors simple présence d'un test), fusionné, déployé, vérifié. Inconnu n'est pas un succès. Aucune porte n'est déployée ni vérifiée en production.

## V01 — CI, supervision, workflows, tests

| Porte | Objet | États tenus | Reste |
|---|---|---|---|
| G01 | CI sur la PR #347 | développé sur `feature/mkp-ux42-stock-filter` | pas sur `main`. Ancien HEAD `b293afbd` : `pilot-e2e` en échec (apt 403, tests non lancés). HEAD `a4f327d2` au relevé de 22:53 : installeur Chromium ajouté, `build-and-test` et `native-snapshot` encore `in_progress` |
| G02 | PR #349 fusionnée, plus les tests de la PR #356 | #349 fusionnée (`248995d4`) | #356 ouverte, non fusionnée : `src/test/offlineQueueSupervisionStates.test.tsx` seulement, HEAD `6158cade`, `mergeable_state: unstable`. QA navigateur de #349 non jointe |
| G03 | Workflows | intégrés et verts sur `2abeb319` (`.github/workflows/ci.yml` blob `c987663a`, `release-readiness.yml`, `supabase-native.yml`) | le correctif du 403 apt n'est pas sur `main` ; il est dans G01 et réserve les mêmes workflows |
| G04 | Baseline de tests | suite intégrée ; job `build-and-test` vert sur `2abeb319` | 1433 déclarations `it`/`test` dans 185 fichiers, pas un total de rapporteur. Ce décompte est écrit ici, pas une campagne relancée |

## V02 — Achats, coût, marge

| Porte | Objet | États tenus | Reste |
|---|---|---|---|
| G05 | Commandes fournisseur atomiques | RPC `receive_purchase_order` présente dans plusieurs migrations ; checklist de cutover écrite | rollout non vérifié (blob `209df9a6`). Nombreuses branches `po-receipt-*` déjà là. Pas de nouveau cutover dans cet audit |
| G06 | Coût moyen pondéré | candidat local testé (`scripts/test-mkp008-native-cost.mjs`, ROLLBACK) | aucune formule dans les migrations numérotées. Dépend du cutover G05 |
| G07 | Rentabilité | pages `Reports.tsx` et clôture présentes ; snapshot `cost_price` à la vente | marge non qualifiée tant que G06 n'a pas d'historique |

## V03 — Stock

| Porte | Objet | États tenus | Reste |
|---|---|---|---|
| G08 | Retours | précalcul `src/lib/returnRefundPreview.ts` | pas de RPC, pas d'écran, pas d'impact caisse. Le backlog le lie aux permissions (G15) |
| G09 | Inventaire physique | helper `src/lib/inventoryVariance.ts` | pas de session, pas de validation, pas de mouvement |
| G10 | Transferts de stock | tables SQL et types `StockTransferRpcRow` | aucune page |
| G11 | Réassort, confirmation humaine avant une commande | sur `main` : `src/lib/reorderRecommendation.ts` et `ReorderEstimateDialog` (« Aucune commande ne sera créée ») | pas de bon de commande créé, donc pas non plus le parcours « confirmer puis commander ». #358 calcule une autre suggestion et une confirmation locale, sans insert : ce n'est pas fusionné, et ce n'est pas une seconde porte |

## V04 — Prix, crédit, personnel

| Porte | Objet | États tenus | Reste |
|---|---|---|---|
| G12 | Gros | `WholesaleEstimateDialog` branché dans `ProductList.tsx` | pas une grille détail / demi-gros / gros au POS |
| G13 | Échéanciers de crédit | `src/lib/creditAging.ts`, `creditDueDate.ts` ; vente à crédit atomique `20261103160000` sur `main` | balance âgée non affichée ; plafond et échéance serveur non prouvés en prod |
| G14 | Relances et fidélité | drapeau `has_loyalty_program` ; function `send-whatsapp` | pas de points au POS ; pas de relance de dette |
| G15 | Permissions du personnel | rôles `super_admin`, `admin`, `manager`, `vendeur`, `comptable` | pas de PIN, pas de remise maximale |

## V05 — Magasins, catalogue, interface

| Porte | Objet | États tenus | Reste |
|---|---|---|---|
| G16 | Multi-magasins | `Stores.tsx` et périmètre magasin sur `main` | #357 (`feature/mkp-g16-store-display`, HEAD `2df81d4e`) est un affichage de comparaison, non fusionné. Le corps de #357 laisse le contrôle d'accès ouvert : pas de changement RLS ni RBAC |
| G17 | Catalogue produits | `Products.tsx` sur `main` | le filtre de disponibilité est dans #347, pas sur `main` |
| G18 | Navigation et thème | #348 fusionné (`fe5306b`) ; layouts dashboard présents | pas de qualification clavier |
| G19 | Harmonisation UI | #346, #348, #350, #353 fusionnés avant ou sur la baseline | ce sont des correctifs, pas une grille d'harmonisation datée |
| G20 | Preuves visuelles | porte décrite dans `ENTERPRISE_QUALIFICATION_GATES.md` (blob `35ea29e2`), statut « proposed » | aucune capture produite par cet audit |

## V06 — Offline, mobile, sécurité, reprise

| Porte | Objet | États tenus | Reste |
|---|---|---|---|
| G21 | Offline | file `src/lib/offlineQueue.ts`, écrans de file et de supervision, specs e2e présentes, job `e2e` vert sur `2abeb319` | MKP-002 sans décision comptable ; relance d'un conflit sur l'appareil ; prod non prouvée |
| G22 | Applications mobiles | `android/`, `ios/`, Capacitor `^8.6.0` | aucun essai appareil. La CI Node 20 ne satisfait pas le moteur `@capacitor/cli` `>=22` (log #347) |
| G23 | Sécurité multi-tenant | garde de diff `scripts/check_tenant_rpc_guard.py` ; durcissements de vente de novembre 2026 | le corpus déjà fusionné n'est pas rebalayé ; schéma hébergé non lu |
| G24 | Sauvegarde et restauration | replay synthétique dans `ci.yml` ; `RESTORE_DRILL_MKP005.md` | aucun RTO/RPO réel. Le journal SHA de MKP-006 est vide |

## V07 — Intelligence et paiements

| Porte | Objet | États tenus | Reste |
|---|---|---|---|
| G25 | Intelligence commerciale | rien de cette porte sur l'arbre lu | #358 (`feature/mkp-g25-commercial-alerts`, HEAD `8385cc7e`) ajoute des alertes déterministes. Ce n'est pas un export CSV. Non fusionné. Le corps annonce 13 tests passés sur cette branche : ce résultat n'a pas été relancé ici |
| G26 | Passerelle IA DSIG | `supabase/functions/ai-assistant-chat/index.ts` (blob `b8534f47`) : JWT, `check_feature_access`, rate limit, Groq | aucune passerelle nommée DSIG dans l'arbre. #358 décrit une URL optionnelle de récit, non fusionnée. Compte payant non qualifié |
| G27 | Mobile Money | enum et référence saisie à la main (`20260731020000`) | pas de connecteur signé |
| G28 | Kora Finance | — | aucune occurrence de Kora dans le dépôt au SHA lu |

## V08 — Marché et qualification

| Porte | Objet | États tenus | Reste |
|---|---|---|---|
| G29 | Landing | `src/pages/Index.tsx` et composants landing ; #345 et #350 fusionnés | pas de revue visuelle enregistrée (G20) |
| G30 | Offres | `Pricing.tsx`, `Billing.tsx`, prix 39,90 / 99,90 dans `20260705010000` | commentaire en euros, défaut SQL `USD`, affichage GNF. NO-GO commercial du 30 nov. 2026 non levé |
| G31 | Expansion Afrique | `docs/strategy/AFRICA_EXPANSION.md` | pas de modèle fiscal, pas de langues nationales. i18n fr/en seulement |
| G32 | Qualification finale | document de portes proposé | aucune ligne PASS. Le score 56/100 ne l'ouvre pas |

Cet audit ne développe aucune de ces portes dans le code. Il réserve seulement `docs/programme-enterprise/**`.
