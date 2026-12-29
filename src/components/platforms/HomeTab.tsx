import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { LayoutGrid, Mic, Radio } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import type {
  ArtistPlatform,
  PlatformArtist,
  PlatformCategory,
  PlatformPlaylist,
  Podcast,
} from "@/lib/types";

export type EntityKind = "platform" | "artist";
import PodcastCard from "@/components/podcasts/PodcastCard";
import CatalogueCard from "@/components/catalogue/CatalogueCard";
import PodcastRow, {
  ROW_HEADER_TITLE,
  ROW_ITEM,
} from "@/components/podcasts/PodcastRow";
import HorizontalSectionSkeleton from "@/components/skeletons/HorizontalSectionSkeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { useInfiniteScroll } from "@/hooks/use-infinite-scroll";

/** How many playlists one scroll step appends. */
const PLAYLISTS_PER_PAGE = 5;
/**
 * Matches the home page row (CategorySection's ROW_FIRST_PAGE / ROW_PAGE):
 * a screen and a half first so the first swipe lands on cards, then
 * half-screens as the listener drags toward the end.
 */
const RECENT_FIRST_PAGE = 12;
const RECENT_PAGE = 10;

interface HomeTabProps {
  kind: EntityKind;
  name: string;
}

function SectionError({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center gap-3 rounded-md border border-dashed px-4 py-8 text-center"
    >
      <p className="text-sm text-muted-foreground">{message}</p>
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}

/** One skeleton row of playlist cards — never renders itself. */
function PlaylistRowSkeleton({ compact = false }: { compact?: boolean }) {
  const cards = compact ? 4 : 6;
  return (
    <section aria-hidden="true" className="space-y-4">
      <Skeleton className="h-6 w-48 rounded-md" />
      <div className="flex gap-4 sm:gap-6">
        {Array.from({ length: cards }).map((_, index) => (
          <Skeleton key={index} className="h-44 w-32 shrink-0 rounded-md" />
        ))}
      </div>
    </section>
  );
}

function HomeTab({ kind, name }: HomeTabProps) {
  const entityLabel = kind === "artist" ? "artist" : "platform";
  const [recentPodcasts, setRecentPodcasts] = useState<Podcast[]>([]);
  const [recentLoading, setRecentLoading] = useState(true);
  const [recentError, setRecentError] = useState(false);
  /** False once a page comes back short — the row has reached the end. */
  const [recentHasMore, setRecentHasMore] = useState(true);
  const [recentLoadingMore, setRecentLoadingMore] = useState(false);
  /** A failed append; the loaded cards stay and an inline Retry appears. */
  const [recentMoreError, setRecentMoreError] = useState(false);

  const [categories, setCategories] = useState<PlatformCategory[]>([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [categoriesError, setCategoriesError] = useState(false);

  const [related, setRelated] = useState<(PlatformArtist | ArtistPlatform)[]>(
    [],
  );
  const [relatedLoading, setRelatedLoading] = useState(true);
  const [relatedError, setRelatedError] = useState(false);

  const [playlists, setPlaylists] = useState<PlatformPlaylist[]>([]);
  /** The next playlist page to request; 1 is loaded on mount. */
  const [playlistPage, setPlaylistPage] = useState(1);
  const [playlistTotalPages, setPlaylistTotalPages] = useState(1);
  const [playlistsLoading, setPlaylistsLoading] = useState(true);
  const [playlistsLoadingMore, setPlaylistsLoadingMore] = useState(false);
  const [playlistsError, setPlaylistsError] = useState(false);
  const [playlistsMoreError, setPlaylistsMoreError] = useState(false);
  const loadMoreRef = useRef<HTMLDivElement>(null);

  const loadRecent = useCallback(async () => {
    setRecentLoading(true);
    setRecentError(false);
    setRecentMoreError(false);
    try {
      const result =
        kind === "artist"
          ? await apiClient.getArtistPodcasts(name, {
              page: 1,
              limit: RECENT_FIRST_PAGE,
            })
          : await apiClient.getPlatformPodcasts(name, {
              page: 1,
              limit: RECENT_FIRST_PAGE,
            });
      setRecentPodcasts(result.podcasts);
      setRecentHasMore(result.podcasts.length >= RECENT_FIRST_PAGE);
    } catch {
      setRecentPodcasts([]);
      setRecentError(true);
    } finally {
      setRecentLoading(false);
    }
  }, [kind, name]);

  /**
   * Appends the next batch to the row. Mirrors the home page's CategorySection:
   * an absolute offset into the list it holds (so a 12-then-10 sequence never
   * re-requests a window), a short page meaning "nothing left", and a failure
   * that keeps every loaded card on screen.
   */
  const loadMoreRecent = useCallback(async () => {
    // One request at a time; PodcastRow also detaches its observer while
    // `loading` is true, so a fast drag cannot queue a second fetch.
    if (recentLoading || recentLoadingMore) return;
    // The end is reached unless an error is waiting for its manual retry.
    if (!recentHasMore && !recentMoreError) return;
    setRecentLoadingMore(true);
    setRecentMoreError(false);
    try {
      const result =
        kind === "artist"
          ? await apiClient.getArtistPodcasts(name, {
              offset: recentPodcasts.length,
              limit: RECENT_PAGE,
            })
          : await apiClient.getPlatformPodcasts(name, {
              offset: recentPodcasts.length,
              limit: RECENT_PAGE,
            });
      setRecentPodcasts((prev) => {
        // New audios can shift the ordering between requests, so a window may
        // hand back something already on screen.
        const seen = new Set(prev.map((podcast) => podcast.id));
        return [...prev, ...result.podcasts.filter((podcast) => !seen.has(podcast.id))];
      });
      setRecentHasMore(result.podcasts.length >= RECENT_PAGE);
    } catch {
      setRecentMoreError(true);
      // Stops the row's observer too, so a failing endpoint is hit once per
      // Retry tap rather than on every scroll frame.
      setRecentHasMore(false);
    } finally {
      setRecentLoadingMore(false);
    }
  }, [kind, name, recentLoading, recentLoadingMore, recentHasMore, recentMoreError, recentPodcasts]);

  const loadCategories = useCallback(async () => {
    setCategoriesLoading(true);
    setCategoriesError(false);
    try {
      setCategories(
        await (kind === "artist"
          ? apiClient.getArtistCategories(name)
          : apiClient.getPlatformCategories(name)),
      );
    } catch {
      setCategories([]);
      setCategoriesError(true);
    } finally {
      setCategoriesLoading(false);
    }
  }, [kind, name]);

  const loadRelated = useCallback(async () => {
    setRelatedLoading(true);
    setRelatedError(false);
    try {
      setRelated(
        kind === "artist"
          ? await apiClient.getArtistPlatforms(name)
          : await apiClient.getPlatformArtists(name),
      );
    } catch {
      setRelated([]);
      setRelatedError(true);
    } finally {
      setRelatedLoading(false);
    }
  }, [kind, name]);

  /**
   * `append` adds the next page to the row; otherwise it replaces it. Both
   * branches own their loading and error flags so a failed "load more" never
   * hides the playlists that are already on screen.
   */
  const loadPlaylists = useCallback(
    async (page: number, append: boolean) => {
      if (append) {
        setPlaylistsLoadingMore(true);
        setPlaylistsMoreError(false);
      } else {
        setPlaylistsLoading(true);
        setPlaylistsError(false);
      }
      try {
        const result =
          kind === "artist"
            ? await apiClient.getArtistPlaylists(name, {
                mode: "any",
                page,
                limit: PLAYLISTS_PER_PAGE,
                include_items: true,
              })
            : await apiClient.getPlatformPlaylists(name, {
                mode: "any",
                page,
                limit: PLAYLISTS_PER_PAGE,
                include_items: true,
              });
        setPlaylists((current) =>
          append ? [...current, ...result.playlists] : result.playlists,
        );
        setPlaylistTotalPages(result.totalPages);
        setPlaylistPage(page + 1);
      } catch {
        if (append) {
          setPlaylistsMoreError(true);
        } else {
          setPlaylistsError(true);
        }
      } finally {
        if (append) {
          setPlaylistsLoadingMore(false);
        } else {
          setPlaylistsLoading(false);
        }
      }
    },
    [kind, name],
  );

  // Loaders live at component scope, so the retry buttons can call them
  // directly instead of reaching into an effect's closure.
  useEffect(() => {
    void loadRecent();
    void loadCategories();
    void loadRelated();
  }, [loadRecent, loadCategories, loadRelated]);

  useEffect(() => {
    void loadPlaylists(1, false);
  }, [loadPlaylists]);

  const hasMorePlaylists = playlistPage <= playlistTotalPages;

  const handleLoadMorePlaylists = useCallback(() => {
    if (playlistsLoading || playlistsLoadingMore) return;
    if (playlistsError || playlistsMoreError) return;
    if (playlistPage > playlistTotalPages) return;
    void loadPlaylists(playlistPage, true);
  }, [
    loadPlaylists,
    playlistsLoading,
    playlistsLoadingMore,
    playlistsError,
    playlistsMoreError,
    playlistPage,
    playlistTotalPages,
  ]);

  // The sentinel sits under the last playlist row; reaching it asks for the
  // next five. Disabled once every page has landed or a fetch is in flight,
  // so one pass can only ever queue a single request.
  useInfiniteScroll(
    loadMoreRef,
    handleLoadMorePlaylists,
    hasMorePlaylists &&
      playlists.length > 0 &&
      !playlistsLoading &&
      !playlistsLoadingMore &&
      !playlistsError &&
      !playlistsMoreError,
  );

  return (
    <div className="space-y-8">
      <div>
        {recentLoading ? (
          <HorizontalSectionSkeleton
            title="Recently Added"
            kind="podcast"
            count={RECENT_FIRST_PAGE}
          />
        ) : recentError ? (
          <section className="space-y-4">
            <h2 className={ROW_HEADER_TITLE}>Recently Added</h2>
            <SectionError
              message="Could not load recently added audios."
              onRetry={() => void loadRecent()}
            />
          </section>
        ) : recentPodcasts.length > 0 ? (
          <>
            <PodcastRow
              title="Recently Added"
              onLoadMore={loadMoreRecent}
              hasMore={recentHasMore}
              loading={recentLoadingMore}
            >
              {recentPodcasts.map((podcast, index) => (
                <div key={podcast.id} className={ROW_ITEM}>
                  <PodcastCard
                    podcast={podcast}
                    playlist={recentPodcasts}
                    priority={index === 0}
                  />
                </div>
              ))}
            </PodcastRow>
            {recentMoreError && (
              <div className="mt-2 flex items-center gap-3 text-sm text-muted-foreground">
                <span>Could not load more audios.</span>
                <Button
                  variant="link"
                  size="sm"
                  onClick={() => void loadMoreRecent()}
                >
                  Retry
                </Button>
              </div>
            )}
          </>
        ) : (
          <section className="space-y-4">
            <h2 className={ROW_HEADER_TITLE}>Recently Added</h2>
            <div className="flex h-32 items-center justify-center rounded-md border border-dashed">
              <p className="text-muted-foreground">
                No audios found for this {entityLabel}.
              </p>
            </div>
          </section>
        )}
      </div>

      <div>
        {categoriesLoading ? (
          <HorizontalSectionSkeleton
            title="Categories"
            kind="podcast"
            count={6}
          />
        ) : categoriesError ? (
          <section className="space-y-4">
            <h2 className={ROW_HEADER_TITLE}>Categories</h2>
            <SectionError
              message={`Could not load categories for this ${entityLabel}.`}
              onRetry={() => void loadCategories()}
            />
          </section>
        ) : categories.length > 0 ? (
          <PodcastRow title="Categories">
            {categories.map((category) => (
              <div key={category.uuid} className={ROW_ITEM}>
                <CatalogueCard
                  to={`/categories/${encodeURIComponent(category.name)}`}
                  name={category.name}
                  imageUrl={category.image_url}
                  icon={LayoutGrid}
                  podcastCount={category.podcast_count}
                />
              </div>
            ))}
          </PodcastRow>
        ) : (
          <section className="space-y-4">
            <h2 className={ROW_HEADER_TITLE}>Categories</h2>
            <p className="text-muted-foreground">
              No categories found for this {entityLabel}.
            </p>
          </section>
        )}
      </div>

      <div>
        {relatedLoading ? (
          <HorizontalSectionSkeleton
            title={kind === "artist" ? "Platforms" : "Artists"}
            kind="podcast"
            count={6}
          />
        ) : relatedError ? (
          <section className="space-y-4">
            <h2 className={ROW_HEADER_TITLE}>
              {kind === "artist" ? "Platforms" : "Artists"}
            </h2>
            <SectionError
              message={`Could not load ${entityLabel}s for this ${entityLabel}.`}
              onRetry={() => void loadRelated()}
            />
          </section>
        ) : related.length > 0 ? (
          <PodcastRow title={kind === "artist" ? "Platforms" : "Artists"}>
            {related.map((relatedItem) => (
              <div key={relatedItem.uuid} className={ROW_ITEM}>
                <CatalogueCard
                  to={`/${
                    kind === "artist" ? "platforms" : "artists"
                  }/${encodeURIComponent(relatedItem.name)}`}
                  name={relatedItem.name}
                  imageUrl={relatedItem.image_url}
                  icon={kind === "artist" ? Radio : Mic}
                  podcastCount={relatedItem.podcast_count}
                />
              </div>
            ))}
          </PodcastRow>
        ) : (
          <section className="space-y-4">
            <h2 className={ROW_HEADER_TITLE}>
              {kind === "artist" ? "Platforms" : "Artists"}
            </h2>
            <p className="text-muted-foreground">
              No {entityLabel}s found for this {entityLabel}.
            </p>
          </section>
        )}
      </div>

      <div>
        {playlistsLoading ? (
          <div className="space-y-8">
            <PlaylistRowSkeleton />
            <PlaylistRowSkeleton />
          </div>
        ) : playlistsError && playlists.length === 0 ? (
          <section className="space-y-4">
            <h2 className={ROW_HEADER_TITLE}>Playlists</h2>
            <SectionError
              message={`Could not load playlists for this ${entityLabel}.`}
              onRetry={() => void loadPlaylists(1, false)}
            />
          </section>
        ) : playlists.length === 0 ? (
          <section className="space-y-4">
            <h2 className={ROW_HEADER_TITLE}>Playlists</h2>
            <p className="text-muted-foreground">
              No playlists found for this {entityLabel}.
            </p>
          </section>
        ) : (
          <div className="space-y-8">
            {playlists.map((playlist, playlistIndex) => {
              const playlistPodcasts = playlist.podcasts ?? [];
              const playlistLink = `/playlists/${encodeURIComponent(playlist.id)}`;
              const viewLink = (
                <Button asChild variant="ghost" size="sm">
                  <Link to={playlistLink}>View playlist</Link>
                </Button>
              );

              return playlistPodcasts.length > 0 ? (
                <PodcastRow
                  key={playlist.id}
                  title={playlist.name}
                >
                  {playlistPodcasts.map((podcast, index) => (
                    <div key={podcast.id} className={ROW_ITEM}>
                      <PodcastCard
                        podcast={podcast}
                        playlist={playlistPodcasts}
                        priority={playlistIndex === 0 && index === 0}
                      />
                    </div>
                  ))}
                </PodcastRow>
              ) : (
                <section key={playlist.id} className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <h2 className={ROW_HEADER_TITLE}>{playlist.name}</h2>
                    {viewLink}
                  </div>
                  <p className="text-sm text-muted-foreground">
                    This playlist has no audios yet.
                  </p>
                </section>
              );
            })}

            {playlistsLoadingMore && <PlaylistRowSkeleton compact />}
            {playlistsMoreError && (
              <SectionError
                message="Could not load more playlists."
                onRetry={() => void loadPlaylists(playlistPage, true)}
              />
            )}
            {hasMorePlaylists && (
              <div
                ref={loadMoreRef}
                className="h-px w-full"
                aria-hidden="true"
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default HomeTab;
