import { cn } from "@/lib/utils";
import PodcastCardSkeleton from "./PodcastCardSkeleton";

/**
 * Responsive podcast card grid used by category, artist, playlist and search
 * results pages. Defaults to twelve cards so the first screen is filled on
 * every breakpoint.
 */
export default function PodcastGridSkeleton({
  count = 12,
  className,
}: {
  count?: number;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6",
        className,
      )}
      aria-busy="true"
      aria-label="Loading audios"
    >
      {Array.from({ length: count }).map((_, index) => (
        <PodcastCardSkeleton key={index} />
      ))}
    </div>
  );
}
