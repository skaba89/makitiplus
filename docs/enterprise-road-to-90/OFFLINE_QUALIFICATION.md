# Qualification offline-first (R90-12)

| Scénario | Couverture actuelle | Statut |
|---|---|---|
| Vente hors ligne puis synchronisation | unitaire (fake-indexeddb) | IMPLEMENTED_NOT_VERIFIED |
| Rejeu idempotent | index unique `sales(organization_id, sale_number)` et numéro réutilisé ; preuve par regex seulement | PARTIAL |
| Conflit de stock | quarantaine, jamais de rejeu automatique (unitaire) | IMPLEMENTED_NOT_VERIFIED |
| Changement d'utilisateur ou d'organisation | rejet du rejeu (unitaire) | IMPLEMENTED_NOT_VERIFIED |
| **Changement de boutique** | **aucune garde** : `p_store_id` est rejoué tel quel | GAP |
| Session expirée | `blockedNoSession` (unitaire) | IMPLEMENTED_NOT_VERIFIED |
| Service worker actif | `offline-cycle.spec.ts` vérifie l'activation et le cache | PARTIAL |
| Coupure pendant une vente, redémarrage, reconnexion instable (e2e) | absent | MISSING |

Transferts (#407) : volontairement **non** mis en file hors ligne, car l'opération porte sur deux boutiques et le stock doit être verrouillé côté serveur.

Prochaine étape : un e2e Playwright `context.setOffline(true)` → vente → rechargement → `setOffline(false)` → vente unique côté serveur, sur la base de recette.
