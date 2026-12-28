import { AlertTriangle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface CatalogueErrorStateProps {
  title?: string;
  message?: string;
  onRetry: () => void;
  className?: string;
}

/**
 * Dark-theme fallback shown when the catalogue cannot be loaded after the
 * client retries. The Retry button re-runs the failed fetch.
 */
export default function CatalogueErrorState({
  title = "Could not load the catalogue",
  message = "The server did not answer in time. Check your connection and try again.",
  onRetry,
  className,
}: CatalogueErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center gap-4 rounded-xl border border-border bg-card px-6 py-12 text-center",
        className,
      )}
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-secondary text-muted-foreground">
        <AlertTriangle className="h-6 w-6" aria-hidden="true" />
      </div>
      <div className="space-y-1">
        <h2 className="font-headline text-xl font-bold tracking-tight">
          {title}
        </h2>
        <p className="max-w-sm text-sm text-muted-foreground">{message}</p>
      </div>
      <Button type="button" onClick={onRetry}>
        <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />
        Retry
      </Button>
    </div>
  );
}
