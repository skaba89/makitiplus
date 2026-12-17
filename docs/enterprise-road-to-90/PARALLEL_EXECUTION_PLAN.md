# Plan d'exécution parallèle

Une branche par chantier, chacune créée depuis `main` @ `bf22e0b`, dans un worktree isolé (`mkp-wt-r90`). Les fichiers structurants n'ont jamais été modifiés par deux branches à la fois.

| Branche | PR | Fichiers structurants touchés | Conflits possibles |
|---|---|---|---|
| `r90/01-ci-baseline` | #403 | `.github/workflows/*`, `render.yaml`, `package.json`, `.gitattributes` | aucun avec les autres PR |
| `r90/18-security-hardening` | #404 | **migration** `20261217100000`, `_shared/orgScope.ts`, `redeem-reset-token`, `scripts/test-postgres-replay.mjs` | aucun |
| `r90/22-native-camera` | #405 | `AndroidManifest.xml`, `Info.plist` | aucun |
| `r90/15-ai-resilience` | #406 | `ai-assistant-chat`, `_shared/chatSafety.ts` | aucun |
| `r90/11-transfers-screen` | #407 | `App.tsx`, `DashboardLayout.tsx`, `MobileBottomNav.tsx`, fixture e2e | #401 / #402 ne touchent pas ces fichiers |
| `r90/docs-road-to-90` | ce dossier | `docs/enterprise-road-to-90/` | aucun |

## Propriété des fichiers
- Migrations SQL et types générés : un seul coordinateur d'intégration. Une seule migration sur cette vague (#404). Les types Supabase ne sont **pas** régénérés ; les transferts passent par un module isolé (`stockTransferApi.ts`).
- Navigation (`App.tsx`, `DashboardLayout.tsx`, `MobileBottomNav.tsx`) : modifiée par #407 uniquement.

## Ordre de fusion recommandé
1. #403 en premier : la CI Node 22 et les tests verts sous Windows valident les suivantes.
2. #404 : appliquer la migration sur la base hébergée selon MKP-006, puis redéployer les edge functions.
3. #405, #406, #407, #401, #402, dans n'importe quel ordre.
