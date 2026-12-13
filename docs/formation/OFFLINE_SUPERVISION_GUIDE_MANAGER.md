# Guide Manager / Admin — Supervision offline (tous les appareils)

## Vue d'ensemble

En tant que manager ou admin, vous avez deux écrans complémentaires sur les ventes hors ligne :

1. **Ventes offline** (menu « Ventes offline ») : la file locale **de l'appareil que vous avez sous la main** — c'est là que vous relancez les opérations et arbitrez les conflits de stock.
2. **Supervision offline** (menu « Supervision offline ») : la vue consolidée **de tous les appareils de votre organisation**, par magasin — c'est là que vous détectez qu'un appareil n'a pas synchronisé, sans être devant.

La vue consolidée est servie par le serveur : chaque appareil publie un instantané de sa file locale toutes les 30 secondes lorsqu'il est connecté, et le serveur les agrège par magasin. Vous voyez donc l'état réel déclaré par chaque appareil, même si vous n'êtes pas dans la boutique.

## Lire la vue consolidée

Sur **Supervision offline**, une ligne par magasin :

| Colonne | Signification |
| --- | --- |
| **En attente** | Nombre total d'opérations (ventes et crédits) en attente de synchronisation sur les appareils vivants du magasin |
| **Plus ancienne** | La date de la plus ancienne opération en attente — c'est le bon indicateur de « depuis combien de temps ça traîne » |
| **Appareils (24 h)** | Appareils qui ont publié dans les dernières 24 h sur le nombre d'appareils connus du magasin |
| **Dernier rapport** | Le moment du dernier instantané reçu du magasin |
| **Statut** | OK, ou les deux alertes décrites ci-dessous |

Le total global en attente est affiché au-dessus du tableau, et le bouton **CSV** exporte l'état courant (une ligne par magasin) pour votre suivi.

## Les deux alertes à connaître

- **Muet > 24 h** : le magasin n'a reçu **aucun** rapport d'appareil depuis plus de 24 h. Les données affichées sont peut-être obsolètes, et tout appareil réellement en attente dans ce magasin est invisible pour vous tant qu'un appareil ne se reconnecte pas.
- **Retard > 24 h** : le magasin publie encore, mais au moins une opération attend de se synchroniser **depuis plus de 24 h**. À ce stade, la règle du module ventes s'applique : les données restent en sécurité sur l'appareil, rien n'est perdu, mais elles ne sont pas encore confirmées sur le serveur.

Le rafraîchissement est automatique toutes les 30 secondes ; le bouton **Actualiser** force une lecture immédiate.

## Que faire quand une alerte apparaît

1. **Magasin muet** : vérifiez qu'au moins un appareil du magasin est allumé, connecté à Internet et connecté à MakitiPlus — un appareil éteint ou déconnecté ne publie pas (par conception, c'est une protection, pas une panne). Dès qu'un appareil se reconnecte et publie, la ligne du magasin redevient vivante.
2. **Opérations en retard** : rendez-vous **dans la boutique concernée**, sur l'appareil en question, puis ouvrez **Ventes offline** : c'est le seul endroit où vous pouvez relancer les opérations (avec l'arbitrage des conflits de stock). La vue consolidée est volontairement en **lecture seule** : elle ne permet pas de relancer depuis un autre appareil, pour éviter qu'un responsable n'arbitre une opération qu'il ne voit pas physiquement.
3. Rappel sécurité : sur l'appareil en attente, **ne videz jamais les données du navigateur** tant qu'une vente est en attente — c'est la même règle que sur l'écran Ventes offline.

## Questions fréquentes

**Pourquoi mon nouveau magasin n'apparaît pas ?** Un magasin apparaît dès qu'au moins un appareil de l'organisation s'y est connecté et a publié une fois. Aucun appareil connecté = aucune ligne.

**Pourquoi le chiffre « En attente » d'un magasin baisse-t-il sans intervention ?** Les appareils du magasin synchronisent en permanence dès qu'ils sont en ligne : le total reflète ce qu'ils déclarent à chaque battement de 30 s.

**Puis-je voir les appareils individuellement ?** La vue consolidée est volontairement par magasin (somme des appareils vivants). Pour le détail d'une opération précise, utilisez **Ventes offline** sur l'appareil concerné.

**Un vendeur peut-il voir cet écran ?** Non : la navigation et la route sont réservées aux rôles de gestion (manager et admin), comme l'écran Ventes offline. Les données restent de toute façon limitées à votre organisation — un manager ne voit jamais les magasins d'une autre organisation.

## Vérifier la file locale sur cet appareil

Sur **Ventes offline**, attendez la fin de la lecture. Le compteur concerne le compte et l’organisation actifs sur cet appareil. Si la lecture échoue, les anciennes lignes sont masquées et les actions d’export et de synchronisation sont indisponibles sur cet écran. **Ne videz pas les données du navigateur.** Utilisez **Actualiser**. Seule une lecture réussie permet de confirmer que la file locale est vide.

## Check the local queue on this device

On **Offline sales on this device**, wait for the queue to load. The count applies to the current account and organization on this device. If the read fails, previous rows are hidden and export and synchronization are unavailable on this screen. **Do not clear browser data.** Select **Refresh**. Only a successful read can confirm that the local queue is empty.
