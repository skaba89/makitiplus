# Changelog de la mission CTO — synthèse consolidée

> Ce document récapitule, par domaine, les 33 PRs de mission fusionnées
> (#220 → #252) sur treize cycles. Chaque ligne cite des PRs réelles
> vérifiables dans l'historique du dépôt ; les verdicts CI reflètent
> l'état au moment de la fusion. Le détail par cycle figure dans les
> rapports d'étape et dans `docs/audit/CURRENT_STATE.md`.

## Sécurité et preuves d'exécution (cycles 1-13)

- #220, #222, #224 : harnais PostgreSQL jetable en CI + stack Supabase
  natif — les 170 migrations rejouées, les courses réelles de MKP-003
  (atomicité, idempotence, concurrence, isolement tenant), bloquant.
- #227 : probe RLS multi-tables — les cinq tables critiques (products,
  customers, sales, sale_items, stock_movements) en ENABLE + FORCED,
  forge 42501, lectures et écritures inter-organisations refusées.
- #237 : batch 2 — expenses et customer_credits avec les rôles réels
  exigés par leurs politiques ; sessions de caisse en contrat négatif
  (écriture directe refusée 42501, la RPC contrôlée est le seul chemin).
- #249 : contrat zéro-secret — aucune credential dans le dépôt ;
  verdict mesuré : propre (placeholders épinglés).
- Cycle 13 : batch 3 sur sept tables supplémentaires — la CI a corrigé
  l'hypothèse d'un écart de portée sur les politiques suppliers :
  l'UPDATE inter-organisations change zéro ligne (la politique SELECT
  fait barrière) ; alignement de qualité recommandé
  (voir `docs/audit/CURRENT_STATE.md`, §8.7).

## Continuité d'activité

- #231 : drill de restauration synthétique à chaque run CI — RTO mesuré
  sous budget bloquant de 600 secondes, échec ferme au-delà ; perte nulle
  prouvée par fingerprints et watermark.

## Application — couverture e2e

- #228 (supervision), #233 (produits), #234 (clients), #235 (dépenses),
  #238 (fournisseurs), #239 (catégories), #240 (rapports), #242
  (paramètres), #243 (utilisateurs) — navigation, contrat d'affichage,
  dialogues fermés sans écriture ; les écrans sensibles en lecture seule
  stricte.
- #252 (recherche fournisseurs) et cycle 13 (recherches clients et
  produits) — filtrage pur sans écriture sur les écrans déjà couverts.

## Contrats d'invariants

- #236 : guides de formation ↔ libellés réels de l'application.
- #244 : parité fr/en de tous les namespaces i18n (mêmes clés, aucune
  valeur vide, mêmes variables).
- #246 : guides de caisse ↔ libellés du module Supervision (fr/en).
- Cycle 13 : contrat de réalité documentaire — tous les liens relatifs
  entre documents pointent vers des fichiers existants.

## Formation et commercial

- #229 (guide offline manager), #232 (guide offline vendeur),
  #245 (guide offline comptable) — série offline aux trois rôles.
- #230 : framework des KPI commerciaux (définitions, requêtes SQL
  exactes, cadence) ; #248 : modèle de revue hebdomadaire.
- #251 : guide d'onboarding — première semaine d'un vendeur ;
  cycle 13 : guide d'arrivée d'un manager.

## Audit et exploitation

- #241, #247 : CURRENT_STATE tenu à jour à chaque cycle (statuts exacts
  fusionné / en revue).
- #250 : liste de vérification avant mise en production — chaque ligne
  est une garde CI citée ou une action propriétaire.
- Cycle 13 : synthèse consolidée (ce document).

---

*Toute entrée de ce changelog est vérifiable : numéro de PR dans
l'historique du dépôt, fichier correspondant dans l'arborescence. Les
statuts « en revue » indiquent une PR ouverte au moment de la rédaction
; ils sont mis à jour à chaque cycle.*
