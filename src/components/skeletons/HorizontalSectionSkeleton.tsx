import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ROW_HEADER_BUTTON,
  ROW_HEADER_CONTROLS,
  ROW_HEADER_TITLE,
  ROW_ITEM,
} from "@/components/podcasts/PodcastRow";
import PodcastCardSkeleton from "./PodcastCardSkeleton";
import PlaylistCardSkeleton from "./PlaylistCardSkeleton";

interface HorizontalSectionSkeletonProps {
  title: string;
  kind?: "podcast" | "playlist";
  /** Six cards fill a desktop row; on mobile two to three are visible at once. */
  count?: number;
}

/**
 * Mirrors PodcastRow: same heading, the same arrow controls at every
 * breakpoint (muted and borderless on mobile), the same edge-to-edge scroller
 * with snap alignment and the same gaps.
 */
export default function HorizontalSectionSkeleton({
  title,
  kind = "podcast",
  count = 6,
}: HorizontalSectionSkeletonProps) {
  return (
    <section aria-busy="true" aria-label={`Loading ${title}`}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className={ROW_HEADER_TITLE}>{title}</h2>
        <div className={ROW_HEADER_CONTROLS} aria-hidden="true">
          <Button
            type="button"
            variant="secondary"
            size="icon"
            className={ROW_HEADER_BUTTON}
            disabled
            tabIndex={-1}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="icon"
            className={ROW_HEADER_BUTTON}
            disabled
            tabIndex={-1}
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </div>

      <div className="no-scrollbar -mx-4 snap-x snap-proximity overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
        <div className="flex gap-4 sm:gap-6">
          {Array.from({ length: count }).map((_, index) => (
            <div key={index} className={ROW_ITEM}>
              {kind === "playlist" ? (
                <PlaylistCardSkeleton />
              ) : (
                <PodcastCardSkeleton />
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
