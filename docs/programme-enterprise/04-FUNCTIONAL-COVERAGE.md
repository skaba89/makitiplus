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
