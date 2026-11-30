# Audit du projet — 2026-11-30

`main` @ `76b5fe9`. Complète `CURRENT_STATE.md`. Les constats de sécurité ne sont pas publiés dans ce dépôt public.

## Vérifié par exécution
| Élément | Résultat |
|---|---|
| Rejeu des migrations sur PostgreSQL 16 | OK, avec les adaptations documentées ; 39 tables, 151 politiques, 180 fonctions dont 137 `SECURITY DEFINER` ; aucune colonne monétaire en virgule flottante |
| Vitest (Windows) | 3216 réussis, 1 échec : `noSecretsContract` compare des chemins en `/` (défaut du test sous Windows) |
| Déploiement Render | sert `76b5fe9` : fusionner dans `main` déploie le frontend |
| Site public | `/sitemap.xml` renvoie la page HTML de l'application |

## Anomalies
| # | Anomalie | Priorité | Suite |
|---|---|---|---|
| 1 | 24 écritures refusées annoncées comme réussies | P0 | #260 |
| 2 | Inventaire journalisé avec un écart de 0 ; perte surévaluée | P0 | #261 |
| 3 | Deux paiements de crédit simultanés acceptés sur le même solde | P0 | #261 |
| 4 | Création d'organisation par un nouvel inscrit refusée par un déclencheur : inscription en libre-service inopérante sur le schéma reconstruit | P0 | à traiter |
| 5 | Schéma reconstruit sans unicité de `profiles.user_id` et `user_roles.user_id`, alors que des fonctions s'appuient sur `ON CONFLICT (user_id)` | P0 | comparer à la production |
| 6 | Lectures en erreur affichées comme « 0 » ou liste vide (Dashboard, Rapports, Commandes, Ventes) | P1 | à traiter |
| 7 | `savana-flow` : lien git vers un sous-module sans `.gitmodules` | P2 | décision propriétaire |
| 8 | Zoom bloqué, sitemap absent | P2 | lot MKP-P2-003 |

## Non vérifié
Base Supabase de production, sauvegardes, Render (tableau de bord), matériel réel, appareils Android/iOS, charge, accessibilité, E2E en local (secrets uniquement en CI).
