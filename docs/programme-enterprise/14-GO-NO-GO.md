# Décisions de qualification · 12 décembre 2026

GO pour revue technique des commits verts uniquement. GO conditionnel pour la qualification synthétique en environnement isolé après contrôle de la cible. NO-GO pour la production, les bascules financières, les paiements réels et la certification mobile. Aucun résultat de branche isolée ne vaut qualification d’une fusion cumulée.

---

## Archive du 11 décembre 2026

Les constats qui suivent décrivent la référence antérieure.

# GO / NO-GO par périmètre

Date : 11 décembre 2026. SHA : `2abeb319050fd9a8ee3be5ac539526ccfe9019c0`. Décideur des levées : sekouna KABA, DSIG Consulting.

On ne juge que ce qui a été lu. « Conditionnel » veut dire : le code ou le document permet de continuer **dans le périmètre nommé**, pas de déployer.

| Périmètre | Décision | Pourquoi |
|---|---|---|
| Rédiger et faire revuer cet audit G0 | GO | L'arbre, les checks du SHA et les PR #347/#349 ont été lus. #356, #357 et #358 ont été lues après 23:06 sans être modifiées. Aucun secret, aucun déploiement. |
| Seconde branche CI / Playwright (G01) | NO-GO | #347 possède déjà le filtre et le correctif apt (`scripts/install_playwright_chromium.py` et les deux workflows) au HEAD `a4f327d2`. |
| Seconde branche workflows (G03) | NO-GO tant que #347 est ouverte | Les workflows de `main` sont verts sur `2abeb319`. Le correctif 403 est dans G01. |
| Tests de supervision (G02) | NO-GO en parallèle | #356 réserve `src/test/offlineQueueSupervisionStates.test.tsx`. #349 est déjà fusionnée. |
| Affichage balance âgée (G13) et rapport tenant (G23) | GO conditionnel | Sans nouvelle route, et sans `Products.tsx`, les JSON produits, `src/App.tsx`, `DashboardLayout.tsx`, `MobileBottomNav.tsx`, `receive_purchase_order`, `create_full_sale`. |
| Écran de transfert (G10) ou session d'inventaire (G09) | GO conditionnel | Seulement sans les trois fichiers de navigation que #357 et #358 modifient déjà. |
| Export d'organisation (MKP-019) | hors portes | Absence constatée. Ce n'est pas G25. |
| Intelligence commerciale (G25) | NO-GO en parallèle | #358, HEAD `8385cc7e`. Alertes déterministes, pas un export CSV. |
| Affichage multi-magasins (G16) | NO-GO en parallèle | #357, HEAD `2df81d4e`. Le contrôle d'accès reste ouvert et ne s'ajoute pas dans cette PR d'affichage. |
| Continuer la file offline, le crédit atomique, la supervision déjà sur `main` | GO conditionnel | Le code est intégré. Toute modification de `src/lib/offlineQueue.ts` ou `useOfflineSale.ts` est une seule file. La prod n'est pas prouvée. |
| #349 | déjà fusionnée | 11 déc. 2026, 22:51 Europe/Paris, commit `248995d4`. CI d'avant fusion : 13/13 verts. La QA navigateur citée dans le corps n'est pas jointe. Pas de second push. |
| Fusionner #347 (G01) | NO-GO pour l'instant | Ancien HEAD : `pilot-e2e` rouge (403 apt, tests non lancés). Nouveau HEAD `a4f327d2` : CI **en cours** à 22:53 (`build-and-test`, `native-snapshot`). `mergeable_state: blocked`. Attendre la conclusion. Pas de push depuis cet audit. |
| Commandes fournisseur (G05) et coût moyen (G06) | NO-GO | Checklist (blob `209df9a6`) : rollout non vérifié. Pas de formule dans les migrations numérotées. Collision avec les branches réception. G07 attend G06. |
| Réassort qui crée une commande (G11) | NO-GO | Sur `main`, le dialogue n'en crée pas. #358 a déjà une suggestion sans insert. Pas de second chantier. |
| Déploiement production, Render ou migrations hébergées | NO-GO | Journal MKP-006 vide. État `schema_migrations` non lu. |
| Drill de restauration sur un projet qui contient des données pilotes | NO-GO | `RESTORE_DRILL_MKP005.md` l'interdit. Aucun RTO mesuré. |
| Lancement commercial ou changement de prix public | NO-GO | `docs/commercial/GO_NO_GO.md` du 30 nov. 2026 est NO-GO. Prix € / USD / GNF non réconciliés. Pas de paiement d'abonnement mobile money. |
| Qualifier l'assistant IA comme produit vendu | NO-GO | Function présente, aucune preuve de coût ni de compte payant. |
| Essai sur données Diallo & Frères | NO-GO | Hors mandat. `E2E_TEST_ORG` ou base jetable seulement. |
| Qualification appareils (douchette, imprimante, Android, iOS) | NO-GO | Aucune preuve dans le dépôt au SHA inspecté. `ENTERPRISE_QUALIFICATION_GATES.md` reste « proposed ». |

Le GO commercial du 30 nov. 2026 n'est pas réouvert par les fusions UI de décembre. Le lever exige au minimum G23 (schéma servi), G24 (reprise datée), G30 (une grille de prix) et G32, plus l'accord du propriétaire.
