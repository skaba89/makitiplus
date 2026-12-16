import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type StatusTone = "neutral" | "success" | "warning" | "danger" | "info" | "brand" | "highlight";

const TONES: Record<StatusTone, { badge: string; dot: string }> = {
  neutral: { badge: "bg-muted text-muted-foreground", dot: "bg-muted-foreground" },
  success: { badge: "bg-success-soft text-success", dot: "bg-success" },
  warning: { badge: "bg-warning-soft text-warning", dot: "bg-warning" },
  danger: { badge: "bg-destructive-soft text-destructive", dot: "bg-destructive" },
  info: { badge: "bg-info-soft text-info", dot: "bg-info" },
  brand: { badge: "bg-secondary text-secondary-foreground", dot: "bg-primary" },
  highlight: { badge: "bg-highlight-soft text-highlight", dot: "bg-highlight" },
};

export interface StatusBadgeProps {
  tone?: StatusTone;
  children: ReactNode;
  /** Point coloré devant le libellé (statuts « vivants » : en ligne, en attente…) */
  dot?: boolean;
  /** Icône lucide 12–14 px, alternative au point */
  icon?: ReactNode;
  size?: "sm" | "md";
  className?: string;
  "data-testid"?: string;
}

/** Statut lisible : toujours un libellé texte, la couleur ne fait que le renforcer. */
export function StatusBadge({ tone = "neutral", children, dot, icon, size = "sm", className, "data-testid": testId }: StatusBadgeProps) {
  return (
    <span
      data-testid={testId}
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full font-semibold",
        size === "sm" ? "h-6 px-2.5 text-xs" : "h-8 px-3 text-sm",
        TONES[tone].badge,
        className,
      )}
    >
      {dot && <span aria-hidden="true" className={cn("h-1.5 w-1.5 rounded-full", TONES[tone].dot)} />}
      {icon}
      {children}
    </span>
  );
}
