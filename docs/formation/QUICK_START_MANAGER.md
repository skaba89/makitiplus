# Première semaine d'un manager — MakitiPlus

À lire avant votre première semaine en tant que manager de boutique. Ce
guide complète le guide d'onboarding vendeur (`QUICK_START_ONBOARDING.md`)
: il suppose que vous savez vendre et clôturer, et couvre ce que vous
pouvez faire en plus — supervision, rapports, approvisionnements.

## Avant le jour 1

1. Lisez le guide d'onboarding vendeur : vous devez pouvoir faire tout ce
   qu'un vendeur fait, puisque vous le formerez.
2. Lisez le guide offline manager (`OFFLINE_SUPERVISION_GUIDE_MANAGER.md`) : la
   règle d'or s'affiche à l'écran pendant les pannes — ne vider **jamais**
   les données du site tant qu'une vente est en attente.
3. Faites activer votre compte manager par le propriétaire ; un manager
   n'est pas un super administrateur et ne doit pas en être un.

## Jour 1 — Supervision et repères

1. Faites le tour de la supervision hors-ligne, des sessions de caisse et
   de l'activité des vendeurs. Les conflits de synchronisation sont
   réservés à l'administrateur : signalez-les-lui, ne les ignorez jamais.
2. Repérez les rapports : votre activité et celle de vos vendeurs y est
   déjà visible. Considérez chaque chiffre comme un engagement.
3. Demandez à l'administrateur de créer les comptes de vos vendeurs avec
   leurs rôles réels (l'écran Utilisateurs lui est réservé). Un vendeur ne
   doit pas porter un rôle manager « par commodité ».

## Jour 2 — La première clôture manager

1. Lisez le guide de clôture manager
   (`CASH_CLOSING_GUIDE_MANAGER.md`) avant la première clôture de la
   boutique : fond de caisse, écarts, confirmation.
2. Faites la clôture du jour accompagné du comptable si la boutique en a
   un ; sinon, suivez le guide pas à pas.
3. Si un écart apparaît : documentez-le, ne le « corrigez » pas. Un écart
   documenté remonte au propriétaire ; un écart effacé est une dette.

## Jour 3-4 — Produits, fournisseurs, approvisionnements

1. Créez ou mettez à jour un produit réel (nom, prix, stock initial) :
   c'est vous qui gardez le catalogue honnête.
2. Créez un fournisseur réel (bouton « Ajouter un fournisseur ») et
   rattachez-lui ses produits — le prix d'approvisionnement convenu vit
   ici, pas dans un cahier.
3. Faites une réception d'approvisionnement de bout en bout et vérifiez
   que le stock du produit a bougé dans le bon sens.

## Jour 5 — Rapports et décisions

1. Lisez les rapports de la semaine : ventes, crédits en cours, produits
   les plus vendus, activités des vendeurs.
2. Consignez une décision datée dans le journal du pilote (le modèle de
   revue hebdomadaire `docs/commercial/KPI_WEEKLY_REVIEW_TEMPLATE.md`
   organise la collecte) : une revue sans décision consignée est une
   revue non tenue.

## Qui appeler

| Situation | Qui |
| --- | --- |
| Écart de caisse ou conflit de synchronisation | Le propriétaire, avec le détail documenté |
| Compte à créer, rôle à changer | L'administrateur |
| Panne longue au retour de la connexion | Le propriétaire ; la règle d'or tient |
| Demande d'un nouveau KPI ou rapport | Le propriétaire — la définition passe d'abord par le framework |

---

*Ce guide fait partie de la série de formation (onboarding vendeur,
guides de caisse vendeur/manager/comptable, série offline). Les libellés
cités sont les libellés réels de l'application, épinglés par les contrats
de tests : si un libellé change, la CI casse jusqu'à la mise à jour des
guides dans la même modification.*
