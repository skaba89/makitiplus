# Guide Vendeur — Ventes hors ligne (mon appareil)

## Vue d'ensemble

Quand Internet tombe, **vous continuez à vendre**. MakitiPlus garde chaque
vente en sécurité sur votre appareil, puis la transmet au serveur dès que la
connexion revient. Vous n'avez rien à gérer de spécial : ce guide vous dit
juste où voir l'état de votre file, quand relancer, et la règle d'or qui
protège vos ventes.

Deux écrans coexistent :
1. **Ventes hors ligne de cet appareil** (menu « Ventes offline ») : la file
   locale de **votre** appareil — c'est là que vous travaillez.
2. **Supervision offline** (menu « Supervision offline », rôles de gestion) :
   la vue consolidée de tous les appareils, pour votre manager. Vous ne la
   pilotez pas ; elle vous aide seulement à savoir si votre magasin est
   visible côté serveur.

## Vendre hors ligne, pas à pas

1. Vendez normalement dans le **Point de vente** : tant que la connexion est
   coupée, la vente est enregistrée en local et apparaît comme **en attente**
   dans « Ventes hors ligne de cet appareil ».
2. Dès qu'une vente est en attente, un bandeau d'avertissement s'affiche avec
   la règle la plus importante du module : **ne videz jamais les données du
   site tant qu'une vente est en attente** — la vente vit dans le stockage
   local de votre navigateur.
3. Quand la connexion revient, appuyez sur **« Tout synchroniser »** : les
   ventes en attente partent vers le serveur, une par une, avec leur contrôle
   de stock. L'appareil publie aussi son état toutes les 30 secondes dès
   qu'il est en ligne : votre manager voit alors votre file sur la vue
   consolidée.
4. Une vente synchronisée disparaît de la file en attente ; elle devient une
   vente comme les autres, avec son reçu et son impact stock.

## Conflits de stock : ce qui se passe et ce qu'il faut faire

Si un produit a été vendu ou ajusté ailleurs pendant votre coupure (un autre
appareil, le manager), la relance peut rencontrer un **conflit de stock** :
le serveur refuse de vendre plus que le stock réel. Rien n'est perdu :

1. La vente concernée reste en attente et l'écran de **conflits de
   synchronisation** vous montre le désaccord (quantité vendue vs stock
   disponible au serveur).
2. Vous arbitrez **sur votre appareil** : réduire la quantité vendue, proposer
   un produit de remplacement, ou annuler la ligne concernée avec l'accord du
   client. C'est vous qui avez vu le client : l'arbitrage se fait chez vous,
   pas depuis un autre appareil — c'est une protection volontaire.
3. Après arbitrage, relancez la vente ; elle passe alors normalement.

## Les trois règles d'or

1. **Jamais de vidage du navigateur** tant qu'une vente est en attente
   (bandeau d'avertissement de l'écran). Si votre appareil doit être
   réinitialisé, appelez le manager d'abord : une relance réussie vaut mieux
   qu'une vente perdue.
2. **Relancez sur votre propre appareil** : la vue consolidée du manager est
   en lecture seule — personne ne relance vos ventes à votre place, pour
   éviter qu'un arbitrage se fasse sans voir le client.
3. **Dites au manager quand vous êtes de retour en ligne** : votre appareil
   republie toutes les 30 secondes ; si le manager voit votre magasin « muet »
   sur la supervision, c'est qu'aucun appareil de la boutique n'a publié
   récemment — un appareil ouvert suffit à réveiller la ligne du magasin.

## Questions fréquentes

**Ai-je le droit de fermer l'onglet MakitiPlus si une vente est en attente ?**
Le plus sûr est non. Le stockage local survit à la fermeture d'un onglet, mais
la relance n'est possible que depuis l'appareil concerné et l'écran ouvert —
gardez l'onglet actif tant que la file n'est pas vide.

**Mes ventes hors ligne comptent-elles dans les rapports du jour ?**
Elles le deviennent dès la synchronisation : au serveur, elles portent leur
heure réelle de vente. Avant la relance, elles sont uniquement sur votre
appareil — c'est pourquoi le manager suit la vue consolidée pendant les
coupures.

**Pourquoi ma vente attend-elle alors que le Wi-Fi est revenu ?**
La relance est séquentielle et contrôlée (une vente à la fois, avec le
contrat de stock). Une vente en conflit s'arrête et attend votre arbitrage :
ouvrez « Ventes hors ligne de cet appareil » puis l'écran de conflits.
