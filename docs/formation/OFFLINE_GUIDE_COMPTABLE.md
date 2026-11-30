# Guide Comptable — Ventes Hors Ligne

À lire avant votre première connexion hors ligne. Ce guide complète le
guide de clôture de caisse que vous connaissez déjà : il décrit ce que le
comptable fait quand la connexion Internet tombe, ce qu'il ne doit surtout
pas faire, et comment les crédits et dépenses restent exacts pendant la
panne.

## 1. La règle d'or du comptable hors ligne

L'application reste **complètement utilisable pendant une panne** : les
ventes continuent sur la caisse, les crédits clients s'accumulent, les
dépenses se saisissent. Tout est stocké **sur l'appareil**, puis remonte
automatiquement dès que la connexion revient. Votre travail ne s'arrête
pas : il se poursuit localement, comme pour le vendeur.

La seule règle absolue, partagée avec toute l'équipe :

> **Ne jamais vider les données du site tant qu'une vente est en attente.**

Le bandeau rouge de l'écran de synchronisation l'affiche en permanence
(lorsqu'une vente est en attente) : *Never clear site data while a sale is
pending*. Vider le cache, les cookies ou les données du site pendant une
panne **détruit définitivement les ventes non synchronisées** de cet
appareil. Aucune re-saisie ne peut les récupérer.

## 2. Crédits clients pendant la panne

L'écran **Clients** reste fonctionnel : « Ajouter un client » marche hors
ligne, et chaque crédit accordé est enregistré localement avec le même
contrôle d'organisation qu'en ligne. Points d'attention :

- Consultez la table des clients pour vérifier les encours du jour : les
  montants affichés incluent les crédits de la panne (ils sont déjà dans
  la base locale).
- Les crédits accordés hors ligne portent la mention du statut de
  synchronisation : ne vous fiez pas au seul montant, vérifiez le statut
  avant de faire une remise partielle.
- Un crédit saisi hors ligne est **immédiatement** comptabilisé dans les
  encours du client dès la saisie — pas d'attente de synchronisation.

## 3. Dépenses pendant la panne

L'écran **Dépenses** (« Dépenses du mois », « Nombre ce mois ») continue
de fonctionner : saisissez chaque dépense comme d'habitude. Deux
précautions propres à la panne :

- Ne re-saisissez pas une dépense « pour être sûr » : la saisie hors ligne
  est enregistrée une fois et remontée une fois. Une double saisie
  produirait deux dépenses réelles.
- Gardez vos justificatifs papiers avec la date : la rapprochement de fin
  de panne se fait sur les dates de dépense, pas sur les dates de
  synchronisation.

## 4. La synchronisation : ce que le comptable doit savoir

L'écran « Supervision offline » (dans la navigation) donne l'état de la
file d'attente de l'appareil : ventes en attente, dépenses en attente,
dernier essai de synchronisation. Pour le comptable, trois usages :

1. **Avant de faire une remise partielle de crédit** : vérifiez que la
   file est vide (ou que le crédit concerné est bien remonté), pour ne
   pas remettre un crédit que la boutique n'a pas encore vu.
2. **Après le retour de la connexion** : « Tout synchroniser » remonte
   tout ce qui est en attente. Ne fermez pas l'onglet pendant la remontée.
3. **En cas de conflit** : si deux appareils ont touché la même donnée
   (rare, parce que chaque appareil écrit ses propres ventes), un conflit
   est signalé dans la supervision et il est **acquitté, jamais appliqué
   en silence**. Signalez tout conflit au manager — ne le déclenchez pas
   à nouveau en re-modifiant la donnée pendant qu'il est en attente.

## 5. Incidents : quand appeler le manager

Appelez le manager (et arrêtez la saisie de crédits si nécessaire) si :

- La file d'attente **augmente** au lieu de diminuer après le retour de la
  connexion pendant plus de cinq minutes.
- Un conflit est affiché dans la supervision et ne se résout pas après la
  resynchronisation.
- La liste des clients affiche des encours incohérents entre deux
  appareils de la boutique.

Dans tous les cas, **continuez de saisir** : les données locales sont la
source de vérité de l'appareil et elles remonteront. C'est l'absence de
saisie, pas la panne, qui crée les pertes.

---

*Ce guide fait partie de la série de formation offline : le guide manager
(OFFLINE_SUPERVISION_GUIDE_MANAGER.md) couvre la supervision multi-appareils
et le guide vendeur (OFFLINE_SALES_GUIDE_VENDEUR.md) couvre la vente. Les
libellés cités ici sont épinglés par les contrats de tests : si un libellé
change dans l'application, la CI casse jusqu'à la mise à jour des guides
dans la même PR.*
