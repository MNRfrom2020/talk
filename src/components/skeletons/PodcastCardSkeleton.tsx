import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * Mirrors PodcastCard exactly: same Card shell, p-4 content, square cover,
 * h-12 title block, h-5 artist line, duration line and h-6 badge row.
 * Because the outer heights are fixed, replacing this with real data does not
 * move the cards or rows below it.
 */
export default function PodcastCardSkeleton({
  className,
}: {
  className?: string;
}) {
  return (
    <Card
      className={cn(
        "w-full overflow-hidden border-none bg-card shadow-lg",
        className,
      )}
      aria-hidden="true"
    >
      <CardContent className="p-4">
        <div className="relative mb-4 aspect-square">
          <Skeleton className="h-full w-full rounded-md" />
        </div>
        <div className="flex h-12 flex-col justify-center gap-2 overflow-hidden">
          <Skeleton className="h-4 w-4/5" />
          <Skeleton className="h-4 w-3/5" />
        </div>
        <div className="flex h-5 items-center">
          <Skeleton className="h-3.5 w-1/2" />
        </div>
        <div className="mt-0.5 flex h-4 items-center">
          <Skeleton className="h-3 w-1/4" />
        </div>
        <div className="mt-2 flex h-6 items-center gap-1">
          <Skeleton className="h-5 w-14 rounded-full" />
          <Skeleton className="h-5 w-16 rounded-full" />
        </div>
      </CardContent>
    </Card>
  );
}
