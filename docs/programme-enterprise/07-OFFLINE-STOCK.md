# 07 — Offline et stock (relevé partiel)

SHA `2abeb319050fd9a8ee3be5ac539526ccfe9019c0`.

- File : `src/lib/offlineQueue.ts` (blob `749d81b0`) autorise `create_credit_sale_atomic` parmi les RPC rejouables.
- Écran appareil : `src/pages/OfflineSalesQueue.tsx` (blob `1a16cf7e`) — CSV, relance unitaire, alerte 24 h, rôle management, conflit de stock non rejoué automatiquement.
- Supervision lue au blob `6bff922f` : lecture serveur, CSV d'agrégats, pas de relance. Le polish #349 (vide masqué si erreur) est entré sur `main` à 22:51 dans `248995d4`, après cette lecture.
- Doc MKP-002 : la vente refusée n'est pas en base, et aucun mouvement d'écart n'est créé.
- Specs présentes : `e2e/offline-cycle.spec.ts`, `e2e/offline.spec.ts`, `e2e/offline-supervision.spec.ts`. Résultat individuel non extrait ; le job `e2e` du SHA est vert.
- Coût moyen : pas dans les migrations numérotées. Candidat local `scripts/test-mkp008-native-cost.mjs` (ROLLBACK, port 54322 seulement).
- Inventaire physique et retours : helpers purs, non branchés.

Non vérifié : deux caisses réelles, persistance IndexedDB après mise à jour PWA, appareils Capacitor.
