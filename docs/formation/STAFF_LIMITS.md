# Rôles, PIN et plafonds (G15)

## Français

Chaque magasin attribue un rôle à une personne : administrateur, manager, vendeur ou comptable. Ce rôle fixe trois choses, contrôlées dans la base :

- le plafond de remise, en montant entier et en points de base (10 000 = 100 %) ;
- le droit d'annuler une vente ;
- le droit d'autoriser un remboursement.

Le PIN vendeur comporte 4 à 6 chiffres. Il est haché (bcrypt) avant d'être enregistré. L'écran ne le réaffiche pas, et les fonctions appelées par l'application ne le renvoient pas. Après cinq PIN incorrects, la caisse se bloque 15 minutes.

Une remise au-dessus du plafond est refusée au moment de l'enregistrement de la vente, même si l'écran l'avait laissée passer. Un remboursement sans le droit `can_refund` est refusé et n'écrit aucune autorisation.

Les actions sensibles (rôle, plafond, PIN défini ou vérifié, annulation, remboursement) sont écrites dans le journal du magasin. Le journal ne contient ni le PIN ni son hachage.

## English

Each store assigns a person a role: administrator, manager, seller or accountant. That role sets three limits, enforced in the database:

- the discount ceiling, as a whole amount and in basis points (10,000 = 100%);
- permission to cancel a sale;
- permission to authorize a refund.

The seller PIN is 4 to 6 digits. It is bcrypt-hashed before it is stored. The screen does not show it again, and the functions the application calls do not return it. After five wrong PINs, the register locks for 15 minutes.

A discount above the ceiling is rejected when the sale is saved, even if the screen allowed it. A refund without the `can_refund` right is rejected and writes no authorization.

Sensitive actions (role, ceiling, PIN set or verified, cancellation, refund) are written to the store audit log. The log contains neither the PIN nor its hash.
