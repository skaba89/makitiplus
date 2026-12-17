# Audit sécurité — 17/12/2026 (R90-18)

Périmètre : 178 migrations numérotées (état final de chaque fonction), schéma initial `supabase/00000_initial_schema.sql`, 14 edge functions, workflows CI. Lecture seule, puis correctifs dans la PR #404, prouvés sur PostgreSQL 16 réel.

## Constats et état
| Sév. | Constat | Preuve | État |
|---|---|---|---|
| Critique | Un propriétaire d'organisation **sans rôle admin** était traité comme `super_admin` (portée plateforme) dans `_shared/orgScope.ts`. Conséquences : liste et export de tous les utilisateurs, création d'admins dans d'autres organisations. Un cumul admin + super_admin faisait aussi échouer `maybeSingle()` et retombait dans cette branche. | `orgScope.ts:66-86` (avant) | **Corrigé dans #404** : `adminScope.ts` pur, 5 tests Vitest |
| Critique | `decrement_stock(uuid,int)` : SECURITY DEFINER, accordée à `authenticated`, UPDATE de `products` par id sans contrôle d'organisation | `20260701020000:268-290` | **Corrigé dans #404** : REVOKE ; sonde réelle (42501, stock inchangé) |
| Haute | `earn_loyalty_points` (montant fourni par le client) et `redeem_loyalty_points` (points négatifs acceptés) | `20260702180000:146-260` | **Corrigé dans #404** : REVOKE |
| Haute | 27 fonctions SECURITY DEFINER sans `search_path` | catalogue | **Corrigé dans #404** : garde permanente dans la sonde CI |
| Moyenne | Jeton de réinitialisation utilisable deux fois en cas de requêtes concurrentes | `redeem-reset-token/index.ts:95-105` | **Corrigé dans #404** : réservation atomique avant le changement de mot de passe |
| Moyenne | `user_activity_logs` : `organization_id` forgeable par le client | politique `20260706060000:74-77` | **Corrigé dans #404** : sonde réelle (42501) |
| Moyenne | Historique de l'assistant IA : un client pouvait injecter un rôle `system` | `ai-assistant-chat` | **Corrigé dans #406** |
| Moyenne | 10 tables avec RLS activé mais **non forcé** | `20261211230100`, `20261212020000` | Ouvert : FORCE pourrait casser les fonctions DEFINER qui y écrivent, à mesurer d'abord |
| Moyenne | Aucun `ALTER DEFAULT PRIVILEGES` : les fonctions non révoquées gardent EXECUTE pour PUBLIC | toutes les migrations | Ouvert : droits de la base hébergée non lus |
| Moyenne | Vérification du PIN vendeur limitée à l'organisation, pas à la boutique | `verify_store_seller_pin` (`20261212010000`) | Ouvert : décision fonctionnelle requise |
| Faible | `admin_exists()` accessible à anon ; `get_organization_id_of_user(uuid)` et `has_role(uuid, …)` interrogent n'importe quel utilisateur ; `generate_sale_number` compte les ventes de toutes les organisations | — | Ouvert |
| À vérifier | `crypt()` est appelé sans préfixe de schéma dans G15 avec `search_path = public`. Sur Supabase, pgcrypto est installé dans le schéma `extensions`. | `20261212010000:412,670` | **Non vérifié sur la base hébergée** : risque d'échec de la définition du PIN |

## Points solides constatés
- RLS activé sur les 59 tables (46 créées par migrations et 13 dans le schéma initial). Seuls deux `USING (true)` existent, tous deux légitimes (`plans`, `stripe_events` pour service_role).
- `stripe-webhook` : vérification HMAC-SHA256 avec tolérance de 300 s et comparaison à temps constant ; refus si le secret est absent.
- Fonctions cron protégées par `CRON_SECRET` en temps constant ; aucun secret en dur.
- Rejeu SQL réel en CI avec sondes RLS sur deux organisations (19 tables), auxquelles #404 ajoute la sonde sécurité.

## Tests de sécurité réellement exécutés
| Test | Type |
|---|---|
| `scripts/test-rls-*-real.mjs` (3 lots) | PostgreSQL réel, sessions `authenticated` sur deux organisations |
| `scripts/test-security-hardening-real.mjs` (#404) | PostgreSQL réel : catalogue et exécution |
| `src/test/adminScope.test.ts`, `chatSafety.test.ts` | Vitest, exécution de la logique |
| `check_tenant_rpc_guard.py`, `validate_sql_migrations.py`… | motifs dans le source (complément, pas une preuve) |

Non testé : les chemins d'autorisation des edge functions contre une vraie stack Supabase.
