/**
 * Onboarding Page — Plan selection wizard for new users
 *
 * After signup, users are guided through a 3-step onboarding flow:
 * 1. Welcome screen
 * 2. Plan selection (Starter / Croissance / Enterprise)
 * 3. Setup confirmation & redirect to dashboard
 *
 * If the user already has a subscription, they are redirected to the dashboard.
 */

import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Trans, useTranslation } from "react-i18next";
import { useAuth } from "@/contexts/AuthContext";
import { usePlans, useSubscription } from "@/hooks/useSubscription";
import { useStripeCheckout } from "@/hooks/useStripeCheckout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Check, X, ArrowRight, ArrowLeft, Loader2, Sparkles, Rocket, Crown, Store } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useCurrency } from "@/hooks/useCurrency";
import { BrandLogo } from "@/components/shared/BrandMark";
import { cn } from "@/lib/utils";
import { reportError } from "@/lib/sentry";

const STEPS = ["welcome", "plan", "confirm"] as const;
type Step = (typeof STEPS)[number];

const PLAN_ICONS: Record<string, React.ReactNode> = {
  essentiel: <Store className="h-8 w-8 text-primary" />,
  croissance: <Rocket className="h-8 w-8 text-warning" />,
  enterprise: <Crown className="h-8 w-8 text-highlight" />,
};

const PLAN_DESCRIPTION_IDS = new Set(["essentiel", "croissance", "enterprise"]);

type PlanFeatureKey =
  | "has_advanced_reports" | "has_exports" | "has_supplier_management" | "has_custom_branding"
  | "has_multi_currency" | "has_api_access" | "has_ai_assistant";

const PLAN_FEATURES: PlanFeatureKey[] = [
  "has_advanced_reports", "has_exports", "has_supplier_management", "has_custom_branding",
  "has_multi_currency", "has_api_access", "has_ai_assistant",
];

export default function Onboarding() {
  const { user, profile } = useAuth();
  const { data: plans, isLoading: plansLoading } = usePlans();
  const { data: subscription } = useSubscription();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { t } = useTranslation("onboarding");
  const { checkout: stripeCheckout, isLoading: isStripeLoading } = useStripeCheckout();
  // Affichage seulement : même conversion de devise que la page Tarifs
  // (prix stockés dans plan.currency, affichés dans la devise locale).
  const { formatConvertedPrice } = useCurrency();

  const [step, setStep] = useState<Step>("welcome");
  const [selectedPlan, setSelectedPlan] = useState<string>("croissance");
  const [isSubmitting, setIsSubmitting] = useState(false);

  // If user already has a subscription, redirect to dashboard
  useEffect(() => {
    if (subscription?.status === "active" || subscription?.status === "trialing") {
      navigate("/dashboard", { replace: true });
    }
  }, [subscription, navigate]);

  // If not authenticated, redirect to auth
  useEffect(() => {
    if (!user) {
      navigate("/auth", { replace: true });
    }
  }, [user, navigate]);

  const handleSelectPlan = async () => {
    if (!user || !profile?.organization_id) return;
    setIsSubmitting(true);

    try {
      // Paid plan → redirect to Stripe Checkout
      await stripeCheckout(selectedPlan);
      // If Stripe is not configured, the hook will show an error.
      // The user will be redirected to Stripe, so we don't need to do more here.
      // If Stripe redirect doesn't happen (error), stop loading.
      setIsSubmitting(false);
    } catch (error) {
      reportError(error, { action: "onboarding_select_plan", planId: selectedPlan });
      toast({
        variant: "destructive",
        title: t("errors.title"),
        description: t("errors.selectPlan"),
      });
      setIsSubmitting(false);
    }
  };

  if (!user) return null;

  return (
    <main className="min-h-[100svh] bg-background flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-5xl">
        <div className="mb-6 flex justify-center">
          <BrandLogo />
        </div>
        {/* Progress indicator */}
        <ol aria-label={t("steps")} className="flex items-center justify-center gap-2 mb-8">
          {STEPS.map((s, i) => (
            <li key={s} className="flex items-center gap-2" aria-current={step === s ? "step" : undefined}>
              <span
                className={cn(
                  "w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold tabular-nums transition-colors",
                  STEPS.indexOf(step) >= i ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                )}
              >
                <span className="sr-only">{t("step")} </span>{i + 1}
              </span>
              {i < STEPS.length - 1 && (
                <span
                  aria-hidden="true"
                  className={cn("w-12 h-0.5 rounded-full transition-colors", STEPS.indexOf(step) > i ? "bg-primary" : "bg-muted")}
                />
              )}
            </li>
          ))}
        </ol>

        {/* Step 1: Welcome */}
        {step === "welcome" && (
          <Card className="max-w-lg mx-auto text-center">
            <CardHeader>
              <div className="mx-auto p-4 rounded-full bg-primary/10 mb-4">
                <Sparkles aria-hidden="true" className="h-10 w-10 text-primary" />
              </div>
              <h1 className="page-title">{t("welcome.title")}</h1>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-muted-foreground">{t("welcome.body")}</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
                <div className="p-3 rounded-lg border border-border bg-muted/40">
                  <p className="font-medium text-sm">{t("welcome.posTitle")}</p>
                  <p className="text-xs text-muted-foreground">{t("welcome.posText")}</p>
                </div>
                <div className="p-3 rounded-lg border border-border bg-muted/40">
                  <p className="font-medium text-sm">{t("welcome.stockTitle")}</p>
                  <p className="text-xs text-muted-foreground">{t("welcome.stockText")}</p>
                </div>
                <div className="p-3 rounded-lg border border-border bg-muted/40">
                  <p className="font-medium text-sm">{t("welcome.offlineTitle")}</p>
                  <p className="text-xs text-muted-foreground">{t("welcome.offlineText")}</p>
                </div>
              </div>
              <p className="text-sm text-muted-foreground">{t("welcome.next")}</p>
            </CardContent>
            <CardFooter className="justify-center">
              <Button size="lg" onClick={() => setStep("plan")} className="gap-2">
                {t("welcome.cta")}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </CardFooter>
          </Card>
        )}

        {/* Step 2: Plan Selection */}
        {step === "plan" && (
          <div className="space-y-6">
            <div className="text-center">
              <h1 className="page-title">{t("plan.title")}</h1>
              <p className="text-muted-foreground mt-1">{t("plan.subtitle")}</p>
            </div>

            {plansLoading ? (
              <div className="flex justify-center py-12">
                <Loader2 className="h-8 w-8 animate-spin text-primary" aria-hidden="true" />
              </div>
            ) : (
              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4 lg:gap-6">
                {plans?.map((plan) => {
                  const isSelected = selectedPlan === plan.id;
                  const isPopular = plan.id === "croissance";

                  const limit = (value: number | null, key: "stores" | "users" | "products") =>
                    value === null ? t(`plan.limits.${key}Unlimited`) : t(`plan.limits.${key}`, { count: value });
                  const features = [
                    { label: limit(plan.max_stores, "stores"), included: true },
                    { label: limit(plan.max_users, "users"), included: true },
                    { label: limit(plan.max_products, "products"), included: true },
                    ...PLAN_FEATURES.map((key) => ({ label: t(`plan.features.${key}`), included: plan[key] })),
                  ];

                  return (
                    <Card
                      key={plan.id}
                      className={cn(
                        "relative flex flex-col cursor-pointer rounded-2xl transition-colors duration-base",
                        isSelected ? "border-primary ring-1 ring-primary shadow-medium" : "hover:border-primary/50",
                      )}
                      onClick={() => setSelectedPlan(plan.id)}
                    >
                      {isPopular && (
                        <Badge className="absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-1">
                          {t("plan.popular")}
                        </Badge>
                      )}

                      <CardHeader className="text-center pb-2">
                        <div className="mx-auto mb-2">
                          {PLAN_ICONS[plan.id]}
                        </div>
                        <CardTitle className="text-xl">{plan.name}</CardTitle>
                        <p className="text-xs text-muted-foreground">
                          {PLAN_DESCRIPTION_IDS.has(plan.id) ? t(`plan.descriptions.${plan.id}`) : plan.description}
                        </p>
                      </CardHeader>

                      <CardContent className="flex-1">
                        {/* Price */}
                        <div className="text-center mb-4">
                          {plan.price_monthly === 0 ? (
                            <span className="text-3xl font-bold">{t("plan.free")}</span>
                          ) : (
                            <div>
                              <span className="text-3xl font-bold tabular-nums [overflow-wrap:anywhere]">{formatConvertedPrice(plan.price_monthly, plan.currency)}</span>
                              <span className="text-muted-foreground">{t("plan.perMonth")}</span>
                              {plan.price_yearly && (
                                <p className="text-xs text-muted-foreground mt-1">
                                  {t("plan.perYear", { price: formatConvertedPrice(plan.price_yearly, plan.currency) })}
                                </p>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Features */}
                        <ul className="space-y-1.5">
                          {features.map((feature) => (
                            <li key={feature.label} className="flex items-center gap-2 text-xs">
                              {feature.included ? (
                                <Check aria-hidden="true" className="h-3.5 w-3.5 text-success shrink-0" />
                              ) : (
                                <X aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground/60 shrink-0" />
                              )}
                              <span className={feature.included ? "" : "text-muted-foreground"}>
                                {feature.label}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </CardContent>

                      <CardFooter>
                        <Button
                          className="w-full"
                          variant={isSelected ? "default" : "outline"}
                          aria-pressed={isSelected}
                        >
                          {isSelected ? t("plan.selected") : t("plan.choose")}
                        </Button>
                      </CardFooter>
                    </Card>
                  );
                })}
              </div>
            )}

            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
              <Button variant="outline" onClick={() => setStep("welcome")} className="gap-2">
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                {t("plan.back")}
              </Button>
              <Button
                onClick={handleSelectPlan}
                disabled={isSubmitting || isStripeLoading || plansLoading}
                className="gap-2"
              >
                {isSubmitting || isStripeLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {isStripeLoading ? t("plan.redirecting") : t("plan.saving")}
                  </>
                ) : (
                  <>
                    {t("plan.confirm")}
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </>
                )}
              </Button>
            </div>
          </div>
        )}

        {/* Step 3: Confirmation */}
        {step === "confirm" && (
          <Card className="max-w-lg mx-auto text-center">
            <CardHeader>
              <div className="mx-auto p-4 rounded-full bg-success-soft mb-4">
                <Check aria-hidden="true" className="h-10 w-10 text-success" />
              </div>
              <h1 className="page-title">{t("confirm.title")}</h1>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-muted-foreground">
                <Trans
                  t={t}
                  i18nKey="confirm.body"
                  values={{ plan: plans?.find((p) => p.id === selectedPlan)?.name || selectedPlan }}
                  components={{ strong: <strong /> }}
                />
              </p>
            </CardContent>
            <CardFooter className="justify-center">
              <Button size="lg" onClick={handleSelectPlan} className="gap-2">
                {t("confirm.cta")}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </CardFooter>
          </Card>
        )}
      </div>
    </main>
  );
}
