# Fidélité client — gagner des points à chaque achat

Public : administrateur, gérant, vendeur. Ticket : MKP-011 (#91), partie 1.

## Activer la fidélité (administrateur ou gérant)

1. Menu **Relances** → carte **Fidélité au point de vente**.
2. Cochez **Activer les points**.
3. Renseignez **Montant dépensé (GNF) pour gagner 1 point**. Exemple : `1000` = 1 point pour 1 000 GNF ; un achat de 85 000 GNF donne 85 points.
4. Cliquez sur **Enregistrer la fidélité**.

## À la caisse (vendeur)

- Saisissez le **téléphone du client** dans la vente : sans téléphone, pas de points.
- Le client doit être enregistré une seule fois avec ce numéro dans **Clients**.
- Vente en ligne : les points sont crédités tout de suite et le reçu affiche
  `Fidélité : +85 pts · solde 1 250 pts` (impression, PDF et WhatsApp).
- Vente hors connexion : les points sont crédités **à la synchronisation**, quand la vente arrive sur le serveur.
- Une même vente ne donne ses points **qu'une seule fois**, même si elle est renvoyée plusieurs fois.

## Sécurité

- Personne, même un administrateur, ne peut modifier un solde de points à la main : les points ne bougent que par une vente enregistrée.
- Les récompenses ne peuvent être créées ou modifiées que par un administrateur ou un gérant.

## Ce qui arrive ensuite

L'utilisation des points en remise à la caisse fera l'objet d'une seconde livraison (MKP-011, partie 2).

---

## English summary

Admins or managers enable loyalty in **Reminders → Point-of-sale loyalty** and set the amount (GNF) that earns 1 point. A sale with a customer phone earns points once per sale number: immediately online, at synchronisation when made offline. The receipt shows the points earned and the balance. Point balances can no longer be edited directly; only recorded sales move them. Redeeming points at the till is part 2.
