# 08 — Finance et coût (relevé partiel)

SHA `2abeb319050fd9a8ee3be5ac539526ccfe9019c0`.

- Vente : les durcissements de novembre 2026 copient `products.cost_price` vers la ligne au moment de la vente. Ce n'est pas une moyenne pondérée.
- Réception : `receive_purchase_order` existe dans plusieurs migrations (dont `20260720170000`, `20260723140000`). Aucune occurrence de formule `stock × coût + quantité × coût reçu` dans `supabase/migrations/*.sql`.
- Checklist MKP-008 (blob `209df9a6`) : rollout production non vérifié. Baseline citée par ce document : `792f3fcbebb320f8083e996e759408b3fcabac05`, antérieure à `2abeb319`.
- Clôture : `src/pages/CashClosing.tsx`, spec `e2e/cash-closing.spec.ts`, job `E2E Cash Closing` vert sur #347 et #349. Contenu métier du job non relu.
- Crédit : `create_credit_sale_atomic` sur `main`. Balance âgée non affichée.
- Prix d'abonnement : `20260705010000` fixe 39,90 et 99,90 et commente « € ». Défaut de colonne `USD`. Affichage visiteur en GNF via taux. Trois représentations coexistent.
- Rapports : `src/pages/Reports.tsx` calcule des marges à partir du coût courant ou du snapshot selon la RPC ; la cohérence avec un coût historique n'est pas qualifiée (G06, puis G07).

Non vérifié : sommes de caisse sur données réelles, écart de change, export SYSCOHADA (absent).
