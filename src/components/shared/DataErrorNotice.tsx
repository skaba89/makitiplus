import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Shown when figures could not be loaded: a failed read must never look like a zero. */
export function DataErrorNotice({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-md border border-destructive bg-card p-4">
      <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" aria-hidden="true" />
      <p className="flex-1">
        Certaines données n'ont pas pu être chargées. Les montants affichés peuvent être incomplets.
      </p>
      <Button type="button" size="sm" variant="outline" onClick={onRetry}>Réessayer</Button>
    </div>
  );
}
