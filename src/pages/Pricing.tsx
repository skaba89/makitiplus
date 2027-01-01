/**
 * Pricing Page — Public pricing for MakitiPlus plans
 *
 * Shows all plans with features, pricing, and CTA buttons.
 * Accessible without authentication (public route).
 */

import { useTranslation } from "react-i18next";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { usePlans, useSubscription } from "@/hooks/useSubscription";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Footer";
import { ContactPhones } from "@/components/ContactPhones";
import { useAuth } from "@/contexts/AuthContext";
import { useCurrency } from "@/hooks/useCurrency";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Check, X, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

const PLAN_HIGHLIGHT_KEYS: Record<string, string> = {
  essentiel: "planHighlights.essentiel",
  croissance: "planHighlights.croissance",
  enterprise: "planHighlights.enterprise",
};

const FEATURE_LABEL_KEYS: Record<string, string> = {
  has_advanced_reports: "features.has_advanced_reports",
  has_exports: "features.has_exports",
  has_supplier_management: "features.has_supplier_management",
  has_offline_advanced: "features.has_offline_advanced",
  has_custom_branding: "features.has_custom_branding",
  has_multi_currency: "features.has_multi_currency",
  has_api_access: "features.has_api_access",
  has_priority_support: "features.has_priority_support",
  has_ai_assistant: "features.has_ai_assistant",
  has_loyalty_program: "features.has_loyalty_program",
};

export default function Pricing() {
  const { t } = useTranslation("pricing");
  useDocumentTitle("Tarifs");
  const { data: plans, isLoading } = usePlans();
  const { user } = useAuth();
  const { data: subscription } = useSubscription();
  const navigate = useNavigate();

  return (
    <>
    <Header />
    <main className="min-h-screen bg-background pt-16 sm:pt-20">
      {/* Header */}
      <div className="relative overflow-hidden border-b border-border">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_0%,hsl(var(--primary)/0.10),transparent_60%)]" />
        <div className="relative text-center pt-14 pb-12 sm:pt-20 sm:pb-16 px-4">
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-balance mb-4">
            {t("title")}
          </h1>
          <p className="text-lg text-muted-foreground max-w-2xl mx-auto leading-relaxed">
            {t("subtitle")}
          </p>
          <p className="mt-4 font-semibold text-primary">{t("trialNote")}</p>
        </div>
      </div>

      {/* Plans Grid */}
      <div className="max-w-6xl mx-auto px-4 pt-12 pb-16 sm:pt-16">
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6 lg:gap-8 mx-auto items-stretch">
          {isLoading && (
            <div role="status" aria-live="polite" className="contents">
              <span className="sr-only">{t("loading")}</span>
              {[0, 1, 2].map((i) => (
                <div key={i} aria-hidden="true" className="flex min-h-[28rem] flex-col gap-4 rounded-2xl border border-border bg-card p-6">
                  <div className="mx-auto h-6 w-32 animate-pulse rounded bg-muted" />
                  <div className="mx-auto h-10 w-44 animate-pulse rounded bg-muted" />
                  <div className="mt-4 space-y-3">
                    {[0, 1, 2, 3, 4, 5].map((j) => <div key={j} className="h-4 animate-pulse rounded bg-muted" />)}
                  </div>
                  <Loader2 className="mx-auto mt-auto h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ))}
            </div>
          )}
          {!isLoading && !plans?.length && (
            <div role="status" className="md:col-span-2 lg:col-span-3 rounded-2xl border border-dashed border-border bg-card px-6 py-12 text-center">
              <p className="font-semibold">{t("unavailableTitle")}</p>
              <p className="mt-2 text-sm text-muted-foreground">{t("unavailableBody")}</p>
            </div>
          )}
          {plans?.map((plan) => (
            <PlanCard
              key={plan.id}
              plan={plan}
              highlight={PLAN_HIGHLIGHT_KEYS[plan.id] ? t(PLAN_HIGHLIGHT_KEYS[plan.id]) : ""}
              isCurrent={!!subscription && subscription.plan_id === plan.id}
              onSelect={() => {
                if (user) {
                  navigate("/dashboard/billing");
                } else {
                  navigate("/auth");
                }
              }}
            />
          ))}
        </div>

        {/* FAQ / Bottom CTA */}
        <div className="text-center mt-12">
          <p className="text-muted-foreground mb-4">
            {t("footerIncludes")}
          </p>
          <p className="text-sm text-muted-foreground mb-4">{t("currencyNote")}</p>
          <p className="text-sm text-muted-foreground">
            {t("customPlan")}{" "}
            {t("contactUs")}{" "}
            <ContactPhones className="text-primary underline" />
          </p>
        </div>
      </div>
    </main>
    <Footer />
    </>
  );
}

interface PlanCardProps {
  plan: {
    id: string;
    name: string;
    description: string | null;
    price_monthly: number;
    price_yearly: number | null;
    currency: string;
    max_stores: number | null;
    max_users: number | null;
    max_products: number | null;
    has_advanced_reports: boolean;
    has_exports: boolean;
    has_supplier_management: boolean;
    has_offline_advanced: boolean;
    has_custom_branding: boolean;
    has_multi_currency: boolean;
    has_api_access: boolean;
    has_priority_support: boolean;
    has_ai_assistant: boolean;
    has_loyalty_program: boolean;
    sort_order: number;
  };
  highlight: string;
  isCurrent: boolean;
  onSelect: () => void;
}

function PlanCard({ plan, highlight, isCurrent, onSelect }: PlanCardProps) {
  const { t } = useTranslation("pricing");
  const isPopular = plan.id === "croissance";
  const isEnterprise = plan.id === "enterprise";
  // Les prix sont fixés dans plan.currency (GNF) — convertis vers la devise
  // locale de l'utilisateur (déduite de son profil, ou Guinée/GNF par défaut
  // pour un visiteur non connecté) via le même système de taux de change que
  // le reste de l'app (useExchangeRates, base USD). Fallback gracieux : si les
  // taux ne sont pas encore chargés, formatConvertedPrice affiche le montant
  // dans la devise source plutôt que de planter.
  const { formatConvertedPrice } = useCurrency();
  const displayPrice = (amount: number) => formatConvertedPrice(amount, plan.currency);

  const features = [
    {
      label: plan.max_stores === null
        ? `${t("unlimited")} ${t("store_other")}`
        : `${plan.max_stores} ${t(plan.max_stores === 1 ? "store_one" : "store_other")}`,
      included: true,
    },
    {
      label: plan.max_users === null
        ? `${t("unlimitedMasculine")} ${t("user_other")}`
        : `${plan.max_users} ${t(plan.max_users === 1 ? "user_one" : "user_other")}`,
      included: true,
    },
    {
      label: plan.max_products === null
        ? `${t("unlimitedMasculine")} ${t("product_other")}`
        : `${plan.max_products} ${t(plan.max_products === 1 ? "product_one" : "product_other")}`,
      included: true,
    },
    { label: t(FEATURE_LABEL_KEYS.has_advanced_reports), included: plan.has_advanced_reports },
    { label: t(FEATURE_LABEL_KEYS.has_exports), included: plan.has_exports },
    { label: t(FEATURE_LABEL_KEYS.has_supplier_management), included: plan.has_supplier_management },
    { label: t(FEATURE_LABEL_KEYS.has_offline_advanced), included: plan.has_offline_advanced },
    { label: t(FEATURE_LABEL_KEYS.has_custom_branding), included: plan.has_custom_branding },
    { label: t(FEATURE_LABEL_KEYS.has_multi_currency), included: plan.has_multi_currency },
    { label: t(FEATURE_LABEL_KEYS.has_api_access), included: plan.has_api_access },
    { label: t(FEATURE_LABEL_KEYS.has_priority_support), included: plan.has_priority_support },
    { label: t(FEATURE_LABEL_KEYS.has_ai_assistant), included: plan.has_ai_assistant },
    { label: t(FEATURE_LABEL_KEYS.has_loyalty_program), included: plan.has_loyalty_program },
  ];

  return (
    <Card className={cn(
      "relative flex flex-col min-w-0 rounded-2xl",
      isPopular && "border-primary ring-1 ring-primary shadow-medium",
      isEnterprise && "border-highlight/60",
    )}>
      {isPopular && (
        <Badge className="absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-1" variant="default">
          {t("popular")}
        </Badge>
      )}
      {isEnterprise && (
        <Badge className="absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-1 border-transparent bg-highlight text-highlight-foreground hover:bg-highlight">
          {t("premium")}
        </Badge>
      )}

      <CardHeader className="text-center pt-9 pb-2">
        <CardTitle className="text-2xl font-extrabold">{plan.name}</CardTitle>
        <p className="text-sm text-muted-foreground">{highlight}</p>
      </CardHeader>

      <CardContent className="flex-1">
        {/* Price */}
        <div className="text-center mb-6 border-b border-border pb-6">
          {plan.price_monthly === 0 ? (
            <div>
              <span className="text-2xl sm:text-4xl font-bold tabular-nums [overflow-wrap:anywhere]">{t("free")}</span>
            </div>
          ) : (
            <div>
              <span className="text-2xl sm:text-4xl font-bold tabular-nums [overflow-wrap:anywhere]">{displayPrice(plan.price_monthly)}</span>
              <span className="text-muted-foreground">{t("perMonth")}</span>
              {plan.price_yearly && (
                <p className="text-sm text-muted-foreground mt-1">
                  {t("perYearSavings", { price: displayPrice(plan.price_yearly) })}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Features */}
        <ul className="space-y-2.5">
          {features.map((feature) => (
            <li key={feature.label} className="flex items-start gap-2.5 text-sm leading-relaxed">
              {feature.included ? (
                <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-success-soft">
                  <Check aria-hidden="true" className="h-3.5 w-3.5 text-success" />
                </span>
              ) : (
                <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-muted">
                  <X aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />
                </span>
              )}
              <span className={feature.included ? "" : "text-muted-foreground"}>
                {feature.label}
              </span>
            </li>
          ))}
        </ul>
      </CardContent>

      <CardFooter>
        {isCurrent ? (
          <Button className="w-full h-12" variant="outline" disabled>
            {t("currentPlan")}
          </Button>
        ) : (
          <Button className="w-full h-12" variant={isPopular ? "default" : "outline"} onClick={onSelect}>
            {t("choosePlan", { planName: plan.name })}
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}
