import { Fragment, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

export interface Crumb {
  label: string;
  to?: string;
}

export interface PageHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  /** Boutons d'action — le principal en dernier (à droite sur desktop) */
  actions?: ReactNode;
  breadcrumbs?: Crumb[];
  /** Contenu sous le titre (onglets, statut…) */
  children?: ReactNode;
  className?: string;
}

/** En-tête standard de page : fil d'Ariane, titre, description, actions. */
export function PageHeader({ title, description, actions, breadcrumbs, children, className }: PageHeaderProps) {
  const { t } = useTranslation("ui");
  return (
    <header className={cn("mb-6 flex flex-col gap-3", className)}>
      {breadcrumbs && breadcrumbs.length > 0 && (
        <nav aria-label={t("breadcrumb")}>
          <ol className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
            {breadcrumbs.map((c, i) => (
              <Fragment key={`${c.label}-${i}`}>
                {i > 0 && <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />}
                <li>
                  {c.to && i < breadcrumbs.length - 1 ? (
                    <Link to={c.to} className="rounded-sm hover:text-foreground">{c.label}</Link>
                  ) : (
                    <span aria-current={i === breadcrumbs.length - 1 ? "page" : undefined}>{c.label}</span>
                  )}
                </li>
              </Fragment>
            ))}
          </ol>
        </nav>
      )}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-[1.625rem]">{title}</h1>
          {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 sm:justify-end">{actions}</div>}
      </div>
      {children}
    </header>
  );
}
