/**
 * Couleurs de marque par défaut de MakitiPlus.
 * Centralisées ici pour éviter la duplication des valeurs hexadécimales
 * à travers BrandingContext, StoreCustomization, etc.
 *
 * Ces valeurs correspondent aux variables CSS --brand-*-hex dans index.css.
 */
export const BRAND_DEFAULTS = {
  primary: "#047857",   // Émeraude
  secondary: "#DDF0E7", // Vert doux
  accent: "#EADDC2",    // Champagne clair
  success: "#166534",   // Vert forêt
} as const;
