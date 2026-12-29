import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { LayoutGrid } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import type {
  PlatformCategory,
  PlatformPlaylist,
  Podcast,
} from "@/lib/types";
import PodcastCard from "@/components/podcasts/PodcastCard";
import CatalogueCard from "@/components/catalogue/CatalogueCard";
import PodcastRow, {
  ROW_HEADER_TITLE,
  ROW_ITEM,
} from "@/components/podcasts/PodcastRow";
import HorizontalSectionSkeleton from "@/components/skeletons/HorizontalSectionSkeleton";
import PodcastCardSkeleton from "@/components/skeletons/PodcastCardSkeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { useInfiniteScroll } from "@/hooks/use-infinite-scroll";

const PLAYLISTS_PER_PAGE = 5;

interface HomeTabProps {
  platformName: string;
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

function PlaylistRowSkeleton({ compact = false }: { compact?: boolean }) {
  return (
    <section aria-hidden="true" className="space-y-4">
      <PlaylistRowSkeleton compact />
      <PlaylistRowSkeleton compact />
    </section>
  );
}

function HomeTab({ platformName }: HomeTabProps) {
  const [active, setActive] = useState(true);
  const [recentLoading, setRecentLoading] = useState(false);
  const [recentError, setRecentError] = useState(false);
  const [recentPodcasts, setRecentPodcasts] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(false);
  const [categoriesError, setCategoriesError] = useState(false);
  const [categories, setCategories] = useState([]);
  const [artistsLoading, setArtistsLoading] = useState(false);
  const [artistsError, setArtistsError] = useState(false);
  const [artists, setArtists] = useState([]);
  const [playlistsLoading, setPlaylistsLoading] = useState(false);
  const [playlistsError, setPlaylistsError] = useState(false);
  const [playlists, setPlaylists] = useState([]);
  const [playlistPage, setPlaylistPage] = useState(1);
  const [playlistTotalPages, setPlaylistTotalPages] = useState(1);

  useEffect(() => {
    // Fetch categories
    const loadCategories = async () => {
      setCategoriesLoading(true);
      try {
        const data = await apiClient.get(`/platforms/${platformName}/categories`);
        setCategories(data.categories || []);
      } catch (err) {
        setCategoriesError(true);
      } finally {
        setCategoriesLoading(false);
      }
    };

    // Fetch artists
    const loadArtists = async () => {
      setArtistsLoading(true);
      try {
        const data = await apiClient.get(`/platforms/${platformName}/artists`);
        setArtists(data.artists || []);
      } catch (err) {
        setArtistsError(true);
      } finally {
        setArtistsLoading(false);
      }
    };

    // Fetch playlists
    const loadPlaylists = async () => {
      setPlaylistsLoading(true);
      try {
        const data = await apiClient.get(`/platforms/${platformName}/playlists?page=1`);
        setPlaylists(data.playlists || []);
        setPlaylistTotalPages(data.totalPages || 1);
      } catch (err) {
        setPlaylistsError(true);
      } finally {
        setPlaylistsLoading(false);
      }
    };

    loadCategories();
    loadArtists();
    loadPlaylists();
  }, [platformName]);

  const handleRetryCategories = () => {
    setCategoriesError(false);
    loadCategories();
  };

  const handleRetryArtists = () => {
    setArtistsError(false);
    loadArtists();
  };

  const handleRetryPlaylists = () => {
    setPlaylistsError(false);
    loadPlaylists();
  };

  useInfiniteScroll(
    undefined,
    () => {
      if (playlistsLoading || playlistsError) return;
      setPlaylistPage((current) => current + 1);
    },
    playlists.length < playlistTotalPages &&
      !playlistsLoading &&
      !playlistsError,
  );

  return (
    <div className="space-y-8">
      <div>
        {recentLoading ? (
          <HorizontalSectionSkeleton
            title="Recently Added"
            kind="podcast"
            count={6}
          />
        ) : recentError ? (
          <section className="space-y-4">
            <h2 className={ROW_HEADER_TITLE}>Recently Added</h2>
            <SectionError
              message="Could not load recently added audios."
              onRetry={handleRetryPlaylists}
            />
          </section>
        ) : recentPodcasts.length > 0 ? (
          <PodcastRow
            title="Recently Added"
            headerAction={
              <Button asChild variant="ghost" size="sm">
                <Link
                  to={{
                    pathname: location.pathname,
                    search: `?${recentPodcasts.length > 0 ? "" : ""}`,
                  }}
                >
                  View all
                </Link>
              </Button>
            }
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
        ) : (
          <section className="space-y-4">
            <h2 className={ROW_HEADER_TITLE}>Recently Added</h2>
            <div className="flex h-32 items-center justify-center rounded-md border border-dashed">
              <p className="text-muted-foreground">
                No audios found for this platform.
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
              message="Could not load categories for this platform."
              onRetry={handleRetryCategories}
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
            <p className="text-muted-foreground">No categories found for this platform.</p>
          </section>
        )}

        {artistsLoading ? (
          <HorizontalSectionSkeleton
            title="Artists"
            kind="podcast"
            count={6}
          />
        ) : artistsError ? (
          <section className="space-y-4">
            <h2 className={ROW_HEADER_TITLE}>Artists</h2>
            <SectionError
              message="Could not load artists for this platform."
              onRetry={handleRetryArtists}
            />
          </section>
        ) : artists.length > 0 ? (
          <PodcastRow title="Artists">
            {artists.map((artist) => (
              <div key={artist.uuid} className={ROW_ITEM}>
                <CatalogueCard
                  to={`/artists/${encodeURIComponent(artist.name)}`}
                  name={artist.name}
                  imageUrl={artist.image_url}
                  icon={Mic}
                  podcastCount={artist.podcast_count}
                />
              </div>
            ))}
          </PodcastRow>
        ) : (
          <section className="space-y-4">
            <h2 className={ROW_HEADER_TITLE}>Artists</h2>
            <p className="text-muted-foreground">No artists found for this platform.</p>
          </section>
        )}

        {playlistsLoading ? (
          <div className="space-y-8">
            <PlaylistRowSkeleton />
            <PlaylistRowSkeleton />
          </div>
        ) : playlistsError && playlists.length === 0 ? (
          <section className="space-y-4">
            <h2 className={ROW_HEADER_TITLE}>Playlists</h2>
            <SectionError
              message="Could not load playlists for this platform."
              onRetry={handleRetryPlaylists}
            />
          </section>
        ) : playlists.length === 0 ? (
          <section className="space-y-4">
            <h2 className={ROW_HEADER_TITLE}>Playlists</h2>
            <p className="text-muted-foreground">No playlists found for this platform.</p>
          </section>
        ) : (
          <>{playlists.map((playlist, playlistIndex) => {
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
                headerAction={viewLink}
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
          })}</>
        )}

        {playlistsLoadingMore && <PlaylistRowSkeleton compact />}
        {playlistsError && playlists.length > 0 && (
          <SectionError
            message="Could not load more playlists."
            onRetry={() => setPlaylistsRetry((count) => count + 1)}
          />
        )}
        {hasMorePlaylists && playlists.length > 0 && (
          <div ref={undefined} className="h-px w-full" aria-hidden="true" />
        )}
      </div>
    </div>
  );
}

export default HomeTab;
