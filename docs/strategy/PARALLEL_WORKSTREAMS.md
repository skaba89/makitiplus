# Lots parallèles — 2026-11-30

Complète `PRIORITIZED_BACKLOG.md`. Zone partagée à séquencer : `scripts/test-postgres-replay.mjs` (#253, #261), `supabase/migrations`.

| Ordre | Lot | Fichiers | Parallélisable avec | Dépend de |
|---|---|---|---|---|
| 1 | Écritures silencieuses (#260) | `src/pages` | tous | — |
| 1 | Stock et crédit (#261) | migration, rejeu | #260, SEO | — |
| 1 | SEO et zoom | `index.html`, `public` | tous | — |
| 2 | Lectures en erreur affichées comme 0 (P1) | `src/pages` | 3, 4 | #260 |
| 2 | Inscription libre-service (P0) | migration, `AuthContext` | lectures | schéma de production |
| 3 | Retours et avoirs #89 (P0) | migration, caisse | CMP exclu | #261 |
| 3 | CMP #88 (P0) | migration, réception | retours exclus | #261, bascule réception |
| 4 | Crédit : plafond et balance âgée #94 (P1) | clients | transferts | #261 |
| 4 | Transferts #92 (P1) | nouvelle page | crédit | #261 |
| 5 | Grossistes #95, export OHADA #100 (P1) | catalogue, finance | — | CMP, retours |
| 5 | Mobile Money #96 (P1) | nouveau module | — | contrat agrégateur |
| 6 | Country Packs #102, API #103 (P2) | socle | — | finance stable |
| 7 | IA, omnicanal (P3-P4) | nouveaux modules | — | données fiables |
