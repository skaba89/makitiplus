import type { ReactNode } from "react";
import { Search, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface FilterBarProps {
  search?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  /** Libellé accessible du champ de recherche (par défaut : le placeholder) */
  searchLabel?: string;
  searchTestId?: string;
  /** Filtres (Select, Switch, sélecteur de période…) */
  children?: ReactNode;
  /** Nombre de filtres actifs (hors recherche) pour afficher « Réinitialiser » */
  activeCount?: number;
  onReset?: () => void;
  /** Actions à droite (densité, export…) */
  actions?: ReactNode;
  className?: string;
}

/** Barre de recherche + filtres ; passe à la ligne proprement sur mobile. */
export function FilterBar({
  search, onSearchChange, searchPlaceholder, searchLabel, searchTestId, children, activeCount = 0, onReset, actions, className,
}: FilterBarProps) {
  const { t } = useTranslation("ui");
  const placeholder = searchPlaceholder ?? t("table.search");
  return (
    <div className={cn("flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center", className)}>
      {onSearchChange && (
        <div className="relative min-w-0 sm:max-w-sm sm:flex-1">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={search ?? ""}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={placeholder}
            aria-label={searchLabel ?? placeholder}
            data-testid={searchTestId}
            className="h-11 pl-9 pr-9"
          />
          {search && (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              aria-label={t("filters.reset")}
              className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      )}
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
      {activeCount > 0 && onReset && (
        <Button type="button" variant="ghost" size="sm" onClick={onReset} className="self-start sm:self-auto">
          {t("filters.reset")}
          <span className="sr-only"> — {t("filters.active", { count: activeCount })}</span>
        </Button>
      )}
      {actions && <div className="flex flex-wrap items-center gap-2 sm:ml-auto">{actions}</div>}
    </div>
  );
}
