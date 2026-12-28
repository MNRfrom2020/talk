import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

/**
 * One horizontally scrollable row of covers, the way a music app presents them.
 *
 * Native scrolling plus CSS scroll snap, rather than a carousel library: a
 * library takes the gesture over with `preventDefault`, which throws away the
 * momentum a finger or a trackpad gets for free and leaves the row feeling
 * stuck under the thumb. `proximity` snapping rather than `mandatory` for the
 * same reason — a mandatory snap wins against a lazy flick and parks the
 * listener on a card they were not aiming at.
 *
 * The paging sentinel lives here rather than in the caller because only this
 * component knows the scroll container. An observer left on the page viewport
 * only fires on vertical scrolling, so it would never see a row being dragged
 * sideways and the second page would silently never arrive.
 */

/**
 * Card width per breakpoint. Fixed numbers rather than a `calc()` against the
 * gap: an arithmetic slip here is an overflow that clips the last card, and a
 * list of breakpoints stays readable in a way the subtraction does not.
 */
export const ROW_ITEM =
  "w-[160px] sm:w-[180px] md:w-[200px] lg:w-[210px] xl:w-[230px] 2xl:w-[250px] shrink-0 snap-start scroll-ml-4 sm:scroll-ml-6 lg:scroll-ml-8";

export const ROW_HEADER_TITLE =
  "min-w-0 flex-1 truncate font-headline text-2xl font-bold tracking-tight";

export const ROW_HEADER_CONTROLS =
  "flex shrink-0 items-center gap-1 md:gap-2";

export const ROW_HEADER_BUTTON =
  "h-8 w-8 rounded-full border-0 bg-transparent p-1.5 text-muted-foreground hover:bg-transparent disabled:opacity-30 md:bg-secondary md:p-0 md:text-secondary-foreground md:hover:bg-surface-hover";

/**
 * How far short of the end the next page starts loading. Only the horizontal
 * axis is padded: the row is short vertically, and padding the top and bottom
 * too would fire the observer on a row nowhere near its end.
 */
const LOAD_MARGIN = "0px 600px";

/** One press scrolls most of a screen, so a single click is not a tiny nudge. */
const PAGE_FRACTION = 0.9;

/**
 * A position within a pixel of the end counts as the end. Trackpad momentum
 * leaves `scrollLeft` fractional, so an exact comparison keeps the arrow lit
 * while the row sits visibly against the edge.
 */
const EDGE_TOLERANCE = 1;

interface PodcastRowProps {
  title: string;
  children: ReactNode;
  /** Omit for a row that is already complete; the sentinel then never loads. */
  onLoadMore?: () => void;
  hasMore?: boolean;
  loading?: boolean;
}

export default function PodcastRow({
  title,
  children,
  onLoadMore,
  hasMore = false,
  loading = false,
}: PodcastRowProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [canScrollPrev, setCanScrollPrev] = useState(false);
  const [canScrollNext, setCanScrollNext] = useState(false);

  const syncArrows = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    setCanScrollPrev(scroller.scrollLeft > EDGE_TOLERANCE);
    setCanScrollNext(
      scroller.scrollLeft + scroller.clientWidth <
        scroller.scrollWidth - EDGE_TOLERANCE,
    );
  }, []);

  // The scroll listener alone is not enough: the track also grows when the next
  // page lands, and the arrows would stay lit at a position that no longer
  // exists.
  useEffect(() => {
    const track = trackRef.current;
    if (!track || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(syncArrows);
    observer.observe(track);
    return () => observer.disconnect();
  }, [syncArrows]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    syncArrows();
    scroller.addEventListener("scroll", syncArrows, { passive: true });
    return () => scroller.removeEventListener("scroll", syncArrows);
  }, [syncArrows]);

  // Torn down while a page is in flight, so a fast drag cannot queue several
  // requests against the same offset.
  useEffect(() => {
    const root = scrollerRef.current;
    const sentinel = sentinelRef.current;
    if (!root || !sentinel || !onLoadMore || !hasMore || loading) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onLoadMore();
      },
      { root, rootMargin: LOAD_MARGIN },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [onLoadMore, hasMore, loading]);

  const scrollByPage = (direction: 1 | -1) => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    scroller.scrollBy({
      left: direction * scroller.clientWidth * PAGE_FRACTION,
      behavior: reduceMotion ? "auto" : "smooth",
    });
  };

  return (
    <section>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className={ROW_HEADER_TITLE}>{title}</h2>
        {/* On phones these are quiet borderless controls; md+ keeps the
            circular secondary-button treatment. */}
        <div className={ROW_HEADER_CONTROLS}>
          <Button
            type="button"
            variant="secondary"
            size="icon"
            className={ROW_HEADER_BUTTON}
            disabled={!canScrollPrev}
            onClick={() => scrollByPage(-1)}
            aria-label="আগের কার্ডগুলো দেখুন"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="icon"
            className={ROW_HEADER_BUTTON}
            disabled={!canScrollNext}
            onClick={() => scrollByPage(1)}
            aria-label="পরের কার্ডগুলো দেখুন"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {/*
        The negative margin pulls the row out past the page padding so a card is
        visible entering the edge, and the matching positive padding puts the
        first card back on the same left line as the heading above it.
      */}
      <div
        ref={scrollerRef}
        className={cn(
          "no-scrollbar -mx-4 snap-x snap-proximity overflow-x-auto scroll-smooth px-4 pb-2 motion-reduce:scroll-auto",
          "sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8",
        )}
      >
        <div ref={trackRef} className="flex gap-4 sm:gap-6">
          {children}
          {loading && (
            <div
              className={cn(
                ROW_ITEM,
                "flex items-center justify-center text-muted-foreground",
              )}
            >
              <Loader2 className="h-7 w-7 animate-spin" aria-hidden="true" />
              <span className="sr-only">লোড হচ্ছে…</span>
            </div>
          )}
          {/* Given a width so there is always a rect to observe, however thin. */}
          <div ref={sentinelRef} className="w-px shrink-0" aria-hidden="true" />
        </div>
      </div>
    </section>
  );
}