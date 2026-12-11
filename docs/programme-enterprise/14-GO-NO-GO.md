# GO / NO-GO par périmètre

Date : 11 décembre 2026. SHA : `2abeb319050fd9a8ee3be5ac539526ccfe9019c0`. Décideur des levées : sekouna KABA, DSIG Consulting.

On ne juge que ce qui a été lu. « Conditionnel » veut dire : le code ou le document permet de continuer **dans le périmètre nommé**, pas de déployer.

| Périmètre | Décision | Pourquoi |
|---|---|---|
| Rédiger et faire revuer cet audit G0 | GO | L'arbre, les checks du SHA et les PR #347/#349 ont été lus. Aucun secret, aucun déploiement. |
| Recaler la doc d'architecture (G02) | GO | `docs/ARCHITECTURE.md` seul. |
| Stabiliser l'install Playwright (G05) | NO-GO en parallèle | #347 possède déjà ce correctif (`scripts/install_playwright_chromium.py` et les deux workflows) au HEAD `a4f327d2`. Ne pas ouvrir une seconde branche. |
| UI transfert (G14), affichage balance âgée (G16 écran), export organisation (G25), rapport tenant corpus entier (G20) | GO conditionnel | Démarrables si elles ne touchent pas `Products.tsx`, les JSON produits, `OfflineQueueSupervision.tsx`, `receive_purchase_order`, `create_full_sale`, `useOfflineSale.ts`. |
| Continuer la file offline, le crédit atomique, la supervision déjà sur `main` | GO conditionnel | Le code est intégré. Toute modification de `src/lib/offlineQueue.ts` ou `useOfflineSale.ts` est une seule file. La prod n'est pas prouvée. |
| #349 | déjà fusionnée | 11 déc. 2026, 22:51 Europe/Paris, commit `248995d4`. CI d'avant fusion : 13/13 verts. La QA navigateur citée dans le corps n'est pas jointe. Pas de second push. |
| Fusionner #347 | NO-GO pour l'instant | Ancien HEAD : `pilot-e2e` rouge (403 apt, tests non lancés). Nouveau HEAD `a4f327d2` : CI **en cours** à 22:53 (`build-and-test`, `native-snapshot`). `mergeable_state: blocked`. Attendre la conclusion. Pas de push depuis cet audit. |
| Cutover coût moyen (G11) | NO-GO | Checklist (blob `209df9a6`) : rollout non vérifié. Pas de migration numérotée. Collision avec les branches réception. |
| Déploiement production, Render ou migrations hébergées | NO-GO | Journal MKP-006 vide. État `schema_migrations` non lu. |
| Drill de restauration sur un projet qui contient des données pilotes | NO-GO | `RESTORE_DRILL_MKP005.md` l'interdit. Aucun RTO mesuré. |
| Lancement commercial ou changement de prix public | NO-GO | `docs/commercial/GO_NO_GO.md` du 30 nov. 2026 est NO-GO. Prix € / USD / GNF non réconciliés. Pas de paiement d'abonnement mobile money. |
| Qualifier l'assistant IA comme produit vendu | NO-GO | Function présente, aucune preuve de coût ni de compte payant. |
| Essai sur données Diallo & Frères | NO-GO | Hors mandat. `E2E_TEST_ORG` ou base jetable seulement. |
| Qualification appareils (douchette, imprimante, Android, iOS) | NO-GO | Aucune preuve dans le dépôt au SHA inspecté. `ENTERPRISE_QUALIFICATION_GATES.md` reste « proposed ». |

Le GO commercial du 30 nov. 2026 n'est pas réouvert par les fusions UI de décembre. Le lever exige au minimum G03, G04, G10 et une grille de prix unique, plus l'accord du propriétaire.
