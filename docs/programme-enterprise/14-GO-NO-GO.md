# GO / NO-GO par périmètre

Date : 11 décembre 2026. SHA : `2abeb319050fd9a8ee3be5ac539526ccfe9019c0`. Décideur des levées : sekouna KABA, DSIG Consulting.

On ne juge que ce qui a été lu. « Conditionnel » veut dire : le code ou le document permet de continuer **dans le périmètre nommé**, pas de déployer.

| Périmètre | Décision | Pourquoi |
|---|---|---|
| Rédiger et faire revuer cet audit G0 | GO | L'arbre, les checks du SHA et les PR #347/#349 ont été lus. Aucun secret, aucun déploiement. |
| Recaler la doc d'architecture (G02) et stabiliser l'install Playwright (G05) | GO | Fichiers disjoints des PR ouvertes et des RPC de vente. |
| UI transfert (G14), affichage balance âgée (G16 écran), export organisation (G25), rapport tenant corpus entier (G20) | GO conditionnel | Démarrables si elles ne touchent pas `Products.tsx`, les JSON produits, `OfflineQueueSupervision.tsx`, `receive_purchase_order`, `create_full_sale`, `useOfflineSale.ts`. |
| Continuer la file offline, le crédit atomique, la supervision déjà sur `main` | GO conditionnel | Le code est intégré. Toute modification de `src/lib/offlineQueue.ts` ou `useOfflineSale.ts` est une seule file. La prod n'est pas prouvée. |
| Fusionner #349 | GO conditionnel | 13 checks verts, diff UI d'un fichier. Il reste la QA navigateur écrite par l'auteur et l'accord explicite du propriétaire. Cet audit ne fusionne pas. |
| Fusionner #347 | NO-GO tant que `pilot-e2e` est rouge | L'échec lu est un 403 apt, pas une assertion. On peut relancer. On ne fusionne pas sur un check bloquant en échec. |
| Cutover coût moyen (G11) | NO-GO | Checklist (blob `209df9a6`) : rollout non vérifié. Pas de migration numérotée. Collision avec les branches réception. |
| Déploiement production, Render ou migrations hébergées | NO-GO | Journal MKP-006 vide. État `schema_migrations` non lu. |
| Drill de restauration sur un projet qui contient des données pilotes | NO-GO | `RESTORE_DRILL_MKP005.md` l'interdit. Aucun RTO mesuré. |
| Lancement commercial ou changement de prix public | NO-GO | `docs/commercial/GO_NO_GO.md` du 30 nov. 2026 est NO-GO. Prix € / USD / GNF non réconciliés. Pas de paiement d'abonnement mobile money. |
| Qualifier l'assistant IA comme produit vendu | NO-GO | Function présente, aucune preuve de coût ni de compte payant. |
| Essai sur données Diallo & Frères | NO-GO | Hors mandat. `E2E_TEST_ORG` ou base jetable seulement. |
| Qualification appareils (douchette, imprimante, Android, iOS) | NO-GO | Aucune preuve dans le dépôt au SHA inspecté. `ENTERPRISE_QUALIFICATION_GATES.md` reste « proposed ». |

Le GO commercial du 30 nov. 2026 n'est pas réouvert par les fusions UI de décembre. Le lever exige au minimum G03, G04, G10 et une grille de prix unique, plus l'accord du propriétaire.
