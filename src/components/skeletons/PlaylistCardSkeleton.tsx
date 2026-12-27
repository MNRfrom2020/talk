import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * Mirrors PlaylistCard: same Card shell, p-4 inset, square collage cover,
 * h-12 title block and h-5 audio-count line.
 */
export default function PlaylistCardSkeleton({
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
          <Skeleton className="h-4 w-2/5" />
        </div>
        <div className="flex h-5 items-center">
          <Skeleton className="h-3.5 w-1/3" />
        </div>
      </CardContent>
    </Card>
  );
}
