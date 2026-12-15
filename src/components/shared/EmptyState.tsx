import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface EmptyStateProps {
  icon?: LucideIcon;
  /** Illustration personnalisée (SVG inline), prioritaire sur `icon` */
  illustration?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  /** Action principale (bouton) */
  action?: ReactNode;
  /** Action secondaire (lien, import…) */
  secondaryAction?: ReactNode;
  size?: "sm" | "md";
  className?: string;
  "data-testid"?: string;
}

/** État vide : dit ce qui manque et propose l'action qui le résout. */
export function EmptyState({
  icon: Icon, illustration, title, description, action, secondaryAction, size = "md", className, "data-testid": testId,
}: EmptyStateProps) {
  return (
    <div
      data-testid={testId}
      className={cn("flex flex-col items-center justify-center text-center", size === "md" ? "gap-3 px-6 py-12" : "gap-2 px-4 py-8", className)}
    >
      {illustration ?? (Icon && (
        <span aria-hidden="true" className={cn("flex items-center justify-center rounded-full bg-muted text-muted-foreground", size === "md" ? "h-14 w-14" : "h-11 w-11")}>
          <Icon className={size === "md" ? "h-6 w-6" : "h-5 w-5"} />
        </span>
      ))}
      <div className="max-w-sm">
        <p className={cn("font-bold text-foreground", size === "md" ? "text-base" : "text-sm")}>{title}</p>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {(action || secondaryAction) && (
        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
          {action}
          {secondaryAction}
        </div>
      )}
    </div>
  );
}
