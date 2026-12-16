import { useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import i18n from "@/i18n/config";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { Loader2, Store, User, Phone, Mail, Lock, Shield, KeyRound, CheckCircle2, Eye, EyeOff, Package, ReceiptText, BarChart3 } from "lucide-react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { PasswordStrengthMeter } from "@/components/users/PasswordStrengthMeter";
import { checkPassword } from "@/lib/passwordPolicy";
import { reportError } from "@/lib/sentry";
import { extractErrorMessage } from "@/lib/extractErrorMessage";
import { EdgeFunctionResponse, ADMIN_ROLES } from "@/types";

// Construits à l'appel (pas au chargement du module) pour refléter la
// langue active au moment de la validation — le singleton i18n est utilisé
// directement plutôt que useTranslation(), indisponible en dehors du composant.
const buildLoginSchema = () =>
  z.object({
    email: z.string().email(i18n.t("auth:validation.emailInvalid")),
    password: z.string().min(6, i18n.t("auth:validation.passwordMinLength")),
  });

const buildSignupSchema = () =>
  z.object({
    email: z.string().email(i18n.t("auth:validation.emailInvalid")),
    password: z.string().min(6, i18n.t("auth:validation.passwordMinLength")),
    businessName: z.string().min(2, i18n.t("auth:validation.businessNameRequired")),
    ownerName: z.string().min(2, i18n.t("auth:validation.ownerNameRequired")),
    phone: z.string().optional(),
  });

const getAuthErrorMessage = (error: unknown): string => {
  const rawMessage = error instanceof Error ? error.message : extractErrorMessage(error);
  const message = rawMessage || i18n.t("auth:errors.generic");

  if (/Invalid login credentials/i.test(message)) {
    return i18n.t("auth:errors.invalidCredentials");
  }

  if (/Email not confirmed/i.test(message)) {
    return i18n.t("auth:errors.emailNotConfirmed");
  }

  if (/Failed to fetch|NetworkError|ERR_CONNECTION_TIMED_OUT|timeout|Load failed|fetch/i.test(message)) {
    return i18n.t("auth:errors.networkError");
  }

  if (/r[oô]le|role|user_roles|profile|profiles|permission denied|42501|406|RLS/i.test(message)) {
    return i18n.t("auth:errors.roleError", { message });
  }

  if (/User already registered/i.test(message)) {
    return i18n.t("auth:errors.userExists");
  }

  return message;
};

const Auth = () => {
  const { t } = useTranslation("auth");
  const navigate = useNavigate();
  const { signIn, signUp } = useAuth();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const resetToken = searchParams.get("reset_token");

  const [isLoading, setIsLoading] = useState(false);
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [activeTab, setActiveTab] = useState("login");
  const [adminExists, setAdminExists] = useState<boolean | null>(null);

  // Reset (redemption) state
  const [resetPwd, setResetPwd] = useState("");
  const [resetPwd2, setResetPwd2] = useState("");
  const [resetSubmitting, setResetSubmitting] = useState(false);
  const [resetDone, setResetDone] = useState(false);

  // Login form state
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");

  // Signup form state (only for first super admin)
  const [signupEmail, setSignupEmail] = useState("");
  const [signupPassword, setSignupPassword] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [phone, setPhone] = useState("");

  useEffect(() => {
    // Check if a super admin already exists
    const checkAdmin = async () => {
      const { data, error } = await supabase.rpc("admin_exists");
      if (!error) {
        setAdminExists(data === true);
        if (data === true) setActiveTab("login");
        else setActiveTab("signup");
      } else {
        setAdminExists(true); // safer fallback: hide signup
      }
    };
    checkAdmin();
  }, []);

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetToken) return;
    if (resetPwd !== resetPwd2) {
      toast({ variant: "destructive", title: t("errors.genericErrorTitle"), description: t("errors.passwordMismatch") });
      return;
    }
    const check = checkPassword(resetPwd);
    if (!check.ok) {
      toast({ variant: "destructive", title: t("errors.passwordPolicyTitle"), description: check.errors.join(" • ") });
      return;
    }
    setResetSubmitting(true);
    try {
      const { data, error } = await supabase.functions.invoke("redeem-reset-token", {
        body: { token: resetToken, newPassword: resetPwd },
      });
      const fnData = data as EdgeFunctionResponse | undefined;
      if (error || fnData?.error) {
        throw new Error(fnData?.error || error?.message || t("errors.genericErrorTitle"));
      }
      setResetDone(true);
      toast({ title: t("success.passwordUpdatedTitle"), description: t("success.passwordUpdatedDesc") });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      reportError(err instanceof Error ? err : new Error(String(err)));
      toast({ variant: "destructive", title: t("errors.invalidLinkTitle"), description: message });
    } finally {
      setResetSubmitting(false);
    }
  };

  const clearResetToken = () => {
    searchParams.delete("reset_token");
    setSearchParams(searchParams, { replace: true });
    setResetDone(false);
    setResetPwd("");
    setResetPwd2("");
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);

    try {
      const validation = buildLoginSchema().safeParse({
        email: loginEmail,
        password: loginPassword,
      });

      if (!validation.success) {
        toast({
          variant: "destructive",
          title: t("errors.validationTitle"),
          description: validation.error.issues[0].message,
        });
        setIsLoading(false);
        return;
      }

      const { error } = await signIn(loginEmail, loginPassword);

      if (error) {
        toast({
          variant: "destructive",
          title: t("errors.loginErrorTitle"),
          description: getAuthErrorMessage(error),
        });
      } else {
        toast({
          title: t("success.loginTitle"),
          description: t("success.loginDesc"),
        });
        navigate("/dashboard");
      }
    } catch (error) {
      reportError(error instanceof Error ? error : new Error(extractErrorMessage(error)));
      toast({
        variant: "destructive",
        title: t("errors.loginErrorTitle"),
        description: getAuthErrorMessage(error),
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);

    try {
      // Valider la politique de mot de passe (min 8, maj, min, chiffre, symbole)
      const pwdCheck = checkPassword(signupPassword);
      if (!pwdCheck.ok) {
        toast({
          variant: "destructive",
          title: t("errors.passwordPolicyTitle"),
          description: pwdCheck.errors.join(" • "),
        });
        setIsLoading(false);
        return;
      }

      const validation = buildSignupSchema().safeParse({
        email: signupEmail,
        password: signupPassword,
        businessName,
        ownerName,
        phone,
      });

      if (!validation.success) {
        toast({
          variant: "destructive",
          title: t("errors.validationTitle"),
          description: validation.error.issues[0].message,
        });
        setIsLoading(false);
        return;
      }

      // Re-check admin existence to prevent race
      const { data: alreadyExists } = await supabase.rpc("admin_exists");
      if (alreadyExists === true) {
        toast({
          variant: "destructive",
          title: t("errors.signupClosedTitle"),
          description: t("errors.signupClosedDesc"),
        });
        setAdminExists(true);
        setActiveTab("login");
        setIsLoading(false);
        return;
      }

      const { error } = await signUp(signupEmail, signupPassword, {
        businessName,
        ownerName,
        phone,
        role: ADMIN_ROLES[0],
      });

      if (error) {
        toast({
          variant: "destructive",
          title: t("errors.signupErrorTitle"),
          description: getAuthErrorMessage(error),
        });
      } else {
        toast({
          title: t("success.signupTitle"),
          description: t("success.signupDesc"),
        });
        // Auto-confirm is enabled, sign in directly
        await signIn(signupEmail, signupPassword);
        navigate("/dashboard");
      }
    } catch (error) {
      reportError(error instanceof Error ? error : new Error(extractErrorMessage(error)));
      toast({
        variant: "destructive",
        title: t("errors.signupErrorTitle"),
        description: getAuthErrorMessage(error),
      });
    } finally {
      setIsLoading(false);
    }
  };

  // Render redemption screen when arriving via SMS magic link
  if (resetToken) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-background via-secondary/20 to-background flex items-center justify-center p-4">
        <div className="w-full max-w-md">
          <div className="text-center mb-8">
            <div className="w-16 h-16 rounded-2xl bg-hero-gradient flex items-center justify-center mx-auto mb-4">
              <KeyRound className="h-8 w-8 text-primary-foreground" />
            </div>
            <h1 className="text-2xl font-bold">{t("reset.title")}</h1>
            <p className="text-muted-foreground mt-2">
              {t("reset.subtitle")}
            </p>
          </div>

          <Card className="card-elevated">
            <CardContent className="pt-6">
              {resetDone ? (
                <div className="text-center space-y-4">
                  <CheckCircle2 className="h-12 w-12 text-primary mx-auto" />
                  <div>
                    <h2 className="font-semibold text-lg">{t("reset.doneTitle")}</h2>
                    <p className="text-sm text-muted-foreground mt-1">
                      {t("reset.doneDesc")}
                    </p>
                  </div>
                  <Button className="w-full" onClick={clearResetToken}>
                    {t("buttons.login")}
                  </Button>
                </div>
              ) : (
                <form onSubmit={handleResetSubmit} className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="reset-pwd">{t("reset.newPasswordLabel")}</Label>
                    <div className="relative">
                      <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="reset-pwd"
                        type="password"
                        value={resetPwd}
                        onChange={(e) => setResetPwd(e.target.value)}
                        className="h-12 rounded-xl border-input bg-card pl-10 text-foreground placeholder:text-muted-foreground focus-visible:ring-ring/25"
                        placeholder={t("reset.newPasswordPlaceholder")}
                        required
                        autoComplete="new-password"
                      />
                    </div>
                    <PasswordStrengthMeter password={resetPwd} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="reset-pwd2">{t("reset.confirmPasswordLabel")}</Label>
                    <div className="relative">
                      <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="reset-pwd2"
                        type="password"
                        value={resetPwd2}
                        onChange={(e) => setResetPwd2(e.target.value)}
                        className="h-12 rounded-xl border-input bg-card pl-10 text-foreground placeholder:text-muted-foreground focus-visible:ring-ring/25"
                        required
                        autoComplete="new-password"
                      />
                    </div>
                  </div>
                  <Button type="submit" className="w-full" size="lg" disabled={resetSubmitting}>
                    {resetSubmitting ? (
                      <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t("reset.submitting")}</>
                    ) : (
                      <>{t("reset.submitButton")}</>
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className="w-full"
                    onClick={clearResetToken}
                    disabled={resetSubmitting}
                  >
                    {t("reset.cancelButton")}
                  </Button>
                </form>
              )}
            </CardContent>
          </Card>

          <p className="text-center text-xs text-muted-foreground mt-6">
            {t("reset.footerNotice")}
          </p>
        </div>
      </div>
    );
  }

  return (
    <main className="min-h-[100svh] bg-background text-foreground lg:grid lg:grid-cols-[minmax(0,1.08fr)_minmax(25rem,0.92fr)]">
      <aside aria-labelledby="auth-brand-headline" className="relative hidden min-h-[100svh] flex-col justify-between overflow-hidden bg-sidebar px-10 py-10 text-white lg:flex xl:px-16 xl:py-12">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_15%_12%,hsl(var(--primary)/0.42),transparent_44%),radial-gradient(ellipse_at_90%_88%,hsl(var(--highlight)/0.16),transparent_36%)]" />
        <div aria-hidden="true" className="pointer-events-none absolute -right-48 top-1/4 h-[36rem] w-[36rem] rounded-full border border-white/[0.07]" />
        <div aria-hidden="true" className="pointer-events-none absolute -right-28 top-[31%] h-[26rem] w-[26rem] rounded-full border border-white/[0.06]" />
        <div className="relative z-10 flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary text-2xl font-bold text-primary-foreground shadow-lg shadow-black/15">M</div>
          <div>
            <span className="block text-lg font-semibold tracking-tight">MakitiPlus</span>
            <span className="block text-[11px] uppercase tracking-[0.18em] text-white/55">DSIG Consulting</span>
          </div>
        </div>
        <div className="relative z-10 my-14 max-w-2xl space-y-8">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.06] px-3 py-1.5 text-xs font-medium tracking-wide text-white/80">
            <span className="h-1.5 w-1.5 rounded-full bg-sidebar-primary" />
            {t("workspaceLabel")}
          </div>
          <div className="space-y-4">
            <h1 id="auth-brand-headline" className="max-w-xl text-4xl font-semibold leading-[1.12] tracking-tight xl:text-[3.4rem]">{t("heroHeadline")}</h1>
            <p className="max-w-lg text-base leading-7 text-white/70 xl:text-lg">{t("heroDescription")}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
            <div className="rounded-2xl border border-white/10 bg-white/[0.055] p-4">
              <ReceiptText aria-hidden="true" className="mb-3 h-5 w-5 text-sidebar-primary" />
              <p className="text-sm font-semibold">{t("featureSales")}</p>
              <p className="mt-1 text-xs leading-5 text-white/60">{t("featureSalesDescription")}</p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.055] p-4">
              <Package aria-hidden="true" className="mb-3 h-5 w-5 text-sidebar-primary" />
              <p className="text-sm font-semibold">{t("featureStock")}</p>
              <p className="mt-1 text-xs leading-5 text-white/60">{t("featureStockDescription")}</p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.055] p-4">
              <BarChart3 aria-hidden="true" className="mb-3 h-5 w-5 text-sidebar-primary" />
              <p className="text-sm font-semibold">{t("featureReports")}</p>
              <p className="mt-1 text-xs leading-5 text-white/60">{t("featureReportsDescription")}</p>
            </div>
          </div>
        </div>
        <div className="relative z-10 flex items-center justify-between gap-4 border-t border-white/10 pt-5 text-xs text-white/55">
          <span>DataSphere Innovation Guinée</span>
          <span className="text-right">Conakry · Guinée</span>
        </div>
      </aside>
      <section className="relative flex min-h-[100svh] min-w-0 items-center justify-center px-4 py-8 sm:px-8 sm:py-12 lg:px-12 xl:px-16">
      <div className="w-full max-w-[30rem]">
        <div className="mb-8 flex flex-col items-start gap-3 lg:hidden">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary text-xl font-bold text-primary-foreground shadow-md shadow-primary/15">M</div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-foreground">MakitiPlus</h1>
              <p className="text-[11px] uppercase tracking-[0.14em] text-muted-foreground">DSIG Consulting</p>
            </div>
          </div>
          <span className="rounded-full border border-border bg-card px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-primary">{t("workspaceLabel")}</span>
        </div>

        <Card className="overflow-hidden rounded-3xl border border-border bg-card shadow-[0_24px_70px_-38px_hsl(var(--brand-900)/0.38)]">
          <CardHeader className="px-6 pb-3 pt-7 text-left sm:px-8 sm:pt-8">
            <CardTitle className="text-2xl font-semibold tracking-tight text-foreground">{t("welcome")}</CardTitle>
            <CardDescription className="mt-1 text-sm leading-6 text-muted-foreground">
              {adminExists === false
                ? t("welcomeSuperAdminDesc")
                : t("welcomeLoginDesc")}
            </CardDescription>
          </CardHeader>
          <CardContent className="px-6 pb-7 sm:px-8 sm:pb-8">
            <Tabs value={activeTab} onValueChange={setActiveTab}>
              <TabsList className={`mb-6 grid h-12 w-full rounded-xl bg-muted p-1 ${adminExists === false ? "grid-cols-2" : "grid-cols-1"}`}>
                <TabsTrigger className="rounded-lg text-sm font-medium text-muted-foreground data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-sm" value="login">{t("tabs.login")}</TabsTrigger>
                {adminExists === false && (
                  <TabsTrigger className="rounded-lg text-sm font-medium text-muted-foreground data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-sm" value="signup">{t("tabs.signup")}</TabsTrigger>
                )}
              </TabsList>

              <TabsContent value="login">
                <form onSubmit={handleLogin} className="space-y-5">
                  <div className="space-y-2">
                    <Label className="text-sm font-medium text-foreground" htmlFor="login-email">{t("fields.email")}</Label>
                    <div className="relative">
                      <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="login-email"
                        autoComplete="username"
                        autoCapitalize="none"
                        spellCheck={false}
                        type="email"
                        placeholder={t("placeholders.email")}
                        value={loginEmail}
                        onChange={(e) => setLoginEmail(e.target.value)}
                        className="h-12 rounded-xl border-input bg-card pl-10 text-foreground placeholder:text-muted-foreground focus-visible:ring-ring/25"
                        required
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-sm font-medium text-foreground" htmlFor="login-password">{t("fields.password")}</Label>
                    <div className="relative">
                      <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="login-password"
                        autoComplete="current-password"
                        type={showLoginPassword ? "text" : "password"}
                        placeholder={t("placeholders.password")}
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        className="h-12 rounded-xl border-input bg-card pl-10 pr-12 text-foreground placeholder:text-muted-foreground focus-visible:ring-ring/25"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPassword((visible) => !visible)}
                        aria-label={showLoginPassword ? t("hidePassword") : t("showPassword")}
                        className="absolute right-2 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {showLoginPassword ? <EyeOff aria-hidden="true" className="h-4 w-4" /> : <Eye aria-hidden="true" className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <Button
                    type="submit"
                    className="h-12 w-full rounded-xl bg-primary text-sm font-semibold text-primary-foreground shadow-lg shadow-primary/15 transition-all hover:bg-primary/90 hover:shadow-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    size="lg"
                    disabled={isLoading}
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        {t("buttons.loggingIn")}
                      </>
                    ) : (
                      t("buttons.login")
                    )}
                  </Button>
                </form>
              </TabsContent>

              <TabsContent value="signup">
                <form onSubmit={handleSignup} className="space-y-5">
                  <div className="space-y-2">
                    <Label htmlFor="signup-email">{t("fields.email")}</Label>
                    <div className="relative">
                      <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="signup-email"
                        autoComplete="email"
                        type="email"
                        placeholder={t("placeholders.email")}
                        value={signupEmail}
                        onChange={(e) => setSignupEmail(e.target.value)}
                        className="h-12 rounded-xl border-input bg-card pl-10 text-foreground placeholder:text-muted-foreground focus-visible:ring-ring/25"
                        required
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="signup-password">{t("fields.password")}</Label>
                    <div className="relative">
                      <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="signup-password"
                        autoComplete="new-password"
                        type="password"
                        placeholder={t("placeholders.password")}
                        value={signupPassword}
                        onChange={(e) => setSignupPassword(e.target.value)}
                        className="h-12 rounded-xl border-input bg-card pl-10 text-foreground placeholder:text-muted-foreground focus-visible:ring-ring/25"
                        required
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="business-name">{t("fields.businessName")}</Label>
                    <div className="relative">
                      <Store className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="business-name"
                        type="text"
                        placeholder={t("placeholders.businessName")}
                        value={businessName}
                        onChange={(e) => setBusinessName(e.target.value)}
                        className="h-12 rounded-xl border-input bg-card pl-10 text-foreground placeholder:text-muted-foreground focus-visible:ring-ring/25"
                        required
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="owner-name">{t("fields.ownerName")}</Label>
                    <div className="relative">
                      <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="owner-name"
                        type="text"
                        placeholder={t("placeholders.ownerName")}
                        value={ownerName}
                        onChange={(e) => setOwnerName(e.target.value)}
                        className="h-12 rounded-xl border-input bg-card pl-10 text-foreground placeholder:text-muted-foreground focus-visible:ring-ring/25"
                        required
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="phone">{t("fields.phone")}</Label>
                    <div className="relative">
                      <Phone className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="phone"
                        autoComplete="tel"
                        type="tel"
                        placeholder={t("placeholders.phone")}
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        className="h-12 rounded-xl border-input bg-card pl-10 text-foreground placeholder:text-muted-foreground focus-visible:ring-ring/25"
                      />
                    </div>
                  </div>

                  <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 flex items-start gap-2">
                    <Shield className="h-4 w-4 text-primary mt-0.5 shrink-0" />
                    <p className="text-xs text-muted-foreground">
                      {t("superAdminNoticePrefix")}<strong className="text-foreground">{t("superAdminNoticeStrong")}</strong>{t("superAdminNoticeSuffix")}
                    </p>
                  </div>

                  <Button
                    type="submit"
                    className="h-12 w-full rounded-xl bg-primary text-sm font-semibold text-primary-foreground shadow-lg shadow-primary/15 transition-all hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    size="lg"
                    disabled={isLoading}
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        {t("buttons.signingUp")}
                      </>
                    ) : (
                      t("buttons.signup")
                    )}
                  </Button>
                </form>
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>

        <p className="mx-auto mt-6 max-w-sm text-center text-xs leading-5 text-muted-foreground">
          {t("termsNotice")}
        </p>
      </div>
      </section>
    </main>
  );
};

export default Auth;
