# Liste de vérification avant mise en production

> Chaque ligne de cette liste est soit **vérifiée automatiquement en CI**
> (référence de la garde citée), soit **propriétaire** (marquée comme
> telle — personne ne peut la vérifier à votre place). Ne cocher jamais une
> ligne automatique « à la main » : la CI verte est la seule preuve.

## 1. Schéma et migrations

- [ ] Les 170 migrations rejouent sur une base jetable jusqu'à l'identique (fingerprint à l'octet près) — **CI** : workflow *Supabase Native Snapshot* (harnais PostgreSQL jetable, PRs #220, #222, #224).
- [ ] Aucune migration non rejouable hors de la liste documentée d'adaptations — **CI** : même workflow, toute nouvelle défaillance bloque.

## 2. Sécurité multi-organisations (RLS)

- [ ] Tables critiques ENABLE + FORCED, forge 42501, lectures et écritures croisées refusées (products, customers, sales, sale_items, stock_movements) — **CI** : probe batch 1, **fusionné (#227)**.
- [ ] Tables à rôles (expenses, customer_credits) avec les rôles réels exigés par leurs politiques ; sessions de caisse en écriture directe refusée (la RPC contrôlée est le seul chemin) — **CI** : probe batch 2 (**#237, en revue** au moment de cette liste ; vérifier le verdict avant la mise en production).

## 3. Continuité et sauvegarde

- [ ] Le RTO du drill synthétique est mesuré à chaque run, budget bloquant 600 s, échec ferme au-delà — **CI** : **fusionné (#231)**.
- [ ] Perte nulle prouvée par fingerprints + watermark — **CI** : même drill.
- [ ] **Propriétaire** : drill réel MKP-005 sur un projet neuf (décision et coût propriétaire) — la CI ne remplace pas ce drill.

## 4. Application

- [ ] Couverture e2e des modules : navigation, contrat d'affichage, dialogues fermés sans écriture — **CI** : specs e2e (13 fichiers ; fournisseur et supervision fusionnés #228, #238 ; les autres en revue).
- [ ] Parité fr/en de tous les namespaces i18n : mêmes clés, aucune valeur vide, mêmes variables — **CI** : contrat de parité (#244, en revue).
- [ ] Aucun secret dans le dépôt (clés Stripe live, tokens, chaînes de connexion avec mot de passe, JWT, mots de passe en dur hors fixture jetable épinglée) — **CI** : contrat zéro-secret (cycle 12, en revue).

## 5. Formation et exploitation

- [ ] Les libellés cités par les guides sont ceux de l'application — **CI** : contrats guides ↔ libellés (#236, #246, en revue).
- [ ] Série offline complète (manager, vendeur, comptable) et guide d'onboarding disponibles dans `docs/formation/`.
- [ ] **Propriétaire** : journal du pilote tenu (revue hebdomadaire des KPI consignée — modèle `docs/commercial/KPI_WEEKLY_REVIEW_TEMPLATE.md`).

## 6. Portail de mise en production

- [ ] Les trois workflows de la CI (CI complète, *Supabase Native Snapshot*, *Release Readiness*) sont **tous trois verts** sur le commit mis en production — sans exception ni contournement.
- [ ] Les PRs ouvertes au moment de la mise en production sont toutes fusionnées ou explicitement reportées avec leur motif consigné.

---

*Cette liste est le contrat opérationnel entre la CI et l'exploitation : la
CI prouve le technique, le propriétaire tranche ce que la CI ne peut pas
voir (coût, organisation, drill réel). Elle est mise à jour à chaque
nouvelle garde fusionnée ; les statuts « fusionné / en revue » reflètent
l'état du dépôt au 30 novembre 2026.*
