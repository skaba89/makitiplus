# MKP-008 — Historique des coûts fournisseurs (revue de schéma)

**Statut : NO-GO, candidat non déployable.** Le fichier `scripts/admin/mkp008_cost_history_schema.sql.example` n'est ni une migration numérotée, ni un script à exécuter sur le Supabase réel. La mise en service du coût moyen reste interdite jusqu'au cutover UUID de réception et à la recette de bout en bout.

## Champs et traçabilité

Le candidat décrit un journal par ligne de réception, avec l'UUID de réception, la commande, sa ligne, le produit, l'organisation, la boutique, l'acteur, les quantités avant/après, le coût antérieur, le coût fournisseur et le nouveau coût moyen. Une contrainte empêche de compter un même produit deux fois sous le même UUID, une autre impose le bilan des stocks.

Les accès directs de `PUBLIC`, `anon` et `authenticated` sont révoqués. La sécurité par ligne est forcée. Il n'y a volontairement **aucune API d'écriture publique** et aucune politique d'accès permissive.

## Contrat transactionnel obligatoire, non implémenté

1. Dans la transaction du nouveau endpoint UUID, verrouiller la commande et le produit ; vérifier acteur/tenant/magasin/état de commande/quantités.
2. Contrôler l'UUID déjà présent et refuser tout rejeu dont les données métier diffèrent.
3. Relever la quantité et le coût initiaux, puis mettre à jour stock et coût en une instruction atomique.
4. Insérer le journal avec les valeurs avant/après **dans la même transaction** ; l'échec de toute étape annule tout.
5. Vérifier concurrents, annulation, replay, coûts manquants/négatifs et historique de ventes inchangé.
6. Tester la précision du `numeric`, les arrondis et le traitement des remises/frais de réception.
7. Autoriser la publication seulement avec preuve de sauvegarde restaurée, de PWA migrées et approbation explicite.

## Décisions à prendre

- La valorisation doit-elle inclure transport, taxes récupérables/non récupérables et remises ?
- Une réception de même commande peut-elle comporter plusieurs lignes du même produit ? Le candidat les interdit par UUID/produit et le garde actuel refuse les lignes de commande ambiguës.
- Précision et affichage du GNF : conserver une valeur précise au stockage pour éviter les dérives d'arrondi.
- `store_id` est nullable : valider son lien et l'éventuel futur FK avec le vrai schéma final.
- Propriétaire de la table / RLS forcée : un futur écrivain serveur doit disposer des privilèges minimaux, sans élargir les rôles des clients.
- Le caractère append-only doit être garanti par des rôles/privileges et des tests dédiés ; un propriétaire ou superutilisateur pourra toujours modifier les données.

## Étendue des tests de cette PR

`src/test/mkp008CostHistoryReview.test.ts` couvre **statiquement** les clés, quantités, coûts, contraintes et protections d'accès. Il ne démontre pas l'installation SQL, l'exactitude comptable sur les données réelles, ou une transaction atomique. Aucun flux métier n'est activé.
