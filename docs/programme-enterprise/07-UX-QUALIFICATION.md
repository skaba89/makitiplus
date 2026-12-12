# Qualification UX · 12 décembre 2026

#368 traite les lectures tardives, le changement de compte, la sélection de magasin et la déconnexion. Les paramètres restent au niveau de l’organisation dans store_settings. Les tests jsdom couvrent l’identité, le titre, le favicon et le logo. Ils ne mesurent pas la mise en page.

Le navigateur local attendu par Playwright 1.61.1 est absent. L’exécutable alternatif 1248 échoue au chargement de libatk-1.0.so.0. Aucun nouveau cliché produit. Examiner séparément #360. Reprendre 320, 390, 768, 1024, 1440 et 1920 px avec noms longs, grandes sommes GNF, clavier, lecteur d’écran et contrastes dans les deux thèmes.

Le rapport de #360 porte sur ce953bf. Il signale notamment un débordement de la pastille GNF à 320 px et une colonne de noms trop étroite. Vérifier ces cas avec les chiffres longs et les deux langues avant de clore G20.
