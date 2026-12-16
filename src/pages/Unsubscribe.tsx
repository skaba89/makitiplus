import { FormEvent, useState } from "react";
import { useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { BrandLogo } from "@/components/shared/BrandMark";
import { supabase } from "@/integrations/supabase/client";
import i18n from "@/i18n/config";

export default function Unsubscribe() {
  const { token } = useParams();
  const { t } = useTranslation("reminders");
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  const [pending, setPending] = useState(false);

  const confirm = async (event: FormEvent) => {
    event.preventDefault();
    if (!token || token.length < 32) {
      setState("failed");
      return;
    }
    setPending(true);
    const { error } = await supabase.rpc("unsubscribe_message_consent", { p_token: token });
    setPending(false);
    setState(error ? "failed" : "done");
  };

  return (
    <main className="min-h-[100svh] bg-background px-4 py-12 sm:py-16">
      <div className="mx-auto mb-8 flex max-w-lg justify-center">
        <BrandLogo />
      </div>
      <Card className="mx-auto max-w-lg rounded-2xl">
        <CardHeader>
          <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Langue / Language">
            <Button type="button" aria-pressed={!i18n.language.startsWith("en")} variant={i18n.language.startsWith("en") ? "outline" : "default"} onClick={() => void i18n.changeLanguage("fr")}>{t("states.languageFr")}</Button>
            <Button type="button" aria-pressed={i18n.language.startsWith("en")} variant={i18n.language.startsWith("en") ? "default" : "outline"} onClick={() => void i18n.changeLanguage("en")}>{t("states.languageEn")}</Button>
          </div>
          <h1 className="text-xl font-extrabold tracking-tight sm:text-2xl">{t("unsubscribe.title")}</h1>
        </CardHeader>
        <CardContent>
          <p className="mb-4 text-sm text-muted-foreground">{t("unsubscribe.body")}</p>
          {state === "idle" && (
            <form onSubmit={confirm}>
              <Button type="submit" disabled={pending || !token}>{t("unsubscribe.confirm")}</Button>
            </form>
          )}
          {state === "done" && <p role="status" className="rounded-lg bg-success-soft p-3 font-medium text-success">{t("unsubscribe.done")}</p>}
          {state === "failed" && <p role="alert" className="rounded-lg bg-destructive-soft p-3 font-medium text-destructive">{token && token.length >= 32 ? t("unsubscribe.failed") : t("unsubscribe.missing")}</p>}
        </CardContent>
      </Card>
    </main>
  );
}
