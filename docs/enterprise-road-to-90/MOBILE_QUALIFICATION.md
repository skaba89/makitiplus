# Mobile et équipements (R90-22)

| Élément | État |
|---|---|
| Projets Capacitor 8 | Android (minSdk 24, targetSdk 36) et iOS présents |
| Node requis par `@capacitor/cli` | ≥ 22 ; CI et Render alignés dans #403 |
| Permission caméra (scanner de caisse) | **manquante sur main**, corrigée par #405 |
| Plugins natifs | haptique, clavier, notifications locales, réseau, splash, barre d'état |
| Imprimante thermique (ESC/POS, Bluetooth) | **absente** |
| Tiroir-caisse | absent |

## Appareils qualifiés
**Aucun.** Aucun Android, iPhone, tablette, douchette ni imprimante n'était disponible. Tous les équipements sont donc **non qualifiés**.

Protocole proposé par appareil : installation, connexion, vente en ligne, vente hors ligne puis resynchronisation, scan EAN-13, reçu, permissions refusées puis accordées.
