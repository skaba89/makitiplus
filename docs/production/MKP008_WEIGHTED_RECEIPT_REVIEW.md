# MKP-008 — Candidat SQL de réception avec coût moyen pondéré

Statut : **REVUE UNIQUEMENT — NO-GO**. Aucun déploiement autorisé, aucune migration numérotée.

## Modifications proposées

Le candidat `scripts/admin/receive_purchase_order_weighted_cost_candidate.sql.example` reprend le garde de réception fournisseur existant et ne change que son traitement du produit :

- Vérification du coût `unit_cost` depuis la ligne de commande verrouillée (et jamais depuis une donnée de coût injectée dans le JSON client).
- Blocage si quantité en stock, coût actuel ou coût de réception sont inconnus, négatifs ou incohérents.
- Calcul du coût moyen pondéré et augmentation du stock dans **un seul UPDATE** de `public.products`, conservant le verrou de ligne PostgreSQL et le filtre tenant + magasin.
- Stock initial nul : utiliser le coût fournisseur de la réception.
- Les ventes déjà enregistrées restent sur leur `sale_items.cost_price` historique.

## Limites bloquantes

1. Le candidat **ne possède pas** de table d'historique durable et immuable des changements de coût. Ce manque bloque MKP-008.
2. Ce fichier **ne doit pas** être exécuté seul : il n'est autorisé ni à remplacer le flux legacy en production ni à contourner le protocole de bascule UUID.
3. La précision physique de `products.cost_price`, l'arrondi GNF, l'unité d'achat, les remises et frais de transport doivent être validés.
4. Les stocks existants négatifs ou sans coût doivent être réconciliés sans correction automatique.
5. Les rôles, les commandes de magasins distincts, les replays idempotents, les échecs à mi-transaction et les accès inter-tenant nécessitent des **tests PostgreSQL/Supabase native du vrai candidat**, pas seulement des comparaisons de code.
6. Deux réceptions en parallèle sur plusieurs produits nécessitent une stratégie de verrouillage/détection des deadlocks.
7. La démonstration du maintien des files PWA anciennes, du backup/restore et de l'alignement production est indépendante de la validation du coût moyen.

## Validation contenue dans cette PR

Le test `src/test/mkp008WeightedReceiptCandidate.test.ts` protège les règles de conservation du garde d'origine par comparaison de sections, et vérifie que le prix fournisseur vient de `purchase_order_items.unit_cost`. **Il ne prouve pas l'exécution du SQL**.

## Critères avant fusion de l'implémentation

- Implémenter un historique de coûts auditable tenant + magasin + produit + commande + UUID + quantité + coût précédent/nouveau, au même niveau transactionnel que la réception.
- Tester le candidat dans un savepoint sur une instance native jetable, avec erreurs attendues et contrôle de rollback.
- Confirmer que la signature publique legacy n'est pas réactivée.
- Valider le plan de bascule, la recette PWA, les sauvegardes et les arbitrages financiers.
- Accord explicite du propriétaire avant toute activation en environnement réel.

Voir le ticket #88, les PR #196–201 et `docs/production/PO_RECEIPT_GO_NO_GO_2026-11-28.md`.
