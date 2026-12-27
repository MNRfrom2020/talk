import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Grid of text tiles matching Categories and Artists (min-h-24 cards).
 * Pass `className` to adjust the gap per page.
 */
export default function TileGridSkeleton({
  count = 12,
  className,
  itemClassName,
}: {
  count?: number;
  className?: string;
  itemClassName?: string;
}) {
  return (
    <div
      className={cn(
        "grid w-full grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6",
        className,
      )}
      aria-busy="true"
      aria-label="Loading"
    >
      {Array.from({ length: count }).map((_, index) => (
        <Skeleton
          key={index}
          className={cn("h-24 w-full rounded-lg", itemClassName)}
        />
      ))}
    </div>
  );
}
