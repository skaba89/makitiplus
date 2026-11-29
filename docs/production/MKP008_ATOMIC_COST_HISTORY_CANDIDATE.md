# MKP-008 — Candidat atomique : réception UUID + coût moyen + journal

Statut : **prototype de revue, NO-GO**. Tous les fichiers SQL sont des `.sql.example` et aucune migration de production n'est ajoutée.

## Enchaînement sous une transaction Supabase jetable

1. Installer `mkp008_cost_history_schema.sql.example` (schéma de journal privé).
2. Installer `mkp008_atomic_cost_history_guard.sql.example` : fonction interne `receive_purchase_order_logged_guarded`, sans droit EXECUTE du client.
3. Installer `mkp008_atomic_cost_history_once.sql.example` : wrapper UUID, réutilisant les contrôles de rôle/tenant et le verrou de commande de l'existant. Le wrapper appelle la fonction interne en transmettant l'identifiant de réception.
4. Vérifier dans le même traitement : verrou de produit, coût précédent, calcul pondéré, mise à jour de stock et de coût, insertion du journal, compteur reçu et mouvement.
5. Exécuter les scénarios natifs sur le schéma reconstruit, puis **ROLLBACK TO SAVEPOINT** : aucune donnée synthétique ne subsiste.

## Sûreté et contraintes métier

- Le coût fournisseur provient de `purchase_order_items.unit_cost`, non du client.
- Les appels directs au garde sont refusés pour `PUBLIC`, `anon` et `authenticated` ; seul le wrapper UUID approuvé pourra le déclencher.
- Un doublon UUID identique ne produit aucun effet ; un contenu différent retourne `23505`.
- Une erreur de coût ou d'écriture du journal annule le stock, les reçus, les mouvements et la clé UUID.
- Les coûts antérieurs des ventes enregistrées ne sont pas modifiés.
- Le journal est append-only **uniquement après** les protections supplémentaires proposées dans la PR #206 ; ce candidat n'en dépend pas encore sur `main`.
- Il faut vérifier la compatibilité des autorisations du propriétaire SQL avec le RLS forcé du journal.

## Conditions de sortie obligatoires

- Tous les tests Supabase Native Snapshot, CI et Release Readiness doivent être verts.
- Réconcilier la PR #206 puis tester ensemble le trigger append-only et la fonction interne.
- Ajouter une preuve d'essais concurrents (deux connexions sur la même commande et sur plusieurs produits).
- Vérifier l'arrondi GNF et les coûts nuls, les remises, taxes et frais de réception.
- Réconcilier les données historiques avec les audits de lecture seule et la recette PWA/anciens clients.
- Restaurer réellement une sauvegarde en recette et valider la procédure de retour sûr.
- Obtenir l'approbation explicite du propriétaire avant toute migration, déploiement, bascule des RPC historiques ou fusion.

Aucun de ces fichiers ne doit être exécuté sur les projets Supabase réels. Ce test ne représente pas une validation de production.
