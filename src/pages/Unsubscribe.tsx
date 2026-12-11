import { FormEvent, useState } from "react";
import { useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
    <main className="min-h-screen bg-background px-4 py-16">
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <div className="mb-3 flex gap-2">
            <Button type="button" variant={i18n.language.startsWith("en") ? "outline" : "default"} onClick={() => void i18n.changeLanguage("fr")}>{t("states.languageFr")}</Button>
            <Button type="button" variant={i18n.language.startsWith("en") ? "default" : "outline"} onClick={() => void i18n.changeLanguage("en")}>{t("states.languageEn")}</Button>
          </div>
          <CardTitle>{t("unsubscribe.title")}</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="mb-4 text-sm text-muted-foreground">{t("unsubscribe.body")}</p>
          {state === "idle" && (
            <form onSubmit={confirm}>
              <Button type="submit" disabled={pending || !token}>{t("unsubscribe.confirm")}</Button>
            </form>
          )}
          {state === "done" && <p>{t("unsubscribe.done")}</p>}
          {state === "failed" && <p>{token && token.length >= 32 ? t("unsubscribe.failed") : t("unsubscribe.missing")}</p>}
        </CardContent>
      </Card>
    </main>
  );
}
