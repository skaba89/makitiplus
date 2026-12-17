# Qualification des paiements (R90-06, R90-07)

| Moyen | État |
|---|---|
| Espèces, carte (déclaratif) | en production |
| Orange Money, MTN, Wave, Moov, M-Pesa | **référence saisie manuellement** (`20260731020000`), aucune confirmation opérateur. Logos officiels sur les boutons (#399). |
| Connecteurs opérateurs | **BLOCKED_EXTERNAL_DEPENDENCY** : aucun contrat, accès sandbox ni identifiant marchand disponible |
| Paiements fractionnés | **MISSING** : `sales.payment_method` est unique ; il faut une table enfant `sale_payments` et modifier `create_full_sale` / `create_sale_with_limit` |

Règles à respecter quand les accès existeront :
- distinguer clairement « déclaré par le caissier » de « confirmé par l'opérateur » ;
- webhooks authentifiés, idempotence par référence opérateur, expiration, rapprochement ;
- ne jamais simuler une confirmation.

Décisions requises : modèle des paiements fractionnés (validation métier), choix du premier opérateur (Orange Money Guinée recommandé) et contrat.
