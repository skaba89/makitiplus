# Fidélité client — gagner des points à chaque achat

Public : administrateur, gérant, vendeur. Ticket : MKP-011 (#91).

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

## Utiliser ses points à la caisse

### Réglage (administrateur, gérant ou comptable)

1. Menu **Relances** → carte **Fidélité au point de vente**.
2. Renseignez **Valeur d'un point utilisé en caisse (GNF)**. Exemple : `100` → 200 points = 20 000 GNF de remise.
3. Cliquez sur **Enregistrer la valeur du point**. Laisser le champ vide désactive l'utilisation des points.

### À la caisse (vendeur)

1. Dans **Finaliser la vente**, saisissez le **téléphone** du client.
2. Le cadre « points disponibles » apparaît avec le solde et la valeur d'un point.
3. Saisissez le nombre de points (ou **Max**), puis **Utiliser**. Le montant à payer baisse aussitôt.
4. Encaissez le reste normalement (espèces, Mobile Money, carte ou fractionné), puis **Confirmer la vente**.

Bon à savoir :

- **Connexion obligatoire** : le solde est vérifié et débité par le serveur au moment de la vente. Hors connexion, le cadre indique que les points ne sont pas utilisables.
- **Pas de points sur une vente à crédit.**
- La remise fidélité **ne compte pas dans le plafond de remise** du vendeur : seul le geste commercial manuel y est soumis.
- Les points sont débités **dans la même opération** que la vente : si la vente échoue (stock insuffisant…), aucun point n'est retiré. Une vente renvoyée après une coupure ne débite jamais deux fois.
- Si la valeur du point change pendant la vente, la vente est refusée avec le message « La valeur du point a changé » : rouvrez le paiement.
- Le reçu affiche « Points utilisés : 200 pts (remise 20 000) » et le nouveau solde.

---

## English summary

Admins or managers enable loyalty in **Reminders → Point-of-sale loyalty** and set the amount (GNF) that earns 1 point. A sale with a customer phone earns points once per sale number: immediately online, at synchronisation when made offline. The receipt shows the points earned and the balance. Point balances can no longer be edited directly; only recorded sales move them. To redeem points, set **Value of one point redeemed at the till (GNF)**; at the till, enter the customer phone, choose the points and confirm. Redemption needs a connection, is refused on credit sales, is outside the seller discount ceiling, and is debited in the same transaction as the sale (never twice on replay).
