# Bienvenue chez MakitiPlus — Première semaine d'un vendeur

À lire avant votre premier jour de caisse. Ce guide vous fait passer de
« jamais ouvert l'application » à « autonome sur la caisse » en une
semaine. Il ne remplace pas les guides métier : il vous dit dans quel
ordre les lire et ce qu'il faut savoir faire à la fin de chaque étape.

## Jour 1 — Connexion et repères

1. Ouvrez l'application et connectez-vous avec le compte créé par votre
   manager (l'écran d'accueil affiche « Bienvenue » et la présentation du
   produit : *Système de caisse moderne pour l'Afrique*).
2. Vérifiez la langue de l'interface : tout doit être en français. Si un
   libellé apparaît en anglais, ce n'est pas une panne — l'application est
   bilingue et la parité des deux langues est vérifiée automatiquement à
   chaque modification du code.
3. Faites le tour de la navigation : Tableau de bord, Caisse (POS),
   Produits, Clients, Fournisseurs, Rapports. À ce stade, ne touchez à
   rien : la première semaine est en observation avant la première vente.
4. Gardez l'application ouverte sur la caisse pendant les heures d'ouverture.

**À la fin du jour 1, vous devez savoir** : vous connecter, retrouver
chaque écran depuis la navigation, et savoir où est la caisse.

## Jour 2 — Première vente accompagnée

1. Sur la caisse, cherchez un produit (la recherche filtre la liste),
   ajoutez-le au panier, ajustez la quantité.
2. Ouvrez le dialogue de paiement **avec votre manager à côté** : la
   première vente est accompagnée, jamais solitaire.
3. Terminez la vente et vérifiez le reçu.
4. Refaites une vente seule, sur un article de faible valeur, avec la
   validation du manager.

**À la fin du jour 2, vous devez savoir** : vendre sans aide, du panier
au reçu.

## Jour 3 — Clients et crédits

1. Créez un client réel de la boutique : écran **Clients**, bouton
   « Ajouter un client » — nom, téléphone, la ville suffit pour démarrer.
2. Vendre à ce client avec un crédit : la vente passe, le crédit apparaît
   dans les encours du client immédiatement.
3. Remettre une partie du crédit : le solde se met à jour.

**À la fin du jour 3, vous devez savoir** : créer un client, vendre à
crédit, encaisser une remise.

## Jour 4 — La fin de journée : la clôture de caisse

1. Lisez le guide `CASH_CLOSING_GUIDE_VENDEUR.md` **avant** votre première
   clôture : il détaille « Ouvrir la caisse », le fond de caisse initial,
   et la clôture du soir.
2. Faites votre première clôture accompagnée : comptage, écarts,
   confirmation.
3. Si un écart apparaît : ne modifiez rien, appelez le manager. Un écart
   se documente, il ne se « corrige » pas.

**À la fin du jour 4, vous devez savoir** : ouvrir, tenir et clôturer
votre session de caisse, et quand appeler.

## Jour 5 — Quand la connexion tombe

1. Lisez le guide `OFFLINE_SALES_GUIDE_VENDEUR.md` : pendant une panne,
   vous continuez de vendre, tout est stocké sur l'appareil.
2. La règle d'or s'affiche elle-même à l'écran : ne vider **jamais** les
   données du site tant qu'une vente est en attente.
3. Au retour de la connexion, laissez la synchronisation finir : ne
   fermez pas l'onglet pendant la remontée.

**À la fin du jour 5, vous devez savoir** : vendre hors ligne et ne rien
détruire.

## La semaine suivante

- Produits : un vendeur ne crée pas de produit sans instruction du
  manager — mais vous devez savoir chercher un produit et lire son stock.
- Fournisseurs et approvisionnements : écran **Fournisseurs** (bouton
  « Ajouter un fournisseur ») — réservé au manager ; vous savez où il est
  et à quoi il sert.
- Rapports : votre propre activité est visible dans les rapports —
  considérez chaque chiffre comme un engagement envers la boutique.

## Qui appeler

| Situation | Qui |
| --- | --- |
| Écart de caisse, doute sur une vente | Le manager, immédiatement |
| Connexion coupée plus de quelques minutes | Rien à faire — continuez à vendre |
| File d'attente qui augmente au retour de la connexion | Le manager |
| Conflit affiché dans la supervision | Le manager — ne le retentez pas |

---

*Ce guide fait partie de la série de formation (caisse : vendeur, manager,
comptable ; offline : manager, vendeur, comptable). Les libellés cités ici
sont les libellés réels de l'application, épinglés par les contrats de
tests : si un libellé change, la CI casse jusqu'à la mise à jour des
guides dans la même modification.*
