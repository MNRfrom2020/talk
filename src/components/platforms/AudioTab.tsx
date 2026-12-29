import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import type { Podcast } from "@/lib/types";
import PodcastCard from "@/components/podcasts/PodcastCard";
import PodcastGridSkeleton from "@/components/skeletons/PodcastGridSkeleton";
import CatalogueErrorState from "@/components/CatalogueErrorState";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 18;

export type EntityKind = "platform" | "artist";

interface AudioTabProps {
  kind: EntityKind;
  name: string;
}

function parsePage(raw: string | null): number {
  if (!raw || !/^\d+$/.test(raw)) return 1;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= 1 ? value : 1;
}

function pageItems(currentPage: number, totalPages: number): Array<number | "ellipsis"> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }
  const items: Array<number | "ellipsis"> = [1];
  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);
  if (start > 2) items.push("ellipsis");
  for (let page = start; page <= end; page += 1) items.push(page);
  if (end < totalPages - 1) items.push("ellipsis");
  items.push(totalPages);
  return items;
}

export default function AudioTab({ kind, name }: AudioTabProps) {
  const entityLabel = kind === "artist" ? "artist" : "platform";
  const [searchParams, setSearchParams] = useSearchParams();
  const page = parsePage(searchParams.get("page"));
  const [podcasts, setPodcasts] = useState<Podcast[]>([]);
  const [totalPages, setTotalPages] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const topRef = useRef<HTMLDivElement>(null);
  const lastPageRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setError(false);

    const fetchPromise =
      kind === "artist"
        ? apiClient.getArtistPodcasts(name, { page, limit: PAGE_SIZE })
        : apiClient.getPlatformPodcasts(name, { page, limit: PAGE_SIZE });
    fetchPromise
      .then((result) => {
        if (!active) return;
        setPodcasts(result.podcasts);
        setTotalPages(result.totalPages);
      })
      .catch((err) => {
        if (!active) return;
        console.error("Error fetching platform audios:", err);
        setPodcasts([]);
        setTotalPages(0);
        setError(true);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [kind, name, page, retryCount]);

  useEffect(() => {
    if (lastPageRef.current === null) {
      lastPageRef.current = page;
      return;
    }
    if (lastPageRef.current !== page) {
      lastPageRef.current = page;
      topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [page]);

  const goToPage = useCallback(
    (nextPage: number) => {
      if (nextPage < 1 || (totalPages > 0 && nextPage > totalPages)) return;
      const nextParams = new URLSearchParams(searchParams);
      if (nextPage === 1) {
        nextParams.delete("page");
      } else {
        nextParams.set("page", String(nextPage));
      }
      setSearchParams(nextParams);
    },
    [searchParams, setSearchParams, totalPages],
  );

  const pages = useMemo(
    () => pageItems(page, totalPages),
    [page, totalPages],
  );

  return (
    <div ref={topRef} className="scroll-mt-4">
      {isLoading ? (
        <PodcastGridSkeleton count={PAGE_SIZE} />
      ) : error ? (
        <CatalogueErrorState
          title={`Could not load ${entityLabel} audios`}
          onRetry={() => setRetryCount((count) => count + 1)}
        />
      ) : podcasts.length > 0 ? (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {podcasts.map((podcast, index) => (
              <PodcastCard
                key={podcast.id}
                podcast={podcast}
                playlist={podcasts}
                priority={index === 0}
              />
            ))}
          </div>

          {totalPages > 1 && (
            <nav
              aria-label="Audio pagination"
              className="mt-8 flex flex-wrap items-center justify-center gap-2"
            >
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => goToPage(page - 1)}
                disabled={page <= 1}
              >
                <ChevronLeft className="mr-1 h-4 w-4" aria-hidden="true" />
                Prev
              </Button>

              {pages.map((item, index) =>
                item === "ellipsis" ? (
                  <span
                    key={`ellipsis-${index}`}
                    className="px-2 text-sm text-muted-foreground"
                    aria-hidden="true"
                  >
                    …
                  </span>
                ) : (
                  <Button
                    key={item}
                    type="button"
                    variant={item === page ? "default" : "outline"}
                    size="sm"
                    className={cn("min-w-9", item === page && "pointer-events-none")}
                    aria-label={`Page ${item}`}
                    aria-current={item === page ? "page" : undefined}
                    onClick={() => goToPage(item)}
                  >
                    {item}
                  </Button>
                ),
              )}

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => goToPage(page + 1)}
                disabled={page >= totalPages}
              >
                Next
                <ChevronRight className="ml-1 h-4 w-4" aria-hidden="true" />
              </Button>
            </nav>
          )}
        </>
      ) : (
        <div className="flex h-48 items-center justify-center rounded-md border border-dashed">
          <p className="text-muted-foreground">
            No podcasts found for this {entityLabel}.
          </p>
        </div>
      )}
    </div>
  );
}
