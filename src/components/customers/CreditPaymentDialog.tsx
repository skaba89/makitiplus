import { useState, useMemo } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useCurrency } from "@/hooks/useCurrency";
import { useDemo } from "@/contexts/DemoContext";
import { reportError } from "@/lib/sentry";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { Customer } from "@/types";
import { validateCreditPayment, formatErrors } from "@/lib/schemas";
import { applyPartialPayment } from "@/lib/creditSchedule";

interface Props {
  customer: Customer | null;
  isOpen: boolean;
  onClose: () => void;
  onViewHistory?: () => void;
}

export const CreditPaymentDialog = ({ customer, isOpen, onClose, onViewHistory }: Props) => {
  useAuth();
  const { toast } = useToast();
  const { formatPrice } = useCurrency();
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");

  const totalCredit = Number(customer?.total_credit ?? 0);

  const quickAmounts = useMemo(() => {
    if (totalCredit <= 0) return [];
    const amounts = [totalCredit];
    if (totalCredit > 5000) amounts.push(Math.ceil(totalCredit / 5000) * 5000);
    if (totalCredit > 10000) amounts.push(Math.ceil(totalCredit / 10000) * 10000);
    if (totalCredit > 500) amounts.push(500);
    if (totalCredit > 1000) amounts.push(1000);
    if (totalCredit > 2000) amounts.push(2000);
    if (totalCredit > 5000) amounts.push(5000);
    if (totalCredit > 10000) amounts.push(10000);
    // Unique, sorted, and not exceeding total
    return [...new Set(amounts)]
      .filter((a) => a > 0 && a <= totalCredit)
      .sort((a, b) => a - b)
      .slice(0, 5);
  }, [totalCredit]);

  const { blockMutation } = useDemo();
  const { t } = useTranslation("customers");
  const { t: tCommon } = useTranslation("common");

  const paymentMutation = useMutation({
    mutationFn: async () => {
      if (!customer) throw new Error(t("payment.error"));
      const numAmount = Number(amount);
      if (!Number.isSafeInteger(numAmount) || numAmount <= 0) {
        throw new Error(t("payment.invalidAmount"));
      }
      if (numAmount > Number(customer.total_credit)) {
        throw new Error(t("payment.exceeds"));
      }

      // MED-6 fix : valider les données de paiement avant envoi au backend.
      // Empêche les montants NaN/négatifs/géants, les descriptions trop longues,
      // et les customer_id malformés. La validation runtime existante reste
      // en place (defense-in-depth).
      const validation = validateCreditPayment({
        customerId: customer.id,
        amount: numAmount,
        description: description || t("payment.descriptionPlaceholder"),
      });
      if (!validation.success) {
        throw new Error(formatErrors(validation.errors));
      }

      // Utiliser la RPC atomique process_credit_payment
      // Pas de fallback non-atomique : SELECT→UPDATE cause des incohérences
      // si deux paiements sont traités simultanément.
      const { error: rpcError } = await supabase.rpc("process_credit_payment", {
        p_customer_id: customer.id,
        p_amount: numAmount,
        p_description: description || t("payment.descriptionPlaceholder"),
      });
      if (rpcError) {
        throw new Error(rpcError.message);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      queryClient.invalidateQueries({ queryKey: ["customer-credits"] });
      queryClient.invalidateQueries({ queryKey: ["credit-receivables"] });
      toast({ title: t("payment.saved") });
      setAmount("");
      setDescription("");
      onClose();
    },
    onError: (error: unknown) => {
      reportError(error);
      const msg = error instanceof Error ? error.message : t("payment.error");
      toast({ variant: "destructive", title: t("toasts.genericErrorTitle"), description: msg });
    },
  });

  const parsedAmount = Number(amount);
  const openBalance = Number(customer?.total_credit ?? 0);
  let remainingAfterPayment: number | null = null;
  if (Number.isSafeInteger(parsedAmount) && parsedAmount > 0 && Number.isSafeInteger(openBalance)) {
    try {
      remainingAfterPayment = applyPartialPayment(openBalance, parsedAmount);
    } catch {
      remainingAfterPayment = null;
    }
  }

  if (!customer) return null;

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{t("payment.title", { name: customer.name })}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="p-4 bg-destructive/10 rounded-lg text-center">
            <p className="text-sm text-muted-foreground">{t("payment.outstanding")}</p>
            <p className="text-2xl font-bold text-destructive">{formatPrice(Number(customer.total_credit))}</p>
          </div>
          {onViewHistory && (
            <Button variant="link" size="sm" className="px-0" onClick={onViewHistory}>
              {t("payment.viewHistory")}
            </Button>
          )}
          <div className="space-y-2">
            <Label htmlFor="credit-payment-amount">{t("payment.amount")}</Label>
            <Input
              id="credit-payment-amount"
              type="number"
              min="1"
              step="1"
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
              className="text-lg"
            />
            {quickAmounts.length > 0 && (
              <div className="flex gap-2 flex-wrap">
                {quickAmounts.map((qa) => (
                  <Button
                    key={qa}
                    variant={parseFloat(amount) === qa ? "default" : "outline"}
                    size="sm"
                    onClick={() => setAmount(String(qa))}
                    className="text-xs"
                  >
                    {formatPrice(qa)}
                  </Button>
                ))}
              </div>
            )}
          </div>
          {remainingAfterPayment !== null && (
            <div className="p-3 bg-muted rounded-lg text-sm">
              <span className="text-muted-foreground">{t("payment.remaining")} : </span>
              <span className="font-bold">{formatPrice(remainingAfterPayment)}</span>
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="credit-payment-description">{t("payment.description")}</Label>
            <Input
              id="credit-payment-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("payment.descriptionPlaceholder")}
            />
          </div>
          <Button
            onClick={() => { if (blockMutation(tCommon("demo.actions.recordCreditPayment"))) return; paymentMutation.mutate(); }}
            className="w-full"
            disabled={paymentMutation.isPending || !amount}
          >
            {t("payment.submit")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
