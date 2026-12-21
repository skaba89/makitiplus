# Récupérer toutes vos données

Vos données vous appartiennent. À tout moment, un administrateur peut télécharger l’ensemble des données de son organisation, par exemple pour les archiver, les confier à un comptable ou changer de logiciel.

## Comment faire

1. Connectez-vous avec un compte **administrateur**. Les autres rôles ne voient pas cette fonction.
2. Ouvrez **Paramètres**, onglet **Général**, puis descendez jusqu’à la carte **Mes données**.
3. Cliquez sur **Exporter toutes mes données**. Une barre indique l’avancement, table par table.
4. Le navigateur enregistre un fichier `makitiplus-export-AAAA-MM-JJ.zip`.

Gardez l’écran ouvert pendant l’export. Il faut une connexion Internet : l’export lit les données enregistrées sur le serveur, pas celles de la file hors ligne encore à synchroniser. Avec beaucoup de ventes (100 000 et plus), comptez quelques minutes.

## Ce que contient l’archive

Un fichier CSV par type de données, plus un `LISEZMOI.txt` qui donne la date de l’export et le nombre de lignes de chaque fichier :

| Fichier | Contenu |
| --- | --- |
| `produits.csv` | Produits de tous vos magasins, avec prix, coût et stock |
| `clients.csv` | Clients, plafonds et délais de crédit |
| `dettes.csv` | Dettes et remboursements des clients |
| `ventes.csv` | En-têtes des ventes (numéro, client, totaux, mode de paiement) |
| `lignes_ventes.csv` | Articles vendus, ligne par ligne |
| `paiements_ventes.csv` | Paiements de chaque vente (paiements fractionnés compris) |
| `depenses.csv` | Dépenses |
| `fournisseurs.csv` | Fournisseurs |
| `categories.csv` | Catégories de produits |
| `magasins.csv` | Magasins de l’organisation |

Les colonnes qui finissent par `_id` relient les fichiers : `lignes_ventes.sale_id` correspond à `ventes.id`, `ventes.customer_id` à `clients.id`, etc. Les montants sont tels qu’enregistrés, dans la devise de vos magasins.

## Ouvrir les fichiers

Excel et LibreOffice ouvrent directement les fichiers (UTF-8, séparateur virgule, accents conservés). Importez les codes-barres et les numéros de téléphone comme **texte**. Une cellule qui commence par une apostrophe (`'`) contenait un signe `=`, `+`, `-` ou `@` en tête : l’apostrophe empêche le tableur de l’exécuter comme une formule.

## Sécurité

- Seules les données de **votre** organisation sont exportées.
- Chaque export est inscrit dans l’**historique d’audit** (Utilisateurs → Historique d’audit) : qui, quand, et combien de lignes.
- L’archive contient les coordonnées de vos clients : rangez-la en lieu sûr et ne l’envoyez pas par une messagerie publique.

---

# Getting all your data back

An administrator can download every record of the organisation at any time: **Settings → General → My data → Export all my data**. The ZIP archive holds one UTF-8 CSV per table (products, customers, debts, sales, sale lines, sale payments, expenses, suppliers, categories, stores) and a `LISEZMOI.txt` with the export date and row counts. Only your organisation’s data is exported, and every export is recorded in the audit history. Keep the archive safe: it contains your customers’ contact details.
