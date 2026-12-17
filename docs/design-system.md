# Design system MakitiPlus — « Sahel Pro »

Interface sobre, dense et rapide, avec une chaleur africaine dans les détails
(neutres sable, accent terre cuite), jamais dans le folklore.

**Principes**

1. **La vitesse d'abord** : une vente en 3 taps (scanner → Encaisser → Valider).
2. **Lisible en plein soleil** : contraste AA minimum, AAA sur les montants ; mode « plein soleil » optionnel.
3. **Confiance financière** : chiffres tabulaires, montants alignés à droite, statuts toujours libellés.
4. **Un seul système** : chaque écran est construit avec les primitives de `src/components/shared/`.

## Tokens

Définis dans `src/index.css` (triplets HSL), exposés par `tailwind.config.ts`.
On n'écrit **jamais** de couleur de palette Tailwind (`bg-green-500`, `text-red-600`…)
ni de hex dans un `.tsx` : on utilise un token sémantique.

| Rôle | Classe | Usage |
|---|---|---|
| Fond de page | `bg-background` | Sable 50 (clair), vert nuit (sombre) |
| Surface | `bg-card`, `border-border` | Cartes, tableaux, panneaux |
| Texte | `text-foreground`, `text-muted-foreground` | Le second reste ≥ 4,5:1 |
| Marque | `bg-primary`, `text-primary`, `ring-ring` | Action principale, sélection. Surchargé par le branding boutique |
| Marque douce | `bg-secondary text-secondary-foreground` | Puces actives, états sélectionnés calmes |
| Survol | `bg-accent` | Survol des listes et menus |
| Mise en avant | `bg-highlight`, `bg-highlight-soft text-highlight` | Terre cuite, **avec parcimonie** (onboarding, nouveauté) |
| Succès / alerte / danger / info | `bg-success`, `bg-warning-soft text-warning`, `text-destructive`, `bg-info-soft text-info` | Toujours accompagnés d'un libellé |
| Paiements | `bg-pay-<moyen>`, `bg-pay-<moyen>-soft text-pay-<moyen>`, `text-pay-foreground` | `cash`, `orange`, `mtn`, `wave`, `moov`, `mpesa`, `card`, `credit` |
| Graphiques | `chart-1…3`, `chart-muted`, `chart-grid` | 3 séries max par graphique |
| Échelles | `brand-50…950`, `sand-50…950` | Illustrations et cas particuliers uniquement |

**Forme** — rayon de base 10 px (`rounded-lg`), `rounded-md` 8, `rounded-sm` 6, `rounded-xl` 14 ;
bordures 1 px plutôt qu'ombres ; `shadow-soft` seulement pour les éléments flottants.
Grille d'espacement de 4 px (classes Tailwind standard).

**Typographie** — Plus Jakarta Sans variable, auto-hébergée (`public/fonts`, 27 Ko,
compatible CSP `font-src 'self'`). Tailles : `text-xs` 12 · `text-sm` 14 · `text-base` 16 ·
`text-xl` 20 · `text-amount-lg` 32 · `text-display` 36. Tous les montants et quantités en
`tabular-nums` (géré par `<Money>` et `DataTable`).

**Mouvement** — `duration-fast` 120 ms, `duration-base` 160 ms, `duration-slow` 200 ms,
`ease-out`. `prefers-reduced-motion` coupe toutes les animations (règle globale).

**Z-index** — `z-sticky` 20, `z-sidebar` 40, `z-overlay` 50, `z-toast` 100.

### Modes

- **Clair / sombre** : classe `.dark` sur `<html>` (réglage « Mode d'affichage »).
- **Plein soleil** : classe `.hc` (Paramètres › Style › Avancé). Réglage propre à l'appareil
  (`localStorage`), appliqué avant le premier rendu (`src/lib/contrastMode.ts`).
- **Branding boutique** : `ThemeContext` pose en inline `--primary`, `--secondary`, `--accent`,
  `--success` **seulement si la boutique a personnalisé la couleur**. Les valeurs par défaut
  historiques (dont l'orange `16 80% 50%` posé par la base) laissent les tokens Sahel Pro
  s'appliquer. Sur la sidebar (toujours sombre), la couleur de marque est éclaircie
  (`sidebarAccentFor`) pour rester lisible.

## Primitives (`@/components/shared`)

| Composant | Quand l'utiliser |
|---|---|
| `PageHeader` | En-tête de chaque page : titre, description, actions (la principale en dernier), fil d'Ariane |
| `StatCard` / `KpiCard` | Indicateur : valeur, variation vs période (`inverse` pour dépenses/ruptures), sparkline |
| `Money` / `MoneyText` | **Tout montant affiché.** Devise plus petite et atténuée, `compact` pour 1,2 M, `tone="auto"` pour les soldes |
| `StatusBadge` | Statut métier (payé, en retard, épuisé, en file d'attente…) — libellé obligatoire |
| `PaymentMethodBadge` / `PaymentMethodMark` | Moyen de paiement : pastille de couleur + libellé |
| `EmptyState` | Liste vide : ce qui manque + l'action qui le résout |
| `DataTable` | Toute liste métier : tri, recherche, pagination (locale ou serveur), densité, cartes sur mobile |
| `FilterBar` | Recherche + filtres au-dessus d'une liste (inclus dans `DataTable`) |
| `ConfirmDialog` | Action irréversible ; le bouton nomme l'action (« Supprimer le produit ») |
| `SectionCard` | Bloc de contenu titré d'une page |

### Moyens de paiement

Ordre d'affichage (`PAYMENT_METHOD_ORDER`) adapté à la Guinée : Espèces, Orange Money,
MTN MoMo, Wave, Moov, M-Pesa, Carte, puis **Crédit en dernier** (il engage la boutique et
exige un client). Le filtre par pays (`src/utils/currencies.ts`) décide lesquels s'affichent.

**Logos officiels** : MakitiPlus ne redessine aucune marque. Pour afficher un logo
d'opérateur, déposer le fichier du kit marchand dans `public/payment-logos/` et le déclarer
dans `PAYMENT_LOGOS` (`src/components/shared/payment-methods.ts`). À défaut, un
monogramme coloré (OM, MTN, W…) est affiché, toujours avec le libellé.

## Shell de l'application

- **Sidebar** (toujours sombre) : groupes métier dans l'ordre de la journée d'un commerçant :
  Vue d'ensemble, Vendre, Clients, Catalogue, Achats, Finances, Pilotage, Administration.
  Les entrées et leurs rôles restent définis dans `DashboardLayout.tsx` (des tests de
  contrat les y lisent). Sur desktop, « Réduire le menu » la transforme en rail d'icônes
  (préférence mémorisée par appareil, clé `makitiplus_sidebar_collapsed`) ; les libellés
  restent lus par les lecteurs d'écran.
- **Barre du haut (desktop)** : recherche rapide, indicateur de connexion, bouton
  « Nouvelle vente » pour les rôles de caisse.
- **Recherche rapide** (`CommandPalette.tsx`, Ctrl/⌘ K, chargée à la demande) : uniquement
  les pages autorisées pour le rôle. Sur la caisse, Ctrl K reste la recherche produit.
- **Mobile** : barre du bas avec trois raccourcis selon le rôle, bouton central « Vendre »
  (rôles de caisse) et « Plus » pour les autres modules. Cibles ≥ 48 px ; les notifications
  s'affichent au-dessus de la barre.
- **Chargement d'une page** : squelette (titre, 4 cartes, bloc) plutôt qu'un spinner.

## Caisse

- **Vue par défaut** : tuiles sur tablette et ordinateur (≥ 768 px), liste sur téléphone
  (bouton « Ajouter » au pouce). Le choix du vendeur est mémorisé (`makitiplus_pos_view`).
- **Tuile produit** : photo ou initiales (la plupart des boutiques n'ont pas de photos),
  liseré couleur de catégorie, prix en gras, pastille « Plus que N » sous 5 unités,
  « Rupture » désactivée, badge de quantité quand le produit est déjà au panier.
- **Catégories** : une seule ligne de puces défilante.
- **Panier** (≥ 1024 px, colonne fixe ; tiroir sur mobile) : ligne = nom, prix × quantité,
  total de ligne, stepper 40 px (48 px sur mobile). Bouton « Encaisser » de 56 px avec le
  montant et le raccourci F2.
- **Encaissement** : total sur fond sombre, moyens de paiement en tuiles (ordre Guinée),
  montant reçu en grand, montants rapides (dont « Montant exact »), pavé numérique sous
  1024 px, monnaie à rendre en très grand (ou « Il manque » en orange), bouton de
  confirmation toujours visible.
- **Succès** : coche, numéro de ticket, total et monnaie rendue ; WhatsApp, Imprimer, SMS ;
  « Nouvelle vente » en action principale ; réglages du ticket repliés.

## Règles

- Pas de couleur codée en dur dans `src/` : la règle ESLint `no-restricted-syntax`
  (`eslint.config.js`) refuse les classes de palette (`bg-red-500`, `hover:text-emerald-600`…)
  et les hex dans les classes (`bg-[#047857]`). Correspondance utilisée pour la migration :

  | Ancienne famille | Token |
  |---|---|
  | green, emerald, teal, lime | `success` (ou `primary` pour la marque) |
  | red, rose | `destructive` |
  | amber, yellow, orange | `warning` |
  | blue, sky, indigo, cyan | `info` |
  | purple, violet, fuchsia, pink | `highlight` |
  | gray, slate, zinc, stone | `muted`, `muted-foreground`, `foreground`, `border` |

  Teintes 50–200 en fond → `-soft` ; texte sur fond plein → `-foreground` ; plus de
  variantes `dark:` : les tokens changent eux-mêmes en mode sombre et plein soleil.
- Exceptions légitimes, hors classes : couleurs de catégories choisies par l'utilisateur
  (`src/constants/colors.ts`), vert WhatsApp, et documents imprimés / PDF (pas de
  variables CSS hors du DOM de l'app) qui utilisent l'émeraude `#047857`.
- Cibles tactiles ≥ 48 px sur les écrans de vente ; focus visible partout.
- Icônes : lucide-react uniquement, 16 / 20 / 24 px.
- Aucun texte en dur dans les nouvelles primitives : namespace i18n `ui`.
- Hors ligne : bannière calme (ton `warning`), jamais alarmante.

## Tableau de bord (phase 4)

- **KPI** : 4 `StatCard` (ventes du jour, ventes du mois, produits, dépenses). Pas de variation en % : le tableau de bord ne charge aucune période de comparaison, et on n'invente pas de delta. Le texte d'aide (`hint`) donne le contexte (nombre de ventes, alertes stock).
- **Encaissements du jour** : barre empilée et liste, une couleur `--pay-*` par moyen (ordre Guinée : espèces, Orange Money, MTN…), pastille `PaymentMethodMark` et part en %. Ces proportions sont calculées à partir des données déjà chargées.
- **À traiter** : stock bas et péremptions dans des `SectionCard` bord à bord, `StatusBadge` danger ou warning, action « Voir tout ».
- **Actions rapides** : tuiles horizontales de 56 px min ; « Nouvelle vente » est la seule en plein `primary`.
- **Top produits** : rang et barre proportionnelle en `bg-chart-1`.
- **Périodes** : `PeriodSegmented` (contrôle segmenté défilable) pour tous les sélecteurs de période.
- **Graphiques Recharts** : `paymentChartColor(method)` pour les séries par moyen de paiement, et `hsl(var(--chart-*))` pour les autres séries. Aucun hex dans les graphiques.

## Écrans de gestion (phase 5)

- **Cartes** : `Card` est plate (bordure fine, sans ombre), avec 20 px de padding, et `CardTitle` est en `text-lg` gras. `.card-elevated` suit la même règle : plus d'ombre ni de survol sur une carte non cliquable.
- **Titre de page** : classe `.page-title`, même rendu que `<PageHeader>`. Elle est appliquée à toutes les pages de l'application ; les pages publiques sont traitées en phase 6.
- **Chiffres clés** : `StatCard` sur Clients, Fournisseurs, Commandes fournisseurs et Dépenses. Sur mobile, 2 colonnes ; si le nombre de cartes est impair, la dernière prend toute la largeur.
- **Mobile** : onglets, codes longs et boutons d'action passent à la ligne au lieu de déborder.

## Marque et écrans publics (phase 6)

- **Marque** : `<BrandMark>` (SVG inline : M arrondi sur fond `primary`, pastille « + » en `highlight`) et `<BrandLogo>` (marque + nom « MakitiPlus » en texte réel, variante `onDark` pour le panneau de connexion). Elle remplace partout le « M » en dur : accueil, connexion, chargement des routes protégées, onboarding, désinscription. La barre latérale garde l'initiale ou le logo de la boutique.
- **Icônes PWA** : les PNG de `public/` ne changent pas dans cette phase. Une proposition d'icône tirée de `BrandMark` est fournie à part, pour validation.
- **Accueil** : fond à halos `primary` et `highlight`, aperçu illustratif avec la répartition fictive des paiements du jour (espèces, Orange Money, MTN MoMo en couleurs `--pay-*`), bandeau d'appel en `bg-sidebar`.
- **Connexion** : panneau de marque sur les tokens `sidebar-*` (plus de `text-white`), carte en `rounded-2xl`, icônes décoratives en `aria-hidden`. L'écran de réinitialisation suit la même structure.
- **Tarifs** : squelettes pendant le chargement, état « offres indisponibles » au lieu d'une grille vide, offre populaire en `ring-primary`, offre premium en `highlight`.
- **Onboarding** : `<h1>` à chaque étape, étapes dans une liste ordonnée avec `aria-current="step"`, prix dans la devise locale (`formatConvertedPrice`, comme la page Tarifs) au lieu d'euros codés en dur.
- **`cn()`** : tailwind-merge connaît les tailles `text-micro`, `text-fine`, `text-display` et `text-amount-lg`, qu'il supprimait auparavant quand une couleur de texte les suivait.

## Accessibilité, traductions et performance (phase 7)

- **Audit** : axe-core (WCAG 2.1 A et AA) sur toutes les pages, à 390 et 1440 px. Corrigé : contrôles sans nom (fermeture des toasts, filtres, conversion de devise, copie d'e-mail, interrupteur NFC, actualisation), libellés associés aux listes déroulantes (`htmlFor` + `id`), barres de progression nommées, deux contrastes insuffisants, faux onglets de période des rapports remplacés par `PeriodSegmented`.
- **Tableaux** : le conteneur défilant de `<Table>` est focalisable (`tabIndex={0}`, anneau de focus), pour qu'un utilisateur au clavier puisse le faire défiler.
- **Reste connu** : `aria-hidden-focus` et `list` viennent du viewport des toasts Radix (éléments de garde du focus dans un `<ol>`), comportement de la bibliothèque.
- **Règle** : un bouton qui n'affiche qu'une icône à certaines largeurs doit porter un `aria-label`. Les icônes décoratives sont en `aria-hidden="true"`.
- **Traductions** : espaces de noms `kpis` (cartes KPI détaillées, produits, vendeurs, périodes) et `onboarding`. Le texte riche passe par `<Trans>`, jamais par du HTML injecté. Les nombres et dates suivent la langue active.
- **Performance** : `manualChunks` est une fonction. Les petits utilitaires partagés (`clsx`, `tailwind-merge`, `class-variance-authority`) ont leur groupe `utils`, et les assistants internes de Vite vont avec le cœur React. La page d'accueil ne précharge plus `charts` (≈ 410 ko) ni `pdf` (≈ 390 ko).

## Icône d'application

Les icônes PWA (`public/icon-*.png`, `icon-*-maskable.png`, `apple-touch-icon.png`, `favicon.ico`) reprennent le tracé de `BrandMark` : M blanc sur émeraude (`--primary` clair, 161 94% 24%) et pastille terracotta (`--highlight`, 22 75% 40%). Les versions « any » ont des coins arrondis et un fond transparent. Les versions maskable et Apple sont pleine page, avec une marge de zone sûre. Pour régénérer après un changement de `BrandMark`, il faut rendre le même SVG aux tailles du manifeste. Le test `appIconSahel.test.ts` vérifie les dimensions.

Les icônes natives Android/iOS (Capacitor, dossiers `android/` et `ios/`) ne sont pas encore remplacées.
