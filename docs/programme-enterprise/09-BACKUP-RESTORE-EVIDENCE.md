# Exercice de restauration · 12 décembre 2026

Le [job de référence](https://github.com/skaba89/makitiplus/actions/runs/48939712988/job/150521434845) utilise scripts/test-postgres-restore.sh sur des données synthétiques et un second cluster isolé.

`Synthetic restore PASS: backup_seconds=1 restore_seconds=1 verify_seconds=0 rto_seconds=1 drill_seconds=2 rto_budget_seconds=600 fixture_rows_lost=0 fixture_sale_watermark_gap_seconds=0`

Le RTO de restauration et de vérification vaut 1 s à la précision du script. Exercice complet de 2 s. Aucune ligne synthétique perdue et écart nul sur la dernière vente du jeu. Ce résultat ne mesure pas le RPO de production. Vérifier en staging le schéma, les sommes par devise, les clés étrangères, les privilèges et l’alignement du SHA déployé avant toute bascule.

Après #367, le [job de 5b5dcfa](https://github.com/skaba89/makitiplus/actions/runs/48947888514/job/150547933103) a mesuré un RTO de 2 s dont une seconde de vérification. Zéro ligne perdue et écart nul sur la dernière vente synthétique.
