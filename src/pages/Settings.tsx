import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useDemo } from "@/contexts/DemoContext";
import { DashboardLayout } from "@/components/dashboard/DashboardLayout";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { Loader2, Store, MapPin, Globe, Smartphone, Nfc, Palette, CreditCard } from "lucide-react";
import { CountryFlag } from "@/components/ui/country-flag";
import StoreCustomization from "@/components/settings/StoreCustomization";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { COUNTRIES, getCountryByCode, DEFAULT_CURRENCY } from "@/utils/currencies";
import { CurrencySelector } from "@/components/ui/currency-selector";
import { LanguageSelector } from "@/components/ui/language-selector";
import { useCurrency } from "@/hooks/useCurrency";
import { TaxSettingsCard } from "@/components/settings/TaxSettingsCard";
import { FeatureGate } from "@/components/saas/PlanLimitGuard";
import { SubscriptionCard } from "@/components/settings/SubscriptionCard";
import { DataExportCard } from "@/components/settings/DataExportCard";
import { PublicCatalogCard } from "@/components/settings/PublicCatalogCard";
import { reportError } from "@/lib/sentry";
import { extractErrorMessage } from "@/lib/extractErrorMessage";

const Settings = () => {
  const { user, profile, refreshProfile } = useAuth();
  const { toast } = useToast();
  const { blockMutation } = useDemo();
  const { t } = useTranslation("common");
  const queryClient = useQueryClient();
  const { currency } = useCurrency();

  const [formData, setFormData] = useState({
    business_name: "",
    owner_name: "",
    phone: "",
    address: "",
    city: "",
    country: "GN",
  });

  const [nfcEnabled, setNfcEnabled] = useState(profile?.nfc_enabled ?? false);
  const [nfcSupported, setNfcSupported] = useState(false);
  const [activeTab, setActiveTab] = useState<"general" | "branding" | "subscription">("general");

  useEffect(() => {
    if (profile) {
      setFormData({
        business_name: profile.business_name || "",
        owner_name: profile.owner_name || "",
        phone: profile.phone || "",
        address: profile.address || "",
        city: profile.city || "",
        country: profile.country?.length === 2 ? profile.country : "GN",
      });
      setNfcEnabled(profile.nfc_enabled ?? false);
    }
  }, [profile]);

  // Check NFC support
  useEffect(() => {
    if ("NDEFReader" in window) {
      setNfcSupported(true);
    }
  }, []);

  const updateProfileMutation = useMutation({
    mutationFn: async (data: typeof formData) => {
      const selectedCountry = getCountryByCode(data.country);
      const { error } = await supabase
        .from("profiles")
        .update({
          business_name: data.business_name,
          owner_name: data.owner_name,
          phone: data.phone,
          address: data.address,
          city: data.city,
          country: data.country,
          currency: selectedCountry?.currency.code || DEFAULT_CURRENCY.code,
        })
        .eq("user_id", user?.id ?? "");

      if (error) {
        toast({ variant: "destructive", title: "Erreur", description: "Impossible de sauvegarder les paramètres" });
        return;
      }
    },
    onSuccess: async () => {
      await refreshProfile();
      toast({
        title: "Paramètres enregistrés",
        description: "Les informations de votre boutique ont été mises à jour",
      });
    },
    onError: (error) => {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: "Impossible de sauvegarder les paramètres",
      });
      reportError(error instanceof Error ? error : new Error(extractErrorMessage(error)));
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (blockMutation(t("demo.actions.editSettings"))) return;
    updateProfileMutation.mutate(formData);
  };

  const handleNfcToggle = async (checked: boolean) => {
    if (checked && nfcSupported) {
      try {
        // Request NFC permission
        const NDEFReaderCtor = window.NDEFReader;
        if (!NDEFReaderCtor) throw new Error("NDEFReader not available");
        const ndef = new NDEFReaderCtor();
        await ndef.scan();
      } catch (error) {
        reportError(error instanceof Error ? error : new Error(extractErrorMessage(error)));
        toast({
          variant: "destructive",
          title: "Erreur NFC",
          description: "Impossible d'activer le NFC. Vérifiez les permissions.",
        });
        return;
      }
    }

    // Persist NFC preference to Supabase
    try {
      const { error } = await supabase
        .from("profiles")
        .update({ nfc_enabled: checked })
        .eq("user_id", user?.id ?? "");
      if (error) throw error;
      setNfcEnabled(checked);
      queryClient.invalidateQueries({ queryKey: ["profile"] });
      toast({
        title: checked ? "NFC activé" : "NFC désactivé",
        description: checked
          ? "Le paiement sans contact est maintenant disponible"
          : "Le paiement sans contact a été désactivé",
      });
    } catch (error) {
      reportError(error instanceof Error ? error : new Error(extractErrorMessage(error)));
      toast({
        variant: "destructive",
        title: "Erreur",
        description: "Impossible de sauvegarder la préférence NFC",
      });
    }
  };

  const selectedCountryData = getCountryByCode(formData.country);

  return (
    <DashboardLayout>
      <div className="space-y-6 max-w-4xl mx-auto">
        {/* Header */}
        <div>
          <h1 className="page-title">Paramètres</h1>
          <p className="text-muted-foreground">
            Configurez les informations de votre boutique
          </p>
        </div>

        {/* Tab Switcher */}
        <div className="flex flex-wrap gap-1 p-1 bg-muted rounded-xl">
          <button
            onClick={() => setActiveTab("general")}
            className={`flex items-center justify-center gap-2 flex-1 min-w-[6rem] px-2 sm:px-4 py-2.5 rounded-lg text-sm font-medium transition-colors motion-reduce:transition-none ${
              activeTab === "general"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Store className="h-4 w-4" />
            <span className="hidden sm:inline">Général</span>
            <span className="sm:hidden">Général</span>
          </button>
          <button
            onClick={() => setActiveTab("branding")}
            className={`flex items-center justify-center gap-2 flex-1 min-w-[6rem] px-2 sm:px-4 py-2.5 rounded-lg text-sm font-medium transition-colors motion-reduce:transition-none ${
              activeTab === "branding"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Palette className="h-4 w-4" />
            <span className="hidden sm:inline">Personnalisation</span>
            <span className="sm:hidden">Style</span>
            <FeatureGate feature="custom_branding" fallback={<span className="text-xs">(Pro)</span>}>
              <span />
            </FeatureGate>
          </button>
          <button
            onClick={() => setActiveTab("subscription")}
            className={`flex items-center justify-center gap-2 flex-1 min-w-[6rem] px-2 sm:px-4 py-2.5 rounded-lg text-sm font-medium transition-colors motion-reduce:transition-none ${
              activeTab === "subscription"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <CreditCard className="h-4 w-4" />
            <span className="hidden sm:inline">Abonnement</span>
            <span className="sm:hidden">Abo</span>
          </button>
        </div>

        {activeTab === "general" ? (
          <div className="space-y-6">
            <form onSubmit={handleSubmit} className="space-y-6">
              {/* Business Info */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Store className="h-5 w-5" />
                    Informations de la boutique
                  </CardTitle>
                  <CardDescription>
                    Ces informations apparaîtront sur vos tickets de caisse
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="business_name">Nom de la boutique</Label>
                      <Input
                        id="business_name"
                        value={formData.business_name}
                        onChange={(e) =>
                          setFormData({ ...formData, business_name: e.target.value })
                        }
                        placeholder="Ma Boutique"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="owner_name">Nom du propriétaire</Label>
                      <Input
                        id="owner_name"
                        value={formData.owner_name}
                        onChange={(e) =>
                          setFormData({ ...formData, owner_name: e.target.value })
                        }
                        placeholder="Votre nom"
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="phone">Téléphone</Label>
                    <div className="flex gap-2">
                      <div className="w-24 shrink-0 flex items-center justify-center px-3 bg-muted rounded-lg text-sm font-medium">
                        {selectedCountryData?.phoneCode}
                      </div>
                      <Input
                        id="phone"
                        value={formData.phone}
                        onChange={(e) =>
                          setFormData({ ...formData, phone: e.target.value })
                        }
                        placeholder="77 000 00 00"
                        className="flex-1"
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Location & Currency */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Globe className="h-5 w-5" />
                    Pays et devise
                  </CardTitle>
                  <CardDescription>
                    Sélectionnez votre pays et votre devise pour les prix et tickets
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="settings-country">Pays</Label>
                      <Select
                        value={formData.country}
                        onValueChange={(value) =>
                          setFormData({ ...formData, country: value })
                        }
                      >
                        <SelectTrigger id="settings-country">
                          <SelectValue placeholder="Sélectionner un pays" />
                        </SelectTrigger>
                        <SelectContent className="max-h-60">
                          {COUNTRIES.map((country) => (
                            <SelectItem key={country.code} value={country.code}>
                              <span className="flex items-center gap-2">
                                <CountryFlag countryCode={country.code} size="sm" />
                                <span>{country.name}</span>
                              </span>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <FeatureGate feature="multi_currency" fallback={<Input value={currency.code} disabled className="bg-muted" />}>
                      <CurrencySelector variant="full" />
                    </FeatureGate>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="settings-language">Langue</Label>
                    <LanguageSelector id="settings-language" />
                  </div>

                  {/* Mobile Payments Available */}
                  {selectedCountryData && selectedCountryData.mobilePayments.length > 0 && (
                    <div className="space-y-2">
                      <Label>Paiements mobiles disponibles</Label>
                      <div className="flex flex-wrap gap-2">
                        {selectedCountryData.mobilePayments.map((payment) => (
                          <span
                            key={payment}
                            className="inline-flex items-center gap-1 px-3 py-1 bg-primary/10 text-primary rounded-full text-sm font-medium"
                          >
                            <Smartphone className="h-3 w-3" />
                            {payment === "wave" && "Wave"}
                            {payment === "orange_money" && "Orange Money"}
                            {payment === "mtn_money" && "MTN Money"}
                            {payment === "moov_money" && "Moov Money"}
                            {payment === "mpesa" && "M-Pesa"}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Address */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <MapPin className="h-5 w-5" />
                    Adresse
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="address">Adresse</Label>
                    <Input
                      id="address"
                      value={formData.address}
                      onChange={(e) =>
                        setFormData({ ...formData, address: e.target.value })
                      }
                      placeholder="Rue, quartier..."
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="city">Ville</Label>
                    <Input
                      id="city"
                      value={formData.city}
                      onChange={(e) =>
                        setFormData({ ...formData, city: e.target.value })
                      }
                      placeholder="Conakry"
                    />
                  </div>
                </CardContent>
              </Card>

              {/* NFC Payment */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Nfc className="h-5 w-5" />
                    Paiement sans contact (NFC)
                  </CardTitle>
                  <CardDescription>
                    Acceptez les paiements par téléphone via NFC
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-1">
                      <p id="nfc-label" className="font-medium">Activer le NFC</p>
                      <p className="text-sm text-muted-foreground">
                        {nfcSupported
                          ? "Votre appareil supporte le NFC"
                          : "Votre appareil ne supporte pas le NFC"}
                      </p>
                    </div>
                    <Switch
                      checked={nfcEnabled}
                      onCheckedChange={handleNfcToggle}
                      disabled={!nfcSupported}
                      aria-labelledby="nfc-label"
                    />
                  </div>
                  {nfcEnabled && (
                    <div className="mt-4 p-4 bg-success/10 rounded-lg">
                      <p className="text-sm text-success font-medium">
                        NFC activé - Prêt à recevoir des paiements sans contact
                      </p>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Save Button */}
              <Button
                type="submit"
                className="w-full"
                size="lg"
                disabled={updateProfileMutation.isPending}
              >
                {updateProfileMutation.isPending ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Enregistrement...
                  </>
                ) : (
                  "Enregistrer les paramètres"
                )}
              </Button>
            </form>

            <TaxSettingsCard />

            <PublicCatalogCard />

            <DataExportCard />
          </div>
        ) : activeTab === "branding" ? (
          <FeatureGate
            feature="custom_branding"
            fallback={
              <div className="flex flex-col items-center justify-center py-20 text-center">
                <Palette className="h-12 w-12 text-muted-foreground mb-4" />
                <h2 className="text-xl font-bold mb-2">Personnalisation</h2>
                <p className="text-muted-foreground max-w-md mb-6">
                  La personnalisation de marque est disponible à partir du plan Croissance.
                  Upgradez pour personnaliser votre expérience.
                </p>
                <Button onClick={() => setActiveTab("subscription")}>
                  Voir les abonnements
                </Button>
              </div>
            }
          >
            <StoreCustomization />
          </FeatureGate>
        ) : (
          <div className="space-y-6">
            <SubscriptionCard />
          </div>
        )}
      </div>
    </DashboardLayout>
  );
};

export default Settings;
