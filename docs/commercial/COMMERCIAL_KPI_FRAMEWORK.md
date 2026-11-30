# Framework des indicateurs commerciaux (KPI)

> Statut : framework de mesure, prêt à exécuter. **Aucune valeur de ce
> document n'est une mesure de production** : ce sont des définitions, des
> requêtes SQL exactes (sur les colonnes réellement présentes dans les
> migrations) et des cibles *proposées* que le propriétaire valide ou ajuste
> après la première semaine de collecte. Le CURRENT_STATE (§6) reste la
> source d'autorité : il n'existe pas encore de mesures de production.

## 1. Pourquoi ce framework

L'audit (CURRENT_STATE §6) constate qu'aucun score global n'est donné parce
qu'aucune mesure reproductible n'existe : ni latence de vente, ni taux de
synchronisation offline, ni incidents, ni rétention. Ce document fixe la
définition, la requête, la cadence et la cible de chaque indicateur, pour que
la première collecte (une semaine de pilote) produise des chiffres
comparables, pas des impressions.

## 2. Indicateurs mesurables dès maintenant (requêtes exactes)

Chaque requête porte sur des colonnes réellement présentes dans le schéma
rejoué en CI (vérifiées dans `supabase/00000_initial_schema.sql` et les
migrations) et sur la vue serveur consolidée. Le scoping organisation est
assuré par la RLS ; en revanche les requêtes ci-dessous sont destinées à une
session interne (manager/admin) ou au SQL editor du projet.

### K1 — Volume et chiffre d'affaires quotidien

```sql
SELECT date_trunc('day', s.created_at) AS jour,
       count(*) AS ventes,
       sum(s.total_amount) AS ca
  FROM public.sales s
 WHERE s.created_at >= now() - interval '7 days'
 GROUP BY 1 ORDER BY 1;
```

Définition : ventes et CA par jour, toutes méthodes de paiement
(`payment_method`). Cadence : revue hebdomadaire. Cible proposée : à fixer
après la première semaine du pilote (baseline avant cible).

### K2 — Mix des moyens de paiement

```sql
SELECT s.payment_method, count(*) AS ventes, sum(s.total_amount) AS montant
  FROM public.sales s
 WHERE s.created_at >= now() - interval '7 days'
 GROUP BY 1 ORDER BY montant DESC;
```

Usage : détecter la part réelle du mobile money vs espèces, pour calibrer la
formation et la politique d'acceptation. Cadence : hebdomadaire.

### K3 — Crédit clients : encours et recouvrement

```sql
SELECT c.name,
       sum(CASE WHEN cc.type = 'credit'  THEN cc.amount ELSE 0 END) AS accorde,
       sum(CASE WHEN cc.type = 'payment' THEN cc.amount ELSE 0 END) AS recouvre
  FROM public.customer_credits cc
  JOIN public.customers c ON c.id = cc.customer_id
 WHERE cc.created_at >= now() - interval '30 days'
 GROUP BY c.name ORDER BY accorde DESC;
```

Définition : `customer_credits.amount` avec `type IN ('credit','payment')`
(schéma vérifié). Usage : suivre l'encours du mois et la discipline de
remboursement avant d'élargir le plafond de crédit d'un client. Cadence :
hebdomadaire pendant le pilote.

### K4 — Santé de la synchronisation offline (déjà consolidée côté serveur)

```sql
SELECT store_id, devices_known, devices_reporting_24h,
       pending_mutations_total, oldest_pending_mutation_at, last_report_at
  FROM public.offline_queue_supervision;
```

Définition : la vue consolidée MKP-004 (RLS, écran Supervision offline).
Interprétation : un magasin « muet » depuis plus de 24 h (vu par
`last_report_at`) est un KPI d'exploitation à traiter le jour même ; le
taux hebdomadaire de magasins muets > 24 h est l'indicateur de fiabilité
terrain. Cadence : quotidienne pendant le pilote (écran), hebdomadaire
(tendance).

### K5 — Discipline de caisse : sessions en attente d'approbation

```sql
SELECT status, count(*) AS sessions
  FROM public.cash_register_sessions
 WHERE opened_at >= now() - interval '7 days'
 GROUP BY 1;
```

Définition : le statut d'approbation (schéma vérifié : `open`,
`closing_pending`, `closed`, `approved`, `rejected`, `cancelled`). Usage :
les sessions `closing_pending` vieillissantes indiquent un goulot
d'approbation côté manager. Cadence : hebdomadaire.

## 3. Indicateurs à instrumenter avant de pouvoir mesurer

Ces indicateurs sont nécessaires à la décision commerciale mais **aucun
crochet de mesure n'existe aujourd'hui** ; ils exigent une petite
instrumentation côté application (à chiffrer avant de promettre) :

1. **Latence de vente en ligne** : temps perçu entre l'appui « Encaisser » et
   la confirmation serveur (client-side timing, envoyé en télémétrie locale).
2. **Taux de conflits de stock offline** : ratio conflits / opérations rejouées
   — les écarts ne sont pas tracés en `stock_movements` (P0-7, décision
   propriétaire en attente ; la mesure dépendra de la politique retenue).
3. **Rétention hebdomadaire des utilisateurs actifs** : nécessite de définir
   « actif » (au moins une vente) et un historique exploitable côté admin.

## 4. Gouvernance de la collecte

- **Cadence** : une revue hebdomadaire de 20 minutes pendant le pilote (les
  cinq KPI du §2, exportés depuis le SQL editor), consignée dans le journal du
  pilote existant (`PILOT_CHECKLIST_7_JOURS.md`).
- **Cibles** : toute cible est *proposée* jusqu'à la fin de la première
  semaine ; ensuite elle se fixe sur la baseline (par exemple « +10 % de CA
  hebdo vs baseline » ou « magasins muets < 1 par semaine »).
- **Lecture seule** : aucune de ces requêtes n'écrit ; elles restent soumise
  à la RLS et ne contournent jamais les politiques.

## 5. Ce que ce framework n'est pas

- Ce n'est pas un tableau de bord : l'écran d'admin existe déjà pour la
  supervision offline ; les KPI commerciale sont d'abord des requêtes à
  copier-coller, la fabrication d'un écran est une étape ultérieure à chiffrer.
- Ce n'est pas une mesure : aucune valeur chiffrée ici n'est une observation
  de production ; la première collecte appartient au propriétaire.
