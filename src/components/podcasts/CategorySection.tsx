

import { useState, useEffect, useRef, useCallback } from "react";
import { Link } from "react-router-dom";
import type { Podcast } from "@/lib/types";
import { apiClient } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import PodcastCard from "./PodcastCard";
import PodcastRow, { ROW_ITEM } from "./PodcastRow";
import { Loader2, Radio } from "lucide-react";
import { usePodcast } from "@/context/PodcastContext";
import { useInfiniteScroll } from "@/hooks/use-infinite-scroll";

const getItemsPerRow = () => {
  if (typeof window === "undefined") {
    return 6;
  }
  if (window.innerWidth >= 1536) return 6;
  if (window.innerWidth >= 1280) return 5;
  if (window.innerWidth >= 1024) return 4;
  if (window.innerWidth >= 768) return 3;
  if (window.innerWidth >= 640) return 3;
  return 2;
};

const Loader = () => (
  <div className="col-span-full flex items-center justify-center py-8">
    <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
  </div>
);

/**
 * A row scrolls, so its first page has to cover more than the width on screen
 * or the very first swipe lands on nothing. Twelve is a screen and a half on a
 * phone and two on a laptop; the rest arrives as the listener reaches the end.
 */
const ROW_FIRST_PAGE = 12;
const ROW_PAGE = 10;

export default function CategorySection({
  title,
  podcasts: initialPodcasts, // Optional initial list for "Recently Added"
  type = "category",
  name,
  isFirstOnPage,
  layout = "grid",
  rowPaging = true,
  pageSize = 20,
}: {
  title: string;
  podcasts?: Podcast[];
  type?: "category" | "artist" | "platform" | "recent" | "quran";
  name?: string;
  /** The first section on the page; its leading cover is the LCP. */
  isFirstOnPage?: boolean;
  /**
   * "row" is the scrolling, arrow-driven presentation used on the home page;
   * "grid" keeps the inline "See all" expansion for the pages that are a list
   * first and a browse second, where a reader is scanning for one row.
   * "infinite" is a grid that tops itself up as the reader reaches the bottom,
   * with no "See all" in the way.
   */
  layout?: "grid" | "row" | "infinite";
  /**
   * Whether a "row" keeps paging as its sentinel is reached. False for a row
   * whose list is already complete in memory — the sentinel would otherwise
   * query for a category named after the section and append nothing.
   */
  rowPaging?: boolean;
  /** How many cards an "infinite" grid shows before it reaches for the next. */
  pageSize?: number;
}) {
  const { fetchPodcasts } = usePodcast();
  const [itemsPerRow, setItemsPerRow] = useState(getItemsPerRow());
  const isFirstVisibleCard = isFirstOnPage === true;
  const [podcasts, setPodcasts] = useState<Podcast[]>(initialPodcasts || []);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  // How many cards an "infinite" grid has shown so far. The list itself is
  // already complete in memory, so paging here is a slice, not a request.
  const [visibleCount, setVisibleCount] = useState(pageSize);
  const loaderRef = useRef<HTMLDivElement>(null);
  // True when the parent supplies the list, so this section never queries by
  // its own title.
  const provided = type === "recent" || initialPodcasts !== undefined;
  // Snapshot of the prop for the mount-only effect below.
  const initialPropRef = useRef<Podcast[]>(initialPodcasts || []);

  // The caller fills `initialPodcasts` in asynchronously (e.g. "For You"),
  // so mirror it whenever the prop changes. Without this the section kept
  // its own empty copy and rendered nothing.
  const incomingKey = initialPodcasts?.map((p) => p.id).join(",") ?? "";
  useEffect(() => {
    if (!initialPodcasts || initialPodcasts.length === 0) return;
    setPodcasts((prev) => {
      // Don't clobber a longer list built by "See all" / infinite scroll.
      if (prev.length > initialPodcasts.length) return prev;
      return initialPodcasts;
    });
  }, [incomingKey]);

  const loadData = useCallback(async (isInitial = false) => {
    if (isLoading || (!hasMore && !isInitial)) return;
    
    setIsLoading(true);
    const limit =
      layout === "row"
        ? isInitial
          ? ROW_FIRST_PAGE
          : ROW_PAGE
        : isInitial
          ? itemsPerRow
          : itemsPerRow * 4;
    const offset = isInitial ? 0 : podcasts.length;
    const page = Math.floor(offset / limit) + 1;

    let newItems: Podcast[] = [];
    let totalPages = 1;

    if (type === "platform") {
      const result = await apiClient
        .getPlatformPodcasts(title, { limit, offset })
        .catch((err) => {
          console.error(`Could not load "${title}":`, err);
          return null;
        });
      if (result === null) {
        setIsLoading(false);
        setHasMore(false);
        return;
      }
      newItems = result.podcasts;
      totalPages = result.totalPages;
    } else {
      const params: any = { action: "list", limit, offset };
      if (type === "category" || type === "quran") params.category = name || title;
      if (type === "artist") params.artist = name || title;

      const fetched = await fetchPodcasts(params).catch((err) => {
        console.error(`Could not load "${title}":`, err);
        return null;
      });
      if (fetched === null) {
        setIsLoading(false);
        setHasMore(false);
        return;
      }
      newItems = fetched;
    }

    setIsLoading(false);

    if (isInitial) {
        setPodcasts(newItems);
    } else {
      setPodcasts(prev => [...prev, ...newItems]);
    }

    setHasMore(type === "platform" ? totalPages > page : newItems.length >= limit);
  }, [isLoading, hasMore, itemsPerRow, layout, type, name, title, podcasts.length, fetchPodcasts]);

  useEffect(() => {
    // Only fetch when this section owns its data. `type="recent"` and the
    // "For You" placeholder are fed from props, so they must not query a
    // category that does not exist.
    if (type === "recent" || provided) return;
    if (initialPropRef.current.length === 0) {
        loadData(true);
    }
  }, []);

  useEffect(() => {
    const handleResize = () => {
      setItemsPerRow(getItemsPerRow());
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);
  
  const handleSeeAll = () => {
    setIsExpanded(true);
    if (podcasts.length <= itemsPerRow) {
        loadData();
    }
  };
  
  const handleShowLess = () => {
    setIsExpanded(false);
  };

  /**
   * An "infinite" grid tops itself up as the reader reaches the bottom, so it
   * slices to what has been revealed rather than to what fits in a row.
   */
  const displayedPodcasts =
    layout === "infinite"
      ? podcasts.slice(0, visibleCount)
      : isExpanded
        ? podcasts
        : podcasts.slice(0, itemsPerRow);

  /**
   * The row's paging callback. Guarded here as well as in the row's own effect,
   * because the sentinel can be reached by a drag that outruns the observer's
   * teardown between two renders.
   */
  const loadMore = useCallback(() => {
    if (isLoading || !hasMore) return;
    void loadData();
  }, [isLoading, hasMore, loadData]);

  /**
   * The grid's next page. The list is already in memory, so revealing it costs
   * nothing but a slice — the observer simply moves the window on. It stops
   * observing once everything is shown, and is never armed outside
   * "infinite" mode, so the row and grid layouts are untouched.
   */
  useInfiniteScroll(
    loaderRef,
    () => setVisibleCount((count) => count + pageSize),
    layout === "infinite" && visibleCount < podcasts.length,
  );

  useEffect(() => {
    if (layout !== "grid" || !isExpanded || !hasMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && !isLoading) {
          loadData();
        }
      },
      { rootMargin: "200px" },
    );

    const currentLoaderRef = loaderRef.current;
    if (currentLoaderRef) {
      observer.observe(currentLoaderRef);
    }

    return () => {
      if (currentLoaderRef) {
        observer.unobserve(currentLoaderRef);
      }
    };
  }, [isExpanded, hasMore, isLoading, layout, loadData]);

  if (podcasts.length === 0 && !isLoading) return null;

  if (layout === "row") {
    // The whole list is rendered, not a screenful: the row scrolls, so
    // truncating it to the visible width would end the row where it began.
    // Covers beyond the edge are `loading="lazy"`, so they cost no request
    // until they are actually dragged into view.
    return (
      <PodcastRow
        title={title}
        onLoadMore={rowPaging ? loadMore : undefined}
        hasMore={rowPaging && hasMore}
        loading={isLoading}
      >
        {podcasts.map((podcast, cardIndex) => (
          <div key={`${title}-${podcast.id}`} className={ROW_ITEM}>
            <PodcastCard
              // Only the very first card on the page gets priority: enough to
              // get the largest contentful paint moving early without making
              // every image compete for the connection.
              priority={isFirstVisibleCard && cardIndex === 0}
              podcast={podcast}
              playlist={podcasts}
            />
          </div>
        ))}
      </PodcastRow>
    );
  }

  return (
    <section>
      <div className="mb-4 flex items-center justify-between">
        {type === "platform" ? (
          <Link
            to={`/platforms/${encodeURIComponent(title)}`}
            className="flex items-center gap-2 text-foreground"
          >
            <Radio className="h-4 w-4 shrink-0" aria-hidden="true" />
            <h2 className="font-headline text-2xl font-bold tracking-tight">
              {title}
            </h2>
          </Link>
        ) : (
          <h2 className="font-headline text-2xl font-bold tracking-tight">
            {title}
          </h2>
        )}
        {/* "infinite" mode reveals the list as the reader scrolls, so the
            expansion buttons would be a second, competing way to do the same
            thing — and one that jumps instead of paging. */}
        {layout !== "infinite" &&
          (hasMore && !isExpanded ? (
            <Button variant="link" onClick={handleSeeAll}>
              See all
            </Button>
          ) : isExpanded ? (
            <Button variant="link" onClick={handleShowLess}>
              Show less
            </Button>
          ) : null)}
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-6 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
        {displayedPodcasts.map((podcast, cardIndex) => (
          <PodcastCard
            key={`${title}-${podcast.id}`}
            // Only the very first card on the page gets priority: enough to
            // get the largest contentful paint moving early without making
            // every image compete for the connection.
            priority={isFirstVisibleCard && cardIndex === 0}
            podcast={podcast}
            playlist={podcasts}
          />
        ))}
        {isLoading && <Loader />}
      </div>
      {/*
        The grid's paging sentinel. "infinite" mode drops it once everything is
        revealed, so a short list ends with no empty footer under it; the plain
        grid keeps it mounted at all times, because its observer is attached
        while expanded and would find nothing to watch otherwise.
      */}
      {layout === "infinite" ? (
        visibleCount < podcasts.length && <div ref={loaderRef} />
      ) : (
        <div ref={loaderRef} />
      )}
    </section>
  );
}
