import type { ReactNode } from "react";
import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";

export interface StatCardProps {
  label: ReactNode;
  /** Valeur principale — typiquement un <Money size="xl" /> ou un nombre */
  value: ReactNode;
  /** Variation en %, ex. 12.4 ou -3. `null` = pas de comparaison disponible */
  change?: number | null;
  /** Libellé de comparaison, ex. t("ui:trend.vsYesterday") */
  changeLabel?: ReactNode;
  /** Pour les indicateurs où une baisse est bonne (dépenses, ruptures) */
  inverse?: boolean;
  /** Série courte pour la sparkline (7–30 points) */
  trend?: number[];
  icon?: ReactNode;
  hint?: ReactNode;
  loading?: boolean;
  /** Rend la carte cliquable (navigation vers le détail) */
  onClick?: () => void;
  className?: string;
  "data-testid"?: string;
}

function Sparkline({ data, className }: { data: number[]; className?: string }) {
  if (data.length < 2) return null;
  const w = 88, h = 28, pad = 2;
  const min = Math.min(...data), max = Math.max(...data), span = max - min || 1;
  const d = data
    .map((v, i) => `${i ? "L" : "M"}${((i * w) / (data.length - 1)).toFixed(1)} ${(h - pad - ((v - min) / span) * (h - pad * 2)).toFixed(1)}`)
    .join(" ");
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" className={className}>
      <path d={d} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function formatChange(value: number) {
  return `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 }).format(Math.abs(value))} %`;
}

/** Carte KPI : libellé, valeur, variation et sparkline. */
export function StatCard({
  label, value, change, changeLabel, inverse = false, trend, icon, hint, loading, onClick, className, "data-testid": testId,
}: StatCardProps) {
  const { t } = useTranslation("ui");
  const hasChange = typeof change === "number" && Number.isFinite(change);
  const delta = hasChange ? (change as number) : 0;
  const direction = delta === 0 ? "flat" : delta > 0 ? "up" : "down";
  const good = direction === "flat" ? null : (direction === "up") !== inverse;
  const toneClass = good === null ? "text-muted-foreground" : good ? "text-success" : "text-destructive";
  const Arrow = direction === "up" ? ArrowUpRight : direction === "down" ? ArrowDownRight : ArrowRight;
  const Tag = onClick ? "button" : "div";

  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      data-testid={testId}
      className={cn(
        "flex flex-col gap-1.5 rounded-lg border border-border bg-card p-4 text-left text-card-foreground",
        onClick && "transition-colors duration-fast hover:border-primary/40 hover:bg-accent/40",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-sm font-medium text-muted-foreground">{label}</span>
        {icon && <span aria-hidden="true" className="text-muted-foreground">{icon}</span>}
      </div>
      {loading ? (
        <Skeleton className="h-8 w-32" />
      ) : (
        <div className="min-w-0 text-[1.75rem] font-extrabold leading-tight tracking-tight tabular-nums">{value}</div>
      )}
      {(hasChange || trend || hint) && !loading && (
        <div className="flex items-end justify-between gap-2">
          <div className="min-w-0 text-sm">
            {hasChange && (
              <span className={cn("inline-flex items-center gap-0.5 font-semibold tabular-nums", toneClass)}>
                <Arrow aria-hidden="true" className="h-3.5 w-3.5" />
                <span className="sr-only">{direction === "flat" ? t("trend.flat") : t(`trend.${direction}`, { value: formatChange(delta) })}</span>
                <span aria-hidden="true">{formatChange(delta)}</span>
              </span>
            )}
            {hasChange && changeLabel && <span className="ml-1 text-muted-foreground">{changeLabel}</span>}
            {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
          </div>
          {trend && <Sparkline data={trend} className={cn("shrink-0", good === null ? "text-primary" : toneClass)} />}
        </div>
      )}
    </Tag>
  );
}

/** Alias explicite pour les tableaux de bord. */
export const KpiCard = StatCard;
