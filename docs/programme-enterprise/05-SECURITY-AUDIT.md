# Sécurité · 12 décembre 2026

Le job de référence [build-and-test](https://github.com/skaba89/makitiplus/actions/runs/48939712988/job/150521434845) a achevé les contrôles de migrations, de permissions et de dépendances sans vulnérabilité haute ou critique bloquante signalée. Ce constat est limité au lockfile testé par GitHub.

La supervision limite la lecture à l’organisation sélectionnée. La vue et ses politiques serveur restent déterminantes. #367 empêche le réaffichage de données périmées côté client. #362 isole le test des rôles et du PIN sur PostgreSQL 16 sans rechercher de bases locales existantes.

Avant un GO, rejouer les quatre opérations CRUD sur deux organisations et deux magasins, contrôler les droits effectifs des RPC, le stockage, les Edge Functions et la révocation de session sur staging isolé. Les preuves historiques sont dans [le relevé tenant](06-SECURITE-TENANT.md).
