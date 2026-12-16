import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  /** Contenu additionnel (récapitulatif, montant…) */
  children?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** `danger` pour les actions irréversibles (suppression, annulation de vente) */
  tone?: "default" | "danger";
  loading?: boolean;
  onConfirm: () => void | Promise<void>;
  "data-testid"?: string;
}

/** Confirmation explicite : le bouton dit l'action (« Supprimer le produit »), pas « OK ». */
export function ConfirmDialog({
  open, onOpenChange, title, description, children, confirmLabel, cancelLabel, tone = "default", loading, onConfirm,
  "data-testid": testId,
}: ConfirmDialogProps) {
  const { t } = useTranslation("ui");
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent data-testid={testId}>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {description && <AlertDialogDescription>{description}</AlertDialogDescription>}
        </AlertDialogHeader>
        {children}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={loading}>{cancelLabel ?? t("confirm.cancel")}</AlertDialogCancel>
          <AlertDialogAction
            disabled={loading}
            aria-busy={loading || undefined}
            className={cn(tone === "danger" && buttonVariants({ variant: "destructive" }))}
            onClick={(event) => {
              event.preventDefault();
              void Promise.resolve(onConfirm());
            }}
          >
            {confirmLabel ?? t("confirm.confirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
