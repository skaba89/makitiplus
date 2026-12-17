# Qualification des paiements (R90-06, R90-07)

| Moyen | État |
|---|---|
| Espèces, carte (déclaratif) | en production |
| Orange Money, MTN, Wave, Moov, M-Pesa | **référence saisie manuellement** (`20260731020000`), aucune confirmation opérateur. Logos officiels sur les boutons (#399). |
| Connecteurs opérateurs | **BLOCKED_EXTERNAL_DEPENDENCY** : aucun contrat, accès sandbox ni identifiant marchand disponible |
| Paiements fractionnés | **IMPLEMENTED_NOT_VERIFIED en production** (R90-06) : migrations `20261219100000` (valeur `mixed`) puis `20261219100100` (table `sale_payments`, `create_sale_with_limit` avec `p_payments`, clôture de caisse répartie). Prouvé sur PostgreSQL 16 réel ; à appliquer selon MKP-006. |

Règles à respecter quand les accès existeront :
- distinguer clairement « déclaré par le caissier » de « confirmé par l'opérateur » ;
- webhooks authentifiés, idempotence par référence opérateur, expiration, rapprochement ;
- ne jamais simuler une confirmation.

## Paiements fractionnés — modèle retenu (décision du 17/12/2026)
Modèle « standard caisse » : une vente, 2 à 4 moyens immédiats distincts (espèces, Mobile Money, carte). La somme reçue couvre le total ; la monnaie se rend uniquement en espèces ; le crédit client n'entre jamais dans une vente fractionnée.

Garanties vérifiées sur PostgreSQL réel (`scripts/test-split-payments-real.mjs`) :
- une seule transaction pour la vente, les lignes, le stock et le détail des paiements ;
- rejeu identique (file hors ligne, réponse perdue) : même vente, aucune écriture en plus ; rejeu avec une autre répartition : refusé (23505) ;
- 15 violations de règles refusées (22023) avant toute écriture ;
- lecture limitée à l'organisation et à la visibilité de la vente ; aucune écriture directe ;
- clôture de caisse : chaque vente fractionnée est répartie par moyen, part espèces nette de la monnaie rendue.

Limites connues :
- un retour sur une vente fractionnée est enregistré « moyen d'origine » (`tender`) et n'est pas déduit de la caisse attendue : si le caissier rembourse en espèces, il doit le noter à la clôture ;
- le tableau de bord du jour affiche les ventes fractionnées sur une ligne « Fractionné », sans les répartir (la clôture de caisse, elle, les répartit).

Décisions requises : choix du premier opérateur Mobile Money (Orange Money Guinée recommandé) et contrat.
