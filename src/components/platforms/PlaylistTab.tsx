import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import type { PlatformPlaylist } from "@/lib/types";
import PlaylistCard from "@/components/playlists/PlaylistCard";
import PlaylistCardSkeleton from "@/components/skeletons/PlaylistCardSkeleton";
import CatalogueErrorState from "@/components/CatalogueErrorState";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 18;

export type EntityKind = "platform" | "artist";

type PlaylistMode = "exclusive" | "any";

interface PlaylistTabProps {
  kind: EntityKind;
  name: string;
}

function parsePage(raw: string | null): number {
  if (!raw || !/^\d+$/.test(raw)) return 1;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= 1 ? value : 1;
}

function parseMode(raw: string | null): PlaylistMode {
  return raw === "any" ? "any" : "exclusive";
}

function pageItems(
  currentPage: number,
  totalPages: number,
): Array<number | "ellipsis"> {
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

function PlaylistGridSkeleton() {
  return (
    <div
      className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6"
      aria-busy="true"
      aria-label="Loading playlists"
    >
      {Array.from({ length: PAGE_SIZE }).map((_, index) => (
        <PlaylistCardSkeleton key={index} />
      ))}
    </div>
  );
}

export default function PlaylistTab({ kind, name }: PlaylistTabProps) {
  const entityLabel = kind === "artist" ? "artist" : "platform";
  const [searchParams, setSearchParams] = useSearchParams();
  const mode = parseMode(searchParams.get("playlistMode"));
  const page = parsePage(searchParams.get("playlistPage"));

  const [playlists, setPlaylists] = useState<PlatformPlaylist[]>([]);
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
        ? apiClient.getArtistPlaylists(name, {
            mode,
            page,
            limit: PAGE_SIZE,
            include_items: true,
          })
        : apiClient.getPlatformPlaylists(name, {
            mode,
            page,
            limit: PAGE_SIZE,
            include_items: true,
          });
    fetchPromise
      .then((result) => {
        if (!active) return;
        setPlaylists(result.playlists);
        setTotalPages(result.totalPages);
      })
      .catch((err) => {
        if (!active) return;
        console.error("Error fetching platform playlists:", err);
        setPlaylists([]);
        setTotalPages(0);
        setError(true);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [kind, name, mode, page, retryCount]);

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

  const handleModeChange = (value: string) => {
    const nextMode = parseMode(value);
    if (nextMode === mode) return;
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("playlistMode", nextMode);
    nextParams.set("playlistPage", "1");
    setSearchParams(nextParams);
  };

  const goToPage = useCallback(
    (nextPage: number) => {
      if (nextPage < 1 || (totalPages > 0 && nextPage > totalPages)) return;
      const nextParams = new URLSearchParams(searchParams);
      nextParams.set("playlistPage", String(nextPage));
      setSearchParams(nextParams);
    },
    [searchParams, setSearchParams, totalPages],
  );

  const pages = useMemo(
    () => pageItems(page, totalPages),
    [page, totalPages],
  );

  const emptyMessage =
    mode === "exclusive"
      ? `No exclusive playlists found for this ${entityLabel}.`
      : `No playlists include audios from this ${entityLabel}.`;

  const renderResults = () => {
    if (isLoading) {
      return <PlaylistGridSkeleton />;
    }
    if (error) {
      return (
        <CatalogueErrorState
          title="Could not load platform playlists"
          onRetry={() => setRetryCount((count) => count + 1)}
        />
      );
    }
    if (playlists.length === 0) {
      return (
        <div className="flex h-48 items-center justify-center rounded-md border border-dashed">
          <p className="text-muted-foreground">{emptyMessage}</p>
        </div>
      );
    }
    return (
      <>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {playlists.map((playlist) => (
            <PlaylistCard key={playlist.id} playlist={playlist} />
          ))}
        </div>

        {totalPages > 1 && (
          <nav
            aria-label="Playlist pagination"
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
                  className={cn(
                    "min-w-9",
                    item === page && "pointer-events-none",
                  )}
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
    );
  };

  return (
    <div ref={topRef} className="scroll-mt-4">
      <Tabs value={mode} onValueChange={handleModeChange} className="w-full">
        <div className="mb-6 flex flex-col items-start justify-between gap-4 md:flex-row md:items-center">
          <TabsList aria-label="Playlist scope">
            <TabsTrigger value="exclusive">Exclusive</TabsTrigger>
            <TabsTrigger value="any">Includes</TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="exclusive">{renderResults()}</TabsContent>
        <TabsContent value="any">{renderResults()}</TabsContent>
      </Tabs>
    </div>
  );
}
