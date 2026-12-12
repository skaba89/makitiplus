# Couverture fonctionnelle · 12 décembre 2026

Les 24 tickets GitHub ont été lus individuellement le 12 décembre. Seul #81 était fermé. Le statut du ticket ne mesure pas la qualification. Les lignes historiques ci-dessous décrivent la référence du 11 décembre.

| Ticket | GitHub | État observé | Suite |
|---|---|---|---|
| MKP-001 | [#81](https://github.com/skaba89/makitiplus/issues/81) | fermé | G21 rejeu |
| MKP-002 | [#82](https://github.com/skaba89/makitiplus/issues/82) | ouvert | G21 arbitrage |
| MKP-003 | [#83](https://github.com/skaba89/makitiplus/issues/83) | ouvert | G13 crédit |
| MKP-004 | [#84](https://github.com/skaba89/makitiplus/issues/84) | ouvert | G02 #367 |
| MKP-005 | [#85](https://github.com/skaba89/makitiplus/issues/85) | ouvert | G24 restauration |
| MKP-006 | [#86](https://github.com/skaba89/makitiplus/issues/86) | ouvert | G24 alignement |
| MKP-007 | [#87](https://github.com/skaba89/makitiplus/issues/87) | ouvert | G23 garde SQL |
| MKP-008 | [#88](https://github.com/skaba89/makitiplus/issues/88) | ouvert | G06 bascule interdite |
| MKP-009 | [#89](https://github.com/skaba89/makitiplus/issues/89) | ouvert | G08 #363 |
| MKP-010 | [#90](https://github.com/skaba89/makitiplus/issues/90) | ouvert | G09 comptage |
| MKP-011 | [#91](https://github.com/skaba89/makitiplus/issues/91) | ouvert | G14 #359 |
| MKP-012 | [#92](https://github.com/skaba89/makitiplus/issues/92) | ouvert | G10 #366 |
| MKP-013 | [#93](https://github.com/skaba89/makitiplus/issues/93) | ouvert | G15 #362 |
| MKP-014 | [#94](https://github.com/skaba89/makitiplus/issues/94) | ouvert | G13 #364 |
| MKP-015 | [#95](https://github.com/skaba89/makitiplus/issues/95) | ouvert | G12 conversions |
| MKP-016 | [#96](https://github.com/skaba89/makitiplus/issues/96) | ouvert | G27 fournisseur |
| MKP-017 | [#97](https://github.com/skaba89/makitiplus/issues/97) | ouvert | G30 offres |
| MKP-018 | [#98](https://github.com/skaba89/makitiplus/issues/98) | ouvert | Catalogue WhatsApp à arbitrer |
| MKP-019 | [#99](https://github.com/skaba89/makitiplus/issues/99) | ouvert | G31 réversibilité |
| MKP-020 | [#100](https://github.com/skaba89/makitiplus/issues/100) | ouvert | G31 validation métier |
| MKP-021 | [#101](https://github.com/skaba89/makitiplus/issues/101) | ouvert | G26 quotas |
| MKP-022 | [#102](https://github.com/skaba89/makitiplus/issues/102) | ouvert | G31 fiscalité |
| MKP-023 | [#103](https://github.com/skaba89/makitiplus/issues/103) | ouvert | G28 contrat privé, API publique distincte |
| MKP-024 | [#104](https://github.com/skaba89/makitiplus/issues/104) | ouvert | Étude linguistique à réaliser |

---

## Archive du 11 décembre 2026

Les constats qui suivent décrivent la référence antérieure.

# Couverture fonctionnelle

Arbre `2abeb319050fd9a8ee3be5ac539526ccfe9019c0`. « Présent » signifie qu'une page, une RPC ou une function a été lue. Cela ne veut pas dire qualifié en magasin.

## Présent sur `main`

| Domaine | Ancrage |
|---|---|
| Auth et rôles | `src/pages/Auth.tsx`, `Users.tsx`, `SellerActivity.tsx` (rôles `super_admin`, `admin`, `manager`, `vendeur`, `comptable`) |
| Organisations et magasins | `Stores.tsx`, `OrganizationManagement.tsx`, `Onboarding.tsx` |
| Caisse | `POS.tsx`, `src/hooks/useOfflineSale.ts` (`create_sale_with_limit` ou `create_credit_sale_atomic`) |
| Catalogue | `Products.tsx`, `Categories.tsx`, import produits |
| Achats | `PurchaseOrders.tsx`, RPC `receive_purchase_order` (plusieurs versions historiques, la dernière effective n'a pas été rejouée ici hors CI) |
| Stock mouvements | pages et hooks stock ; pas de session d'inventaire |
| Clients et crédit | `Customers.tsx` ; migration `20261103160000` |
| Dépenses | `Expenses.tsx` |
| Fournisseurs | `Suppliers.tsx` |
| Rapports et clôture | `Reports.tsx`, `CashClosing.tsx` |
| Offline | `src/lib/offlineQueue.ts`, `OfflineSalesQueue.tsx`, `OfflineQueueSupervision.tsx`, `SyncConflicts.tsx`, `OfflineFallback.tsx` |
| Facturation SaaS | `Billing.tsx`, `Pricing.tsx`, functions Stripe |
| Assistant | `AIAssistant.tsx`, `supabase/functions/ai-assistant-chat/` |
| i18n | `src/i18n/locales/{fr,en}/` — 12 domaines × 2 langues |
| Mobile coquille | `android/`, `ios/`, Capacitor 8 dans `package.json` |
| Diagnostic | `Diagnostic.tsx` (contenu prod non comparé à un SHA servi) |

Invalidation React Query observée : `src/contexts/StoreContext.tsx` (produits, ventes, dépenses, dashboard, clients, mouvements, catégories), `useOfflineSale.ts` (produits, ventes), `useOfflineMutation.ts`. Pas de preuve que chaque mutation métier invalide toutes les vues qui la lisent.

## Partiel

| Domaine | Ce qui existe | Ce qui manque pour le critère backlog |
|---|---|---|
| Conflit de stock offline | quarantaine locale, pas de retry aveugle | politique comptable et trace `stock_movements` |
| Coût | snapshot `cost_price` à la vente dans les durcissements 2026-11-21/22 | moyenne pondérée à la réception |
| Retour | `src/lib/returnRefundPreview.ts` | écriture stock, caisse, audit |
| Inventaire | `src/lib/inventoryVariance.ts` | session |
| Balance âgée | `src/lib/creditAging.ts` | écran et plafond |
| Gros | dialogue d'estimation dans la liste produits | prix par niveau au POS |
| Mobile money | enum + référence manuelle | connecteur |
| Tarifs | conversion d'affichage, défaut GNF | montant source en GNF |
| Fidélité | colonne de plan et table citée par un test RLS | POS |
| Transfert | tables et types | écran |
| IA | function avec garde de plan | coût et qualification |
| Export | CSV file offline, export produits | archive d'organisation (MKP-019). Ce n'est pas la porte G25 : G25 est l'intelligence commerciale, PR #358 |

## Absent

Connecteur Orange Money / MTN agrégé, journal SYSCOHADA, vitrine publique, clés API publiques, modèle fiscal multi-pays, langues nationales, PIN vendeur.

## Tests automatisés associés (présence, pas un rerun)

22 specs : `auth`, `cash-closing`, `categories`, `customers`, `dashboard`, `expenses`, `landing-viewport`, `offline-cycle`, `offline`, `offline-supervision`, `pilot-critical`, `pos`, `post-deployment-audit`, `products`, `reports`, `sales-store-scope`, `seller-activity`, `settings`, `staging-real-flow`, `stock-and-purchase-orders`, `suppliers`, `users`.

Le job `e2e` du SHA de baseline est vert. Le nombre de cas Playwright n'a pas été compté. Plusieurs tests unitaires sont des contrats sur le source (`expect(src).toContain(...)`), notamment `atomicCreditSale.test.ts` et `a11yLintHardening.test.ts`.
