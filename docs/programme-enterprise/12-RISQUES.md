# 12 — Risques ouverts (liste courte)

SHA `2abeb319050fd9a8ee3be5ac539526ccfe9019c0`. Ce ne sont pas des incidents constatés en production : la production n'a pas été lue.

1. Dérive doc / arbre : décider sur 88 migrations ou 780 tests serait faux (`docs/ARCHITECTURE.md`).
2. Production peut être en retard sur `main` : journal MKP-006 vide depuis l'avertissement du 29 nov. 2026.
3. `pilot-e2e` de #347 (G01) a échoué sur `apt-get` 403 avant tout test. Le correctif est sur la branche de #347, pas sur `main`.
4. MKP-007 ne revoit pas les fonctions déjà fusionnées.
5. Coût de marge encore égal au `cost_price` courant ou au snapshot simple, pas à une moyenne historisée.
6. Vente offline refusée pour stock : visible sur l'appareil, pas régularisée en comptabilité.
7. Trois expressions de prix (commentaire €, défaut USD, affichage GNF).
8. Node 20 en CI, Capacitor CLI annonce Node 22.
9. 251 branches distantes : un chantier coût/réception peut réécrire une RPC qu'un autre worker croit stable.
10. `GHSA-qwww-vcr4-c8h2` est allowlisté. Tout autre high/critical prod doit casser le pipeline ; le dump du jour n'a pas été archivé dans git.

Non évalué : charge réelle, sauvegarde Supabase du plan contrat, clés Groq, données pilotes.
