import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import frCommon from "./locales/fr/common.json";
import enCommon from "./locales/en/common.json";
import frAuth from "./locales/fr/auth.json";
import enAuth from "./locales/en/auth.json";
import frDashboard from "./locales/fr/dashboard.json";
import enDashboard from "./locales/en/dashboard.json";
import frPos from "./locales/fr/pos.json";
import enPos from "./locales/en/pos.json";
import frPricing from "./locales/fr/pricing.json";
import enPricing from "./locales/en/pricing.json";
import frReports from "./locales/fr/reports.json";
import enReports from "./locales/en/reports.json";
import frProducts from "./locales/fr/products.json";
import enProducts from "./locales/en/products.json";
import frCategories from "./locales/fr/categories.json";
import enCategories from "./locales/en/categories.json";
import frReminders from "./locales/fr/reminders.json";
import enReminders from "./locales/en/reminders.json";
import frCustomers from "./locales/fr/customers.json";
import enCustomers from "./locales/en/customers.json";
import frSuppliers from "./locales/fr/suppliers.json";
import enSuppliers from "./locales/en/suppliers.json";
import frCashClosing from "./locales/fr/cashClosing.json";
import enCashClosing from "./locales/en/cashClosing.json";
import frBilling from "./locales/fr/billing.json";
import enBilling from "./locales/en/billing.json";
import frStoreComparison from "./locales/fr/storeComparison.json";
import enStoreComparison from "./locales/en/storeComparison.json";
import frUi from "./locales/fr/ui.json";
import frKpis from "./locales/fr/kpis.json";
import enKpis from "./locales/en/kpis.json";
import frOnboarding from "./locales/fr/onboarding.json";
import enOnboarding from "./locales/en/onboarding.json";
import enUi from "./locales/en/ui.json";

/**
 * Phase 1 (premier parcours traduit) — docs/production/I18N_MIGRATION_PLAN.md
 *
 * Langue par défaut toujours forcée à "fr" (comportement actuel inchangé
 * pour l'utilisateur qui ne touche jamais au sélecteur de langue). Le
 * sélecteur (Settings) permet de basculer vers "en" à la volée. La langue
 * par défaut dérivée de profile.country (comme useCurrency()) reste prévue
 * en Phase 3, pas avant.
 */
i18n.use(initReactI18next).init({
  resources: {
    fr: { common: frCommon, auth: frAuth, dashboard: frDashboard, pos: frPos, pricing: frPricing, reports: frReports, products: frProducts, categories: frCategories, customers: frCustomers, suppliers: frSuppliers, cashClosing: frCashClosing, billing: frBilling, storeComparison: frStoreComparison, ui: frUi },
    en: { common: enCommon, auth: enAuth, dashboard: enDashboard, pos: enPos, pricing: enPricing, reports: enReports, products: enProducts, categories: enCategories, customers: enCustomers, suppliers: enSuppliers, cashClosing: enCashClosing, billing: enBilling, storeComparison: enStoreComparison, ui: enUi },
  },
  lng: "fr",
  fallbackLng: "fr",
  defaultNS: "common",
  interpolation: {
    escapeValue: false, // React échappe déjà le JSX
  },
});

i18n.addResourceBundle("fr", "reminders", frReminders);
i18n.addResourceBundle("en", "reminders", enReminders);
i18n.addResourceBundle("fr", "kpis", frKpis);
i18n.addResourceBundle("en", "kpis", enKpis);
i18n.addResourceBundle("fr", "onboarding", frOnboarding);
i18n.addResourceBundle("en", "onboarding", enOnboarding);

export default i18n;
