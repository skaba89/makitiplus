# G20 — preuve visuelle

Captures Playwright Chromium du 11 décembre 2026 (heure de Paris), sur `ce953bfb2f43197193d041a8c22e87596f1a755c` (`origin/main`, après le merge de #347). Hauteur de fenêtre 900 px. Aucune donnée du magasin pilote : Supabase est intercepté, sur le modèle de `e2e/fixtures/admin-ui.ts`, avec le catalogue synthétique « Boutique Fixture G20 » (devise GNF).

Le défilement horizontal du document (`scrollWidth` − `clientWidth`) est **0** sur les 30 écrans de route. Les défauts ci-dessous sont des débordements peints, des zones qui défilent à l’intérieur d’une carte, ou du texte trop étroit.

## Écrans capturés

Routes : `/auth`, `/dashboard`, `/dashboard/pos`, `/dashboard/products`, `/dashboard/customers`.
Largeurs : 320, 390, 768, 1024, 1440, 1920.

Fichiers : `docs/qualification/ux/g20-<route>-<largeur>.png`, plus `*-full.png` quand la page dépasse la fenêtre. Les vues `*-full.png` répètent la barre fixe du bas dans le défilement ; la vue sans suffixe est le premier écran.

Vues en plus : menu clavier 320, formulaires produit (320 et 1024) et client (320), panier et paiement caisse (320 et 1024), grille caisse 320, focus login 390.

## Ce qui casse

- **Pastille du panier à 320.** Après ajout du riz à 1 250 000 000 GNF, le montant en `whitespace-nowrap` va jusqu’à x = 339 (19 px hors de la fenêtre) et passe sur le bouton Ajouter. `g20-pos-cart-320.png`. Le document ne défile pas pour autant.
- **Colonne Nom des clients.** Largeur mesurée de la cellule : 76 px à 320, 131 à 390, 198 à 768, 174 à 1024, 484 à 1440, 790 à 1920. Avec `overflow-wrap: anywhere`, le nom long se coupe presque lettre par lettre. À 320 la barre du bas masque la suite de la ligne. Le crédit 875 000 000 GNF reste lisible dans la carte du haut.
- **Tableaux du tableau de bord.** Un conteneur `overflow-auto` défile horizontalement de 68 à 459 px à 320, encore 377 px à 1024, et plus à partir de 1440.
- **Filtre catégorie produits.** La puce « Alimentation sèche et produits de première nécessité (0) » mesure 442 px et sort à x = 454 en 320 et 390. La rangée défile de 146 px (320) et 76 px (390). Le libellé visible est tronqué. Le filtre « Tous les stocks » et le bouton « Réinitialiser » (#347) tiennent en colonne à 320, sans débordement de document.
- **Recherche.** À 320 le placeholder caisse s’arrête à « Rechercher un » et celui des clients à « téléphor ».
- **Toast de connexion.** Il couvre le sous-titre à 320. À 768 sa boîte est mesurée au-delà du bord droit (jusqu’à x = 976).
- **Paiement, tuile « À crédit ».** Dans `g20-pos-modal-1024.png` la tuile est coupée en bas de la grille des modes. Le montant 1 250 000 000 GNF tient dans le dialogue à 320 et à 1024. Échap ferme les deux. Le focus des six tabulations suivantes reste dans le dialogue.
- **Contraste calculé** (couleurs `computed`, formule WCAG). Seuil AA : 4,5 pour le texte courant, 3 pour le texte grand (au moins 24 px, ou 18,7 px en gras).
  - Rang « 1 » du top produits : `#f59e0b` sur `#ffffff`, 14 px, graisse 700, ratio **2,15** (échec).
  - Bénéfice « +1 225 185 000 GNF » : `#16a34a` sur `#ffffff`, 20 px, graisse 700, ratio **3,30** (passe, texte grand).
  - Bouton « Se connecter » et lien actif « Tableau de bord » : `#ffffff` sur `#047752`, ratio **5,58** (passe).
  - Titres `#102d27` sur `#f6f9f7` : environ **13,9** (passe). Crédit clients `#bd1f1f` sur `#ffffff` : **6,21** (passe).
  - Des paires à **1,04** (`#f0f5f2` sur `#f6f9f7`) viennent des libellés du menu latéral fermé. Le lien actif peint, lui, est à 5,58. L’échec retenu à l’écran est le rang ambre.

## Clavier

- Login 390 : Tab traverse Connexion, le panneau, l’email, le mot de passe, puis « Se connecter ». Anneau `solid` 2 px ou 3 px, dans la fenêtre. Le tab suivant sort sur `body`, puis revient à l’onglet.
- Menu 320 : Entrée sur « Ouvrir le menu » affiche « Point de vente ».
- « Nouveau produit » (320 et 1024) et « Nouveau client » (320) : le focus entre dans le dialogue, y reste sur six Tab, Échap ferme.
- Caisse 1024 : le bouton visible s’appelle « Ajouter » plus le nom complet du produit. Les boutons dont le nom accessible est seulement « Ajouter » sont masqués (container query 720 px). Une première tentative de clic sur ce nom court a expiré ; la passe suivante, sur le bouton visible, a ouvert le paiement.

## Hors périmètre

Ce dossier est la seule modification : captures et cette note. Le POST `device_offline_queue_snapshots` a reçu 403 du fixture ; les écrans se sont quand même affichés.
