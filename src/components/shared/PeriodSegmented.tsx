import { cn } from "@/lib/utils";

export interface PeriodSegmentedProps<T extends string> {
  value: T;
  options: Record<T, string>;
  onChange: (value: T) => void;
  label?: string;
  className?: string;
}

/** Sélecteur de période compact (segmented control), défilable sur mobile. */
export function PeriodSegmented<T extends string>({ value, options, onChange, label = "Période", className }: PeriodSegmentedProps<T>) {
  return (
    <div className={cn("-mx-1 max-w-full overflow-x-auto px-1 pb-0.5", className)}>
      <div role="group" aria-label={label} className="inline-flex gap-0.5 whitespace-nowrap rounded-lg bg-muted p-0.5">
        {(Object.keys(options) as T[]).map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={value === p}
            onClick={() => onChange(p)}
            className={cn(
              "h-8 rounded-md px-2.5 text-xs font-semibold transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              value === p ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {options[p]}
          </button>
        ))}
      </div>
    </div>
  );
}
