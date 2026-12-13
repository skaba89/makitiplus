# Lire le CSV du stock

Dans Produits, exportez le stock et ouvrez le CSV en UTF-8 avec la virgule comme séparateur. Importez la colonne Code-barres comme texte pour conserver les zéros en tête.

- Un prix d’achat ou un seuil d’alerte à zéro reste affiché comme 0. Un tiret indique une valeur absente ou un calcul indisponible.
- Avec un coût positif et un prix de vente nul, la marge unitaire est négative. Le taux reste indisponible car le prix de vente est nul.
- Avec un coût nul ou inconnu, les deux marges restent indisponibles. La valeur du stock à l’achat vaut 0 si le coût enregistré est zéro.

# Reading the stock CSV

In Products, export stock and open the CSV as UTF-8 with a comma delimiter. Import the barcode column as text to preserve leading zeroes.

- A zero purchase price or alert threshold appears as 0. A dash means a missing value or an unavailable calculation.
- With a positive cost and a zero sale price, the unit margin is negative. The percentage is unavailable because the sale price is zero.
- With a zero or unknown cost, both margins are unavailable. Stock value at cost is 0 when the recorded cost is zero.
