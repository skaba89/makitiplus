import { useState, useEffect } from "react";
import { LoyaltyRedeemPanel } from "@/components/pos/LoyaltyRedeemPanel";
import type { LoyaltyRedeem } from "@/lib/loyaltyRedeem";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { PaymentMethodMark } from "@/components/shared/PaymentMethodBadge";
import { sortPaymentMethods } from "@/components/shared/payment-methods";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import { Loader2, Banknote, Smartphone, CreditCard, Clock, AlertTriangle, Delete, Plus, Shuffle, Trash2 } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  MAX_SPLIT_LINES,
  SPLIT_ISSUE_MESSAGES,
  buildSplitPayload,
  initialSplitLines,
  isMobileMoney,
  isSplitMethod,
  nextAvailableMethod,
  settleOnLine,
  summarizeSplit,
  type SplitLine,
  type SplitMethod,
  type SplitPayload,
} from "@/lib/splitPayment";
import { Database } from "@/integrations/supabase/types";
import { useCurrency } from "@/hooks/useCurrency";

type PaymentMethod = Database["public"]["Enums"]["payment_method"];

// Modes de paiement mobile money : la référence/numéro de transaction envoyé
// par l'opérateur peut être saisie manuellement comme preuve de paiement
// (aucune intégration API réelle avec les opérateurs — voir la migration
// 20260731020000_add_mobile_money_payment_reference.sql).
const MOBILE_MONEY_METHODS = new Set<PaymentMethod>([
  "wave",
  "orange_money",
  "mtn_money",
  "moov_money",
  "mpesa",
]);

const MOBILE_MONEY_LABELS: Partial<Record<PaymentMethod, string>> = {
  wave: "Wave",
  orange_money: "Orange Money",
  mtn_money: "MTN Money",
  moov_money: "Moov Money",
  mpesa: "M-Pesa",
};

// Format de référence recommandé par opérateur -- indicatif uniquement
// (aucune validation stricte, aucune intégration API réelle avec les
// opérateurs), pour guider le vendeur vers le bon champ du SMS de
// confirmation reçu par le client. Audit final hardening (2e prompt, P1).
const MOBILE_MONEY_REFERENCE_HINTS: Partial<Record<PaymentMethod, string>> = {
  wave: "Ex : ID de transaction Wave (ex. TVXXXXXXXXXX)",
  orange_money: "Ex : référence SMS Orange Money (ex. MPXXXXXXXX)",
  mtn_money: "Ex : ID de transaction MTN MoMo (ex. XXXXXXXXXX)",
  moov_money: "Ex : référence SMS Moov Money",
  mpesa: "Ex : code de confirmation M-Pesa (ex. QXXXXXXXXX)",
};

interface POSPaymentDialogProps {
  isOpen: boolean;
  onClose: () => void;
  total: number;
  onConfirm: (
    paymentMethod: PaymentMethod,
    amountPaid: number,
    customerName?: string,
    customerPhone?: string,
    paymentReference?: string,
    /** Détail des moyens, uniquement pour paymentMethod === "mixed". */
    splitPayments?: SplitPayload["payments"],
    /** MKP-011 : points de fidélité utilisés en remise. */
    loyaltyRedeem?: LoyaltyRedeem
  ) => void;
  isLoading: boolean;
  /** Ref to expose the confirm handler for Ctrl+Enter keyboard shortcut */
  confirmRef?: React.MutableRefObject<(() => void) | null>;
  /** MKP-011 : connexion disponible (l'utilisation des points exige le serveur). */
  online?: boolean;
}

export const POSPaymentDialog = ({
  isOpen,
  onClose,
  total: grossTotal,
  onConfirm,
  isLoading,
  confirmRef,
  online = false,
}: POSPaymentDialogProps) => {
  const { formatPrice, availablePaymentMethods, phoneCode } = useCurrency();
  const { t } = useTranslation("pos");
  // Le premier appui sur le pavé remplace le montant pré-rempli au lieu de s'y ajouter.
  const [keypadTouched, setKeypadTouched] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const [amountPaid, setAmountPaid] = useState<number>(grossTotal);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [paymentReference, setPaymentReference] = useState("");
  const [splitLines, setSplitLines] = useState<SplitLine[]>([]);
  // MKP-011 : total à payer après remise fidélité ; tout le reste du
  // dialogue (montant reçu, monnaie, fractionné) raisonne sur ce total.
  // Jamais de points sur une vente à crédit.
  const [loyaltyRedeem, setLoyaltyRedeem] = useState<LoyaltyRedeem | null>(null);
  const loyaltyAmount = loyaltyRedeem && paymentMethod !== "credit" ? loyaltyRedeem.points * loyaltyRedeem.pointValue : 0;
  const total = Math.max(0, grossTotal - loyaltyAmount);

  // Points appliqués : jamais reportés d'une vente à la suivante.
  useEffect(() => {
    if (!isOpen) setLoyaltyRedeem(null);
  }, [isOpen]);

  // Mettre à jour amountPaid quand le total change
  useEffect(() => {
    setAmountPaid(total);
    setKeypadTouched(false);
  }, [total]);

  const MAX_AMOUNT = 100_000_000;
  const pressKey = (key: string) => {
    setAmountPaid((current) => {
      const base = keypadTouched ? current : 0;
      if (key === "clear") return 0;
      if (key === "back") return Math.floor(base / 10);
      const next = Number(`${base > 0 ? base : ""}${key}`);
      return Number.isFinite(next) ? Math.min(next, MAX_AMOUNT) : base;
    });
    setKeypadTouched(true);
  };

  const change = amountPaid - total;
  const splitSummary = summarizeSplit(splitLines, total);
  const canConfirm =
    paymentMethod === "credit" ||
    (paymentMethod === "mixed" ? splitSummary.ok : amountPaid >= total);

  const handleConfirm = () => {
    if (isLoading || !canConfirm || (paymentMethod === "credit" && !customerName.trim())) return;
    if (paymentMethod === "mixed") {
      const payload = buildSplitPayload(splitLines, total);
      if (!payload) return;
      const args = [
        "mixed",
        payload.amountPaid,
        customerName || undefined,
        customerPhone || undefined,
        undefined,
        payload.payments,
      ] as const;
      if (loyaltyRedeem) onConfirm(...args, loyaltyRedeem);
      else onConfirm(...args);
      return;
    }
    const reference = MOBILE_MONEY_METHODS.has(paymentMethod) ? paymentReference.trim() || undefined : undefined;
    const redeem = paymentMethod === "credit" ? null : loyaltyRedeem;
    if (redeem) {
      onConfirm(paymentMethod, amountPaid, customerName || undefined, customerPhone || undefined, reference, undefined, redeem);
      return;
    }
    onConfirm(
      paymentMethod,
      paymentMethod === "credit" ? 0 : amountPaid,
      customerName || undefined,
      customerPhone || undefined,
      reference
    );
  };

  // Exposer le gestionnaire de confirmation via ref pour le raccourci Ctrl+Entrée
  useEffect(() => {
    if (confirmRef) {
      confirmRef.current = handleConfirm;
    }
  });

  const quickAmounts = [
    total,
    Math.ceil(total / 500) * 500,
    Math.ceil(total / 1000) * 1000,
    Math.ceil(total / 5000) * 5000,
    Math.ceil(total / 10000) * 10000,
  ].filter((v, i, a) => a.indexOf(v) === i && v >= total);

  // Filtrer les modes de paiement selon le pays
  const allPaymentMethods: { value: PaymentMethod; label: string; icon: React.ReactNode }[] = [
    { value: "cash", label: "Espèces", icon: <Banknote className="h-4 w-4" /> },
    { value: "wave", label: "Wave", icon: <Smartphone className="h-4 w-4" /> },
    { value: "orange_money", label: "Orange Money", icon: <Smartphone className="h-4 w-4" /> },
    { value: "mtn_money", label: "MTN Money", icon: <Smartphone className="h-4 w-4" /> },
    { value: "moov_money", label: "Moov Money", icon: <Smartphone className="h-4 w-4" /> },
    { value: "mpesa", label: "M-Pesa", icon: <Smartphone className="h-4 w-4" /> },
    { value: "card", label: "Carte", icon: <CreditCard className="h-4 w-4" /> },
    { value: "credit", label: "À crédit", icon: <Clock className="h-4 w-4" /> },
    { value: "mixed", label: "Fractionné", icon: <Shuffle className="h-4 w-4" /> },
  ];

  // Toujours afficher espèces, carte, crédit + paiements mobiles spécifiques au pays
  const filteredPaymentMethods = allPaymentMethods.filter(
    (method) =>
      method.value === "cash" ||
      method.value === "card" ||
      method.value === "credit" ||
      method.value === "mixed" ||
      availablePaymentMethods.includes(method.value)
  );
  // Ordre d'affichage Sahel Pro (espèces, Orange Money, MTN…, crédit en dernier).
  const paymentOrder = sortPaymentMethods(filteredPaymentMethods.map((method) => method.value));
  const paymentMethods = paymentOrder.map((value) => filteredPaymentMethods.find((method) => method.value === value)!);
  // Moyens utilisables dans un paiement fractionné : immédiats, jamais le crédit.
  const splitOffered: SplitMethod[] = paymentOrder.filter(isSplitMethod);
  const methodLabel = (value: string) => allPaymentMethods.find((method) => method.value === value)?.label ?? value;

  const selectMethod = (value: PaymentMethod) => {
    setPaymentMethod(value);
    if (value === "mixed" && splitLines.length === 0) setSplitLines(initialSplitLines(splitOffered));
  };
  const updateSplitLine = (index: number, patch: Partial<SplitLine>) =>
    setSplitLines((lines) => lines.map((line, i) => (i === index ? { ...line, ...patch } : line)));
  const addSplitLine = () => {
    const method = nextAvailableMethod(splitLines, splitOffered);
    if (method && splitLines.length < MAX_SPLIT_LINES) {
      setSplitLines((lines) => [...lines, { method, amount: 0, reference: "" }]);
    }
  };
  const removeSplitLine = (index: number) => setSplitLines((lines) => lines.filter((_, i) => i !== index));

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-lg max-h-[92dvh] overflow-y-auto" aria-describedby={undefined} data-testid="payment-dialog">
        <DialogHeader>
          <DialogTitle>Finaliser la vente</DialogTitle>
        </DialogHeader>

        <div className="space-y-5">
          {/* Total */}
          <div className="rounded-2xl bg-sidebar px-5 py-4 text-sidebar-foreground">
            <p className="text-xs font-medium uppercase tracking-wider text-sidebar-foreground/70">{t("sahel.amountDue")}</p>
            <p className="text-3xl sm:text-4xl font-bold tracking-tight tabular-nums [overflow-wrap:anywhere]" data-testid="payment-amount-due">{formatPrice(total)}</p>
            {loyaltyAmount > 0 && (
              <p className="text-xs text-sidebar-foreground/70 tabular-nums">
                {formatPrice(grossTotal)} − remise fidélité {formatPrice(loyaltyAmount)}
              </p>
            )}
          </div>

          {/* Payment Method */}
          <div className="space-y-2">
            <Label id="pos-payment-method-label">Mode de paiement</Label>
            <Tabs
              value={paymentMethod}
              onValueChange={(v) => selectMethod(v as PaymentMethod)}
              aria-labelledby="pos-payment-method-label"
            >
              <TabsList aria-labelledby="pos-payment-method-label" className="grid h-auto grid-cols-3 gap-2 bg-transparent p-0 sm:grid-cols-4">
                {paymentMethods.map((method) => (
                  <TabsTrigger
                    key={method.value}
                    value={method.value}
                    className={cn(
                      "flex h-auto min-h-[4.5rem] flex-col items-center justify-center gap-1.5 whitespace-normal rounded-xl border border-border bg-card px-2 py-2.5 text-foreground",
                      "transition-[border-color,box-shadow,background-color] duration-fast hover:border-primary/40",
                      "data-[state=active]:border-primary data-[state=active]:bg-primary/5 data-[state=active]:text-foreground data-[state=active]:shadow-none data-[state=active]:ring-2 data-[state=active]:ring-primary/25",
                    )}
                  >
                    <PaymentMethodMark method={method.value} size="md" />
                    <span className="text-xs font-semibold leading-tight text-center [overflow-wrap:anywhere]">{method.label}</span>
                  </TabsTrigger>
                ))}
              </TabsList>

              <TabsContent value="cash" className="space-y-4 mt-4">
                <div className="space-y-2">
                  <Label htmlFor="pos-amount-paid">Montant reçu</Label>
                  <Input
                    id="pos-amount-paid"
                    type="number"
                    inputMode="numeric"
                    max="100000000"
                    value={amountPaid}
                    onChange={(e) => {
                      setAmountPaid(parseFloat(e.target.value) || 0);
                      setKeypadTouched(true);
                    }}
                    className="h-14 text-2xl font-bold tabular-nums"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {quickAmounts.map((amount, index) => (
                    <Button
                      key={amount}
                      variant={amountPaid === amount ? "default" : "outline"}
                      className="h-11 flex-col gap-0 px-2 tabular-nums"
                      onClick={() => {
                        setAmountPaid(amount);
                        setKeypadTouched(false);
                      }}
                    >
                      {index === 0 && <span className="text-[10px] font-medium uppercase tracking-wide opacity-80">{t("sahel.exact")}</span>}
                      <span className="[overflow-wrap:anywhere]">{formatPrice(amount)}</span>
                    </Button>
                  ))}
                </div>

                {/* Pavé numérique : tablettes et téléphones (le clavier physique suffit sur ordinateur) */}
                <div role="group" aria-label={t("sahel.keypad")} className="grid grid-cols-3 gap-2 lg:hidden">
                  {["1", "2", "3", "4", "5", "6", "7", "8", "9", "000", "0"].map((key) => (
                    <Button
                      key={key}
                      type="button"
                      variant="outline"
                      className="h-12 text-lg font-semibold tabular-nums"
                      onClick={() => pressKey(key)}
                    >
                      {key}
                    </Button>
                  ))}
                  <Button
                    type="button"
                    variant="outline"
                    className="h-12"
                    onClick={() => pressKey("back")}
                    onDoubleClick={() => pressKey("clear")}
                    aria-label={t("sahel.backspace")}
                  >
                    <Delete className="h-5 w-5" />
                  </Button>
                </div>

                {change > 0 && (
                  <div className="flex items-center justify-between gap-3 rounded-xl bg-success-soft px-4 py-3" aria-live="polite">
                    <p className="text-sm font-medium text-success">Monnaie à rendre</p>
                    <p className="text-3xl font-bold tracking-tight text-success tabular-nums [overflow-wrap:anywhere]">{formatPrice(change)}</p>
                  </div>
                )}
                {change < 0 && (
                  <div className="flex items-center justify-between gap-3 rounded-xl bg-warning-soft px-4 py-3" aria-live="polite">
                    <p className="text-sm font-medium text-warning">{t("sahel.missing")}</p>
                    <p className="text-2xl font-bold tracking-tight text-warning tabular-nums [overflow-wrap:anywhere]">{formatPrice(-change)}</p>
                  </div>
                )}
              </TabsContent>

              {paymentMethods
                .filter((method) => MOBILE_MONEY_METHODS.has(method.value))
                .map((method) => (
                  <TabsContent key={method.value} value={method.value} className="space-y-4 mt-4">
                    <p className="text-sm text-muted-foreground">
                      Le client paie {formatPrice(total)} via {MOBILE_MONEY_LABELS[method.value]}
                    </p>
                    <div className="space-y-2">
                      <Label htmlFor="pos-payment-reference">
                        Référence transaction (optionnel)
                      </Label>
                      <Input
                        id="pos-payment-reference"
                        value={paymentReference}
                        onChange={(e) => setPaymentReference(e.target.value)}
                        placeholder={MOBILE_MONEY_REFERENCE_HINTS[method.value] || "Ex : numéro de confirmation reçu par SMS"}
                      />
                      <p className="text-xs text-muted-foreground">
                        Recopiez la référence du SMS de confirmation envoyé au client -- elle apparaîtra sur le reçu et dans les exports.
                      </p>
                    </div>
                  </TabsContent>
                ))}

              <TabsContent value="card" className="mt-4">
                <p className="text-sm text-muted-foreground">
                  Le client paie {formatPrice(total)} par carte bancaire
                </p>
              </TabsContent>

              <TabsContent value="mixed" className="space-y-3 mt-4" data-testid="split-payment">
                <p className="text-sm text-muted-foreground">
                  Le client paie avec plusieurs moyens. La monnaie se rend uniquement en espèces.
                </p>
                <ul className="space-y-3">
                  {splitLines.map((line, index) => {
                    const usedElsewhere = new Set(splitLines.filter((_, i) => i !== index).map((l) => l.method));
                    return (
                      <li key={index} className="space-y-2 rounded-xl border border-border bg-card p-3" data-testid="split-line">
                        <div className="flex flex-wrap items-center gap-2">
                          <Select
                            value={line.method}
                            onValueChange={(value) => updateSplitLine(index, { method: value as SplitMethod, reference: "" })}
                          >
                            <SelectTrigger className="h-11 w-full sm:w-44" aria-label={`Moyen n° ${index + 1}`}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {splitOffered.map((method) => (
                                <SelectItem key={method} value={method} disabled={usedElsewhere.has(method)}>
                                  <span className="flex items-center gap-2">
                                    <PaymentMethodMark method={method} size="sm" />
                                    {methodLabel(method)}
                                  </span>
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <Input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            max="100000000"
                            value={line.amount === 0 ? "" : line.amount}
                            placeholder="0"
                            onChange={(e) => updateSplitLine(index, { amount: e.target.value === "" ? 0 : Number(e.target.value) })}
                            aria-label={`Montant ${methodLabel(line.method)}`}
                            className="h-11 min-w-0 flex-1 text-lg font-semibold tabular-nums"
                          />
                          <Button
                            type="button"
                            variant="outline"
                            className="h-11"
                            onClick={() => setSplitLines((lines) => settleOnLine(lines, index, total))}
                          >
                            Solde
                          </Button>
                          {splitLines.length > 2 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-11 w-11"
                              onClick={() => removeSplitLine(index)}
                              aria-label={`Retirer ${methodLabel(line.method)}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                        {isMobileMoney(line.method) && (
                          <Input
                            value={line.reference}
                            maxLength={100}
                            onChange={(e) => updateSplitLine(index, { reference: e.target.value })}
                            placeholder={MOBILE_MONEY_REFERENCE_HINTS[line.method] || "Référence de la transaction (optionnel)"}
                            aria-label={`Référence ${methodLabel(line.method)} (optionnel)`}
                          />
                        )}
                      </li>
                    );
                  })}
                </ul>
                {splitLines.length < MAX_SPLIT_LINES && nextAvailableMethod(splitLines, splitOffered) && (
                  <Button type="button" variant="outline" className="w-full" onClick={addSplitLine} data-testid="split-add">
                    <Plus className="mr-2 h-4 w-4" /> Ajouter un moyen
                  </Button>
                )}
                <div aria-live="polite" className="space-y-2">
                  {splitSummary.remaining > 0 && (
                    <div className="flex items-center justify-between gap-3 rounded-xl bg-warning-soft px-4 py-3" data-testid="split-remaining">
                      <p className="text-sm font-medium text-warning">Reste à payer</p>
                      <p className="text-2xl font-bold tracking-tight text-warning tabular-nums [overflow-wrap:anywhere]">{formatPrice(splitSummary.remaining)}</p>
                    </div>
                  )}
                  {splitSummary.change > 0 && splitSummary.change <= splitSummary.cash && (
                    <div className="flex items-center justify-between gap-3 rounded-xl bg-success-soft px-4 py-3" data-testid="split-change">
                      <p className="text-sm font-medium text-success">Monnaie à rendre (espèces)</p>
                      <p className="text-2xl font-bold tracking-tight text-success tabular-nums [overflow-wrap:anywhere]">{formatPrice(splitSummary.change)}</p>
                    </div>
                  )}
                  {splitSummary.issues
                    // Rien à signaler tant que rien n'est saisi : « Reste à payer » suffit.
                    .filter((issue) => issue !== "insufficient" && splitSummary.paid > 0)
                    .map((issue) => (
                      <p key={issue} role="alert" className="text-xs text-destructive">
                        {issue === "invalid_amount" && splitLines.some((l) => l.amount === 0)
                          ? "Saisissez un montant pour chaque moyen, ou retirez la ligne vide."
                          : SPLIT_ISSUE_MESSAGES[issue]}
                      </p>
                    ))}
                </div>
              </TabsContent>

              <TabsContent value="credit" className="space-y-4 mt-4">
                <p className="text-sm text-warning bg-warning/10 p-3 rounded-lg">
                  <span className="flex items-center gap-1.5"><AlertTriangle className="h-4 w-4" /> Vente à crédit - Le client paiera plus tard</span>
                </p>
                <div className="space-y-2">
                  <Label htmlFor="pos-customer-name">Nom du client *</Label>
                  <Input
                    id="pos-customer-name"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Nom du client"
                    required
                    aria-required="true"
                    aria-invalid={paymentMethod === "credit" && !customerName.trim()}
                    aria-describedby={paymentMethod === "credit" && !customerName.trim() ? "pos-customer-name-error" : undefined}
                  />
                  {paymentMethod === "credit" && !customerName.trim() && (
                    <p id="pos-customer-name-error" role="alert" className="text-xs text-destructive">
                      Le nom du client est obligatoire pour une vente à crédit.
                    </p>
                  )}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="pos-customer-phone">Téléphone du client</Label>
                  <div className="flex gap-2">
                    <div className="w-20 shrink-0 flex items-center justify-center px-2 bg-muted rounded-lg text-sm font-medium">
                      {phoneCode}
                    </div>
                    <Input
                      id="pos-customer-phone"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="77 000 00 00"
                      className="flex-1"
                    />
                  </div>
                </div>
              </TabsContent>
            </Tabs>
          </div>

          {/* Customer Info (optional for non-credit) */}
          {paymentMethod !== "credit" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="pos-opt-name">Nom client (optionnel)</Label>
                  <Input
                    id="pos-opt-name"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Nom"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="pos-opt-phone">Téléphone (optionnel)</Label>
                  <Input
                    id="pos-opt-phone"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="Téléphone"
                  />
                </div>
              </div>
              <LoyaltyRedeemPanel
                customerPhone={customerPhone}
                amountDue={total}
                online={online}
                applied={loyaltyRedeem}
                onApply={setLoyaltyRedeem}
                formatPrice={formatPrice}
              />
            </div>
          )}

          {/* Bouton de confirmation : reste visible en bas de la fenêtre sur petit écran */}
          <div className="sticky bottom-0 -mx-6 -mb-6 border-t border-border bg-background/95 px-6 pb-6 pt-3 backdrop-blur">
          <Button
            className="w-full h-14 rounded-xl text-base font-semibold"
            onClick={handleConfirm}
            aria-keyshortcuts="Control+Enter"
            disabled={
              isLoading ||
              !canConfirm ||
              (paymentMethod === "credit" && !customerName.trim())
            }
            data-testid="confirm-sale-btn"
          >
            {isLoading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Enregistrement...
              </>
            ) : (
              "Confirmer la vente"
            )}
          </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
