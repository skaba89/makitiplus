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
import { useAuth } from "@/contexts/AuthContext";
import { usePlans, useSubscription } from "@/hooks/useSubscription";
import { useStripeCheckout } from "@/hooks/useStripeCheckout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Check, X, ArrowRight, ArrowLeft, Loader2, Sparkles, Rocket, Crown } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useCurrency } from "@/hooks/useCurrency";
import { BrandLogo } from "@/components/shared/BrandMark";
import { cn } from "@/lib/utils";
import { reportError } from "@/lib/sentry";

const STEPS = ["welcome", "plan", "confirm"] as const;
type Step = (typeof STEPS)[number];

const PLAN_ICONS: Record<string, React.ReactNode> = {
  croissance: <Rocket className="h-8 w-8 text-warning" />,
  enterprise: <Crown className="h-8 w-8 text-highlight" />,
};

const PLAN_DESCRIPTIONS: Record<string, string> = {
  croissance: "Pour les boutiques qui grandissent — fournisseurs, rapports avancés, exports et multi-devises.",
  enterprise: "Pour les chaînes et grossistes — boutiques illimitées, API, support prioritaire et assistant IA.",
};

const FEATURE_LABELS: Record<string, string> = {
  max_stores: "Boutiques",
  max_users: "Utilisateurs",
  max_products: "Produits",
  has_advanced_reports: "Rapports avancés",
  has_exports: "Exports PDF / Excel",
  has_supplier_management: "Gestion fournisseurs",
  has_offline_advanced: "Mode offline avancé",
  has_custom_branding: "Branding personnalisé",
  has_multi_currency: "Multi-devises",
  has_api_access: "API externe",
  has_priority_support: "Support prioritaire",
  has_ai_assistant: "Assistant IA métier",
  has_loyalty_program: "Programme fidélité",
};

export default function Onboarding() {
  const { user, profile } = useAuth();
  const { data: plans, isLoading: plansLoading } = usePlans();
  const { data: subscription } = useSubscription();
  const navigate = useNavigate();
  const { toast } = useToast();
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
        title: "Erreur",
        description: "Impossible de sélectionner ce plan. Veuillez réessayer.",
      });
      setIsSubmitting(false);
    }
  };

  if (!user) return null;

  return (
    <main className="min-h-[100svh] bg-background flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-4xl">
        <div className="mb-6 flex justify-center">
          <BrandLogo />
        </div>
        {/* Progress indicator */}
        <ol aria-label="Étapes" className="flex items-center justify-center gap-2 mb-8">
          {STEPS.map((s, i) => (
            <li key={s} className="flex items-center gap-2" aria-current={step === s ? "step" : undefined}>
              <span
                className={cn(
                  "w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold tabular-nums transition-colors",
                  STEPS.indexOf(step) >= i ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                )}
              >
                <span className="sr-only">Étape </span>{i + 1}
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
              <h1 className="page-title">
                Bienvenue sur MakitiPlus !
              </h1>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-muted-foreground">
                Votre compte a été créé avec succès. MakitiPlus est la caisse
                intelligente et offline-first conçue pour les boutiques et
                commerces en Afrique.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
                <div className="p-3 rounded-lg border border-border bg-muted/40">
                  <p className="font-medium text-sm">POS rapide</p>
                  <p className="text-xs text-muted-foreground">Encaissez en quelques secondes</p>
                </div>
                <div className="p-3 rounded-lg border border-border bg-muted/40">
                  <p className="font-medium text-sm">Gestion stock</p>
                  <p className="text-xs text-muted-foreground">Suivez votre inventaire en temps réel</p>
                </div>
                <div className="p-3 rounded-lg border border-border bg-muted/40">
                  <p className="font-medium text-sm">Mode offline</p>
                  <p className="text-xs text-muted-foreground">Fonctionne sans internet</p>
                </div>
              </div>
              <p className="text-sm text-muted-foreground">
                Choisissez maintenant le plan adapté à votre activité.
              </p>
            </CardContent>
            <CardFooter className="justify-center">
              <Button size="lg" onClick={() => setStep("plan")} className="gap-2">
                Choisir mon plan
                <ArrowRight className="h-4 w-4" />
              </Button>
            </CardFooter>
          </Card>
        )}

        {/* Step 2: Plan Selection */}
        {step === "plan" && (
          <div className="space-y-6">
            <div className="text-center">
              <h1 className="page-title">Choisissez votre plan</h1>
              <p className="text-muted-foreground mt-1">
                Sélectionnez le plan adapté à votre activité
              </p>
            </div>

            {plansLoading ? (
              <div className="flex justify-center py-12">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
              </div>
            ) : (
              <div className="grid md:grid-cols-2 gap-4 lg:gap-6">
                {plans?.map((plan) => {
                  const isSelected = selectedPlan === plan.id;
                  const isPopular = plan.id === "croissance";

                  const features = [
                    { label: `${plan.max_stores === null ? "Illimitées" : plan.max_stores} boutique${plan.max_stores !== 1 ? "s" : ""}`, included: true },
                    { label: `${plan.max_users === null ? "Illimités" : plan.max_users} utilisateur${plan.max_users !== 1 ? "s" : ""}`, included: true },
                    { label: `${plan.max_products === null ? "Illimités" : plan.max_products} produit${plan.max_products !== 1 ? "s" : ""}`, included: true },
                    { label: FEATURE_LABELS.has_advanced_reports, included: plan.has_advanced_reports },
                    { label: FEATURE_LABELS.has_exports, included: plan.has_exports },
                    { label: FEATURE_LABELS.has_supplier_management, included: plan.has_supplier_management },
                    { label: FEATURE_LABELS.has_custom_branding, included: plan.has_custom_branding },
                    { label: FEATURE_LABELS.has_multi_currency, included: plan.has_multi_currency },
                    { label: FEATURE_LABELS.has_api_access, included: plan.has_api_access },
                    { label: FEATURE_LABELS.has_ai_assistant, included: plan.has_ai_assistant },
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
                          Populaire
                        </Badge>
                      )}

                      <CardHeader className="text-center pb-2">
                        <div className="mx-auto mb-2">
                          {PLAN_ICONS[plan.id]}
                        </div>
                        <CardTitle className="text-xl">{plan.name}</CardTitle>
                        <p className="text-xs text-muted-foreground">
                          {PLAN_DESCRIPTIONS[plan.id]}
                        </p>
                      </CardHeader>

                      <CardContent className="flex-1">
                        {/* Price */}
                        <div className="text-center mb-4">
                          {plan.price_monthly === 0 ? (
                            <span className="text-3xl font-bold">Gratuit</span>
                          ) : (
                            <div>
                              <span className="text-3xl font-bold tabular-nums [overflow-wrap:anywhere]">{formatConvertedPrice(plan.price_monthly, plan.currency)}</span>
                              <span className="text-muted-foreground">/mois</span>
                              {plan.price_yearly && (
                                <p className="text-xs text-muted-foreground mt-1">
                                  {formatConvertedPrice(plan.price_yearly, plan.currency)}/an — économisez 2 mois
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
                          {isSelected ? "Sélectionné" : "Choisir"}
                        </Button>
                      </CardFooter>
                    </Card>
                  );
                })}
              </div>
            )}

            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
              <Button variant="outline" onClick={() => setStep("welcome")} className="gap-2">
                <ArrowLeft className="h-4 w-4" />
                Retour
              </Button>
              <Button
                onClick={handleSelectPlan}
                disabled={isSubmitting || isStripeLoading || plansLoading}
                className="gap-2"
              >
                {isSubmitting || isStripeLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {isStripeLoading ? "Redirection vers le paiement..." : "Enregistrement..."}
                  </>
                ) : (
                  <>
                    Confirmer le plan
                    <ArrowRight className="h-4 w-4" />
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
              <h1 className="page-title">
                Tout est prêt !
              </h1>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-muted-foreground">
                Votre plan{" "}
                <strong>
                  {plans?.find((p) => p.id === selectedPlan)?.name || selectedPlan}
                </strong>{" "}
                a été sélectionné. Vous allez être redirigé vers Stripe pour finaliser le paiement.
                Votre abonnement sera activé dès la confirmation du paiement.
              </p>
            </CardContent>
            <CardFooter className="justify-center">
              <Button size="lg" onClick={handleSelectPlan} className="gap-2">
                Continuer vers le paiement
                <ArrowRight className="h-4 w-4" />
              </Button>
            </CardFooter>
          </Card>
        )}
      </div>
    </main>
  );
}
