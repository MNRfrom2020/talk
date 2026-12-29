import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Grid of skeleton cards matching CatalogueCard exact structure.
 * Each card has: circular avatar skeleton, centered name bar, centered count bar.
 * Accepts `count` prop (default 12) and uses the same responsive grid classes
 * as the real card grids so there is zero layout shift when data loads.
 */
export default function CatalogueGridSkeleton({
  count = 12,
  className,
}: {
  count?: number;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "grid w-full grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6",
        className,
      )}
      aria-busy="true"
      aria-label="Loading"
    >
      {Array.from({ length: count }).map((_, index) => (
        <Skeleton
          key={index}
          className={cn(
            "flex h-full min-h-[8.5rem] flex-col items-center justify-center gap-3 bg-secondary p-4",
            "rounded-lg",
          )}
        >
          <Skeleton
            className={cn("h-14 w-14 rounded-full", "animate-pulse")}
          />
          <Skeleton className={cn("h-4 w-24 rounded-md", "animate-pulse")} />
          <Skeleton className={cn("h-3 w-16 rounded-md", "animate-pulse")} />
        </Skeleton>
      ))}
    </div>
  );
}