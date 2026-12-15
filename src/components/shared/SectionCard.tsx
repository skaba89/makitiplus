import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface SectionCardProps {
  title?: ReactNode;
  description?: ReactNode;
  /** Action d'en-tête (lien « Voir tout », menu…) */
  action?: ReactNode;
  icon?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /** `flush` : pas de padding interne (tableaux, listes bord à bord) */
  padding?: "default" | "flush";
  className?: string;
  bodyClassName?: string;
  "data-testid"?: string;
}

/** Bloc de contenu : bordure fine, pas d'ombre lourde. */
export function SectionCard({
  title, description, action, icon, children, footer, padding = "default", className, bodyClassName, "data-testid": testId,
}: SectionCardProps) {
  const hasHeader = title || description || action;
  return (
    <section data-testid={testId} className={cn("rounded-lg border border-border bg-card text-card-foreground", className)}>
      {hasHeader && (
        <div className="flex items-start justify-between gap-3 px-4 pt-4 sm:px-5">
          <div className="flex min-w-0 items-start gap-2.5">
            {icon && <span className="mt-0.5 text-muted-foreground" aria-hidden="true">{icon}</span>}
            <div className="min-w-0">
              {title && <h2 className="text-base font-bold leading-6">{title}</h2>}
              {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
            </div>
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      <div className={cn(padding === "default" ? "p-4 sm:p-5" : hasHeader ? "pt-3" : "", hasHeader && padding === "default" && "pt-3 sm:pt-3", bodyClassName)}>
        {children}
      </div>
      {footer && <div className="border-t border-border px-4 py-3 sm:px-5">{footer}</div>}
    </section>
  );
}
