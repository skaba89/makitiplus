import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { WHATSAPP_GREEN, WHATSAPP_GREEN_DARK } from "@/constants/colors";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { MessageCircle, Check, Copy, MessageSquare, WifiOff, Send, CircleCheck, Clock, Printer, ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  ReceiptData,
  ReceiptPaperSize,
  downloadReceipt,
  generateReceiptText,
  formatPriceWithCurrency,
} from "@/utils/receiptGenerator";
import { useToast } from "@/hooks/use-toast";
import { useCurrency } from "@/hooks/useCurrency";
import { reportError } from "@/lib/sentry";
import {
  enqueueOrSendReceipt,
  isOnline,
  pendingCount,
  DeliveryChannel,
} from "@/lib/receiptDeliveryQueue";

interface ReceiptActionsDialogProps {
  isOpen: boolean;
  onClose: () => void;
  receiptData: ReceiptData | null;
}

const AUTO_SEND_KEY = "malikiplus:auto_send_receipt";

export const ReceiptActionsDialog = ({
  isOpen,
  onClose,
  receiptData,
}: ReceiptActionsDialogProps) => {
  const { toast } = useToast();
  const { t } = useTranslation("pos");
  const { currency, phoneCode } = useCurrency();
  const [whatsappNumber, setWhatsappNumber] = useState("");
  const [copied, setCopied] = useState(false);
  const [autoSend, setAutoSend] = useState(
    () => localStorage.getItem(AUTO_SEND_KEY) === "1"
  );
  const [autoChannel, setAutoChannel] = useState<DeliveryChannel>("whatsapp");
  const [pending, setPending] = useState(pendingCount());
  const [autoTriggered, setAutoTriggered] = useState(false);
  const [selectedPaperSize, setSelectedPaperSize] = useState<ReceiptPaperSize>(
    receiptData?.paperSize || "80mm"
  );
  const [showQrCode, setShowQrCode] = useState(
    receiptData?.showQrCode !== false
  );

  // Synchroniser le format papier quand receiptData change
  useEffect(() => {
    if (receiptData?.paperSize) {
      setSelectedPaperSize(receiptData.paperSize);
    }
  }, [receiptData?.paperSize]);

  useEffect(() => {
    localStorage.setItem(AUTO_SEND_KEY, autoSend ? "1" : "0");
  }, [autoSend]);

  // Envoi automatique à l'ouverture si activé et numéro client connu
  useEffect(() => {
    if (!isOpen || !receiptData || !autoSend || autoTriggered) return;
    const phone =
      whatsappNumber || receiptData.customerPhone || "";
    if (!phone) return;
    const result = enqueueOrSendReceipt(autoChannel, phone, receiptData);
    setAutoTriggered(true);
    setPending(pendingCount());
    if (result.status === "sent") {
      toast({
        title: `Ticket envoyé via ${autoChannel === "whatsapp" ? "WhatsApp" : "SMS"}`,
        description: phone,
      });
    } else if (result.status === "pending") {
      toast({
        title: "Mode hors ligne — ticket en file d'attente",
        description: "Sera envoyé automatiquement à la reconnexion.",
      });
    }
  }, [isOpen, receiptData, autoSend, autoChannel, whatsappNumber, autoTriggered, toast]);

  // Réinitialiser le déclencheur à la réouverture
  useEffect(() => {
    if (!isOpen) setAutoTriggered(false);
  }, [isOpen]);

  if (!receiptData) return null;

  const formatPrice = (amount: number) =>
    formatPriceWithCurrency(
      amount,
      receiptData.currencySymbol || currency.displaySymbol || currency.symbol,
      receiptData.currencyPosition || currency.position
    );

  const handleDownloadPDF = async () => {
    const dataWithFormat = { ...receiptData, paperSize: selectedPaperSize, showQrCode };
    await downloadReceipt(dataWithFormat);
    const formatLabel = selectedPaperSize === "A4" ? "A4 (facture)" : selectedPaperSize;
    toast({
      title: "Ticket téléchargé",
      description: `ticket-${receiptData.saleNumber}.pdf — format ${formatLabel}`,
    });
  };

  const handleSendManual = (channel: DeliveryChannel) => {
    const phone = whatsappNumber || receiptData.customerPhone || "";
    if (!phone) {
      toast({
        variant: "destructive",
        title: "Numéro requis",
        description: "Saisissez un numéro pour envoyer le ticket.",
      });
      return;
    }
    const dataWithQr = { ...receiptData, showQrCode };
    const result = enqueueOrSendReceipt(channel, phone, dataWithQr);
    setPending(pendingCount());
    if (result.status === "sent") {
      toast({
        title: `Ticket envoyé (${channel === "whatsapp" ? "WhatsApp" : "SMS"})`,
        description: phone,
      });
    } else if (result.status === "pending") {
      toast({
        title: "Hors ligne — mis en file",
        description: "Sera envoyé automatiquement à la reconnexion.",
      });
    } else {
      // Doublon (déjà envoyé)
      toast({
        title: "Déjà envoyé",
        description: "Ce ticket a déjà été envoyé via ce canal/numéro (idempotence).",
      });
    }
  };

  const handleCopyText = () => {
    const dataWithQr = { ...receiptData, showQrCode };
    const text = generateReceiptText(dataWithQr);
    try {
      navigator.clipboard.writeText(text);
      setCopied(true);
      toast({
        title: "Copié !",
        description: "Le ticket a été copié dans le presse-papiers",
      });
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      reportError(e);
      toast({
        variant: "destructive",
        title: "Échec de la copie",
        description: "Impossible de copier dans le presse-papiers. Essayez manuellement.",
      });
    }
  };

  const online = isOnline();

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-md max-h-[92dvh] overflow-y-auto" aria-describedby={undefined}>
        {/* Écran de succès : confirmation lisible de loin, puis les 3 actions utiles */}
        <DialogHeader className="items-center text-center sm:text-center">
          <span className="mb-1 flex h-16 w-16 items-center justify-center rounded-full bg-success-soft motion-safe:animate-in motion-safe:zoom-in-50 motion-safe:duration-300">
            <Check className="h-9 w-9 text-success" strokeWidth={3} aria-hidden="true" />
          </span>
          <DialogTitle className="text-xl">{t("sahel.success.title")}</DialogTitle>
          <p className="text-sm text-muted-foreground">{t("sahel.success.ticket", { number: receiptData.saleNumber })}</p>
        </DialogHeader>

        <div className="space-y-4">
          <div className="rounded-2xl border border-border bg-muted/40 px-4 py-3 text-center">
            <p className="text-3xl font-bold tracking-tight tabular-nums [overflow-wrap:anywhere]">
              {formatPrice(receiptData.total)}
            </p>
            {receiptData.change > 0 && (
              <p className="mt-1 text-sm font-medium text-success tabular-nums">
                {t("sahel.success.changeGiven", { amount: formatPrice(receiptData.change) })}
              </p>
            )}
          </div>

          {/* Statut connexion + file d'envoi */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <Badge
              variant="outline"
              className={online ? "border-success/40 text-success" : "border-warning/40 bg-warning-soft text-warning"}
            >
              {online ? <><CircleCheck className="h-3 w-3 mr-1" /> En ligne</> : <><WifiOff className="h-3 w-3 mr-1" /> Hors ligne</>}
            </Badge>
            {pending > 0 && (
              <span className="text-muted-foreground">
                <Clock className="h-3 w-3 inline mr-1" />{pending} ticket(s) en attente
              </span>
            )}
          </div>
          {!online && (
            <p className="rounded-lg bg-warning-soft px-3 py-2 text-xs text-warning">{t("sahel.success.offline")}</p>
          )}

          {/* Envoi au client */}
          <div className="space-y-2">
            <Label htmlFor="receipt-phone">{t("sahel.success.sendTo")}</Label>
            <div className="flex gap-2">
              <div className="w-16 shrink-0 flex items-center justify-center px-2 bg-muted rounded-lg text-sm font-medium">
                {phoneCode}
              </div>
              <Input
                id="receipt-phone"
                type="tel"
                inputMode="tel"
                placeholder="77 xxx xx xx"
                value={whatsappNumber}
                onChange={(e) => setWhatsappNumber(e.target.value)}
                className="h-11 flex-1"
                data-testid="receipt-phone-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <Button
              onClick={() => handleSendManual("whatsapp")}
              className="h-14 flex-col gap-1 text-white"
              style={{ backgroundColor: WHATSAPP_GREEN }}
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = WHATSAPP_GREEN_DARK)}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = WHATSAPP_GREEN)}
              data-testid="receipt-send-whatsapp"
            >
              <MessageCircle className="h-5 w-5" /> {t("sahel.success.whatsapp")}
            </Button>
            <Button
              onClick={handleDownloadPDF}
              variant="outline"
              className="h-14 flex-col gap-1"
            >
              <Printer className="h-5 w-5" /> {t("sahel.success.print")}
            </Button>
            <Button
              onClick={() => handleSendManual("sms")}
              variant="outline"
              className="h-14 flex-col gap-1"
              data-testid="receipt-send-sms"
            >
              <Send className="h-5 w-5" /> SMS
            </Button>
          </div>

          {/* Nouvelle vente : action principale */}
          <Button className="h-14 w-full rounded-xl text-base font-semibold" onClick={onClose} autoFocus>
            {t("sahel.success.newSale")}
          </Button>

          {/* Réglages du ticket, repliés par défaut */}
          <details className="group rounded-xl border border-border">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
              {t("sahel.success.options")}
              <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div className="space-y-3 border-t border-border p-3">
              {/* Toggle envoi automatique */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="auto-send" className="text-sm cursor-pointer">
                    Envoi automatique du ticket
                  </Label>
                  <Switch
                    id="auto-send"
                    checked={autoSend}
                    onCheckedChange={setAutoSend}
                  />
                </div>
                {autoSend && (
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant={autoChannel === "whatsapp" ? "default" : "outline"}
                      onClick={() => setAutoChannel("whatsapp")}
                      className="flex-1"
                    >
                      <MessageCircle className="h-3 w-3 mr-1" /> WhatsApp
                    </Button>
                    <Button
                      size="sm"
                      variant={autoChannel === "sms" ? "default" : "outline"}
                      onClick={() => setAutoChannel("sms")}
                      className="flex-1"
                    >
                      <MessageSquare className="h-3 w-3 mr-1" /> SMS
                    </Button>
                  </div>
                )}
                <p className="text-fine text-muted-foreground">
                  {autoSend
                    ? online
                      ? "Le ticket sera envoyé immédiatement au client."
                      : "Hors ligne : le ticket sera envoyé automatiquement à la reconnexion."
                    : "Activez pour envoyer le ticket sans cliquer manuellement."}
                </p>
              </div>

              {/* Format papier */}
              <div className="space-y-2">
                <Label className="text-sm">Format d'impression</Label>
                <div className="grid grid-cols-3 gap-2">
                  {([
                    { value: "58mm" as const, label: "58 mm" },
                    { value: "80mm" as const, label: "80 mm" },
                    { value: "A4" as const, label: "A4" },
                  ]).map((opt) => (
                    <Button
                      key={opt.value}
                      size="sm"
                      variant={selectedPaperSize === opt.value ? "default" : "outline"}
                      onClick={() => setSelectedPaperSize(opt.value)}
                      className="text-xs"
                    >
                      {opt.label}
                    </Button>
                  ))}
                </div>
              </div>

              {/* QR Code */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Label htmlFor="qr-toggle" className="text-sm cursor-pointer">
                    QR Code sur le ticket
                  </Label>
                  <span className="text-fine text-muted-foreground">Vérification</span>
                </div>
                <Switch
                  id="qr-toggle"
                  checked={showQrCode}
                  onCheckedChange={setShowQrCode}
                />
              </div>

              <Button variant="outline" size="sm" className="w-full" onClick={handleCopyText}>
                {copied ? (
                  <Check className="mr-2 h-4 w-4" />
                ) : (
                  <Copy className="mr-2 h-4 w-4" />
                )}
                Copier le ticket
              </Button>
            </div>
          </details>
        </div>
      </DialogContent>
    </Dialog>
  );
};
