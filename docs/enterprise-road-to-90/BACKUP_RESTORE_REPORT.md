# Sauvegarde et restauration (R90-19)

| Élément | Constat |
|---|---|
| Sauvegardes | quotidiennes, gérées par Supabase ; PITR seulement en offre Pro (`BACKUP_RESTORE_PROCEDURE.md`) |
| Restauration testée | **synthétique uniquement**, en CI (`test-postgres-restore.sh`, MKP-005) |
| Exercice réel | **jamais réalisé** (`RESTORE_DRILL_MKP005.md`) |
| RPO / RTO | **non mesurés** |

Aucun exercice n'a été fait pendant cette session : il exige un accès au projet Supabase et un projet isolé, et une restauration ne doit jamais toucher la production active.

Procédure proposée : dump de production en lecture seule → restauration dans un projet jetable → comptages et sommes de contrôle par table et par organisation → mesure du temps → destruction du projet.
