# MKP-008 — Audit financier préalable à la valorisation des réceptions

Date : 2026-11-28. Statut : **préflight documentaire et SQL en lecture seule**.

## Objectif

Avant toute mise à jour du prix de revient lors des réceptions fournisseurs, mesurer les anomalies de données historiques qui pourraient fausser les marges. Ce contrôle ne corrige **rien** : le stock, les prix, les ventes, les réceptions et les migrations restent inchangés.

Fichier : `scripts/admin/audit_mkp008_cost_data.sql.example`.

## Vérifications

- Stock négatif ou inconnu.
- Coût d'achat négatif ; coût inconnu alors que le stock est positif.
- Prix de commande fournisseur invalide ou absent.
- Quantités commandées et reçues incohérentes.
- Lignes sans produit, produits d'une autre organisation ou autre magasin.
- Plusieurs lignes pour le même produit dans une commande (ambiguïté de coût).
- Instantanés de coûts historiques de vente négatifs ou nuls au sens SQL (`NULL`) ; **zéro n'est pas nécessairement une erreur**.

Chaque ligne ne renvoie que : code d'anomalie, nombre d'enregistrements concernés, résultat booléen et explication. Aucune donnée client ou identifiant produit n'est exporté.

## Exécution autorisée

Se connecter **explicitement** à un environnement de recette isolé, ou employer un accès SELECT limité pour un audit de production distinctement autorisé. Ne pas copier de secrets dans la documentation ou dans la CI. Ne jamais exécuter en écriture sous un rôle superutilisateur sans nécessité.

Exemple sur une recette jetable configurée **manuellement** : `psql -X -v ON_ERROR_STOP=1 -f scripts/admin/audit_mkp008_cost_data.sql.example`. La connexion doit avoir été vérifiée indépendamment.

## Interprétation

- `affected_rows > 0` : problème **à qualifier**, pas autorisation de corriger automatiquement.
- `affected_rows = 0` sur tous les contrôles : prérequis de qualité utile, **insuffisant pour autoriser la migration**.
- Des valeurs `cost_price = 0` peuvent être légitimes (offert, produit initial sans coût identifié) ; elles nécessitent une décision métier si la marge calculée est utilisée pour la comptabilité.
- Le `cost_price` des ventes historiques (`sale_items`) doit rester inchangé.
- Le calcul du coût moyen doit s'effectuer dans la **même transaction serveur idempotente** que l'application de la réception, sous verrou et protection tenant.
- Le refus des anciennes RPC, la transition des PWA, la sauvegarde et la restauration restent des bloqueurs indépendants.

## Preuves manquantes

- Rapport de comptage réel sur recette/production autorisée (non exécuté lors de cette préparation).
- Contrôle réel du type et de la précision du champ `products.cost_price`.
- Validation du traitement des stocks négatifs, coûts nuls, différences de magasins et unités de conditionnement.
- Test d'intégration d'une réception avec recalcul, rollback et rejeu UUID.
- Accord pour l'activation après cutover fournisseur.

**NO-GO pour tout déploiement financier tant que ces validations n'existent pas.**

Voir `docs/production/MKP008_WEIGHTED_COST_CONTRACT.md`, `docs/production/PO_RECEIPT_GO_NO_GO_2026-11-28.md` et la PR #198.
