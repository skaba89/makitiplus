# Suivi des PR — Phase 8

Baseline : `main` @ `bf22e0b`. Aucune de ces PR n'est fusionnée : **une fusion sur `main` déclenche le déploiement automatique sur Render**, ce qui exige l'accord du propriétaire.

| PR | Chantier | HEAD testé | CI (13 checks) | Mergeable | Notes |
|---|---|---|---|---|---|
| #401 | Sahel Pro : drapeaux servis localement | `2584faf` | 13/13 ✅ | CLEAN | hors ligne, aucune ressource externe |
| #402 | Sahel Pro : icône d'application | `1c2e8d2` | 13/13 ✅ | CLEAN | les PWA installées se mettent à jour en différé |
| #403 | R90-01 baseline (Windows, Node 22) | `6a55ad0` | 13/13 ✅ | CLEAN | **change `NODE_VERSION` de Render** |
| #404 | R90-18 sécurité | `c3fd742`, puis correctif | 12/13 → relancée | — | `native-snapshot` exigeait l'enregistrement explicite (nom + SHA-256) de la nouvelle migration ; ajouté et relancé. **Migration à appliquer en production selon MKP-006.** |
| #405 | R90-22 permission caméra | `c00f23d` | 13/13 ✅ | CLEAN | non qualifiée sur appareil |
| #406 | R90-15 résilience IA | `e0b34cf` | 13/13 ✅ | CLEAN | edge function à redéployer manuellement |
| #407 | R90-11 écran transferts | `95ad23e` | 13/13 ✅ | CLEAN | |

Les checks : Lint+Typecheck+Build+Unit, build-and-test (rejeu SQL réel), e2e, pilot-e2e, native-snapshot (Supabase local), npm audit + scan de secrets, SQL migrations, Release Readiness, E2E Cash Closing, Pilot, Sales Store Scope, Seller Activity et Staging.

Ordre de fusion recommandé : #403 → #404 → les autres.
