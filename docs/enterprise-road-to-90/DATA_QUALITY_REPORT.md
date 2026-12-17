# Rapport de qualité des données

**Non mesuré sur des données réelles.** Aucun accès à la base hébergée pendant cette session.

Contrôles prêts à brancher sur le harnais de rejeu (proposition) :
| Règle | Requête de contrôle |
|---|---|
| Unicité des numéros de vente | `sales_org_sale_number_unique` (index existant, vérifié au rejeu) |
| Cohérence des lignes | `sum(sale_items.total)` = `sales.total_amount` - remise, par vente |
| Complétude du coût | part des `sale_items.cost_price IS NULL` (déjà comptée par `get_dashboard_operating_inputs`) |
| Isolation | aucune ligne enfant dont l'`organization_id` diffère de celui du parent |
| Stock | `products.stock_quantity` = dernier `stock_movements.new_quantity` |

Ces contrôles doivent être exécutés en lecture seule sur une **copie** de production avant toute conclusion.
