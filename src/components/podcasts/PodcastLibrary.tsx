
import { usePodcast } from "@/context/PodcastContext";
import { apiClient } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { useMemo, useState, useEffect, useCallback } from "react";
import { usePlaylist } from "@/context/PlaylistContext";
import PlaylistCard from "../playlists/PlaylistCard";
import PodcastRow, { ROW_ITEM } from "./PodcastRow";
import CategorySection from "./CategorySection";
import ForYouSection from "./ForYouSection";
import HorizontalSectionSkeleton from "@/components/skeletons/HorizontalSectionSkeleton";
import CatalogueErrorState from "@/components/CatalogueErrorState";
import { Skeleton } from "@/components/ui/skeleton";
import { Loader2 } from "lucide-react";

// Only the first few sections render initially. Ten sections at six cards each
// meant sixty <img> elements on one screen, and the browser started fetching
// all sixty cover images at once — about 3.6 MB before the listener had looked
// at anything. Further sections appear as the user scrolls, which is also what
// the IntersectionObserver below already does.
const INITIAL_VISIBLE_SECTIONS = 3;
const SECTION_INCREMENT = 3;


// Fisher-Yates (aka Knuth) Shuffle
function shuffleArray<T>(array: T[]): T[] {
  if (typeof window === "undefined") {
    // Return original array on server
    return array;
  }
  const newArray = [...array];
  for (let i = newArray.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [newArray[i], newArray[j]] = [newArray[j], newArray[i]];
  }
  return newArray;
}

const Loader = () => (
  <div className="col-span-full flex items-center justify-center py-8">
    <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
  </div>
);

type SectionDefinition =
  | { type: "category"; name: string }
  | { type: "artist"; name: string }
  | { type: "platform"; name: string };

export default function PodcastLibrary({
  showTitle = true,
}: {
  showTitle?: boolean;
}) {
  const {
    podcasts,
    metadata,
    isLoading: podcastsLoading,
    error: podcastsError,
    reload: reloadPodcasts,
  } = usePodcast();
  const {
    playlists,
    isLoading: playlistsLoading,
    error: playlistsError,
    reload: reloadPlaylists,
  } = usePlaylist();
  const [visibleSections, setVisibleSections] = useState(
    INITIAL_VISIBLE_SECTIONS,
  );
  const [shuffledSections, setShuffledSections] = useState<SectionDefinition[]>([]);
  // The sentinel as an element, not a ref object: the skeleton branch returns
  // no sentinel, so a ref alone never changes identity when the real content
  // mounts — the observer would be built once against `null` and never rebuilt.
  const [loaderEl, setLoaderEl] = useState<HTMLDivElement | null>(null);
  const [isSectionLoading, setIsSectionLoading] = useState(false);
  const [isClient, setIsClient] = useState(false);
  const [platforms, setPlatforms] = useState<
    Array<{ uuid: string; name: string; podcast_count?: number | null }>
  >([]);

  useEffect(() => {
    setIsClient(true);
  }, []);

  const predefinedPlaylists = useMemo(() => {
    // 🎯 Filter: Only show playlists that have cover art OR at least 1 audio
    // This ensures playlists with cover art show even if they're empty
    // And playlists with audios show even if cover art is missing
    return [...playlists.filter((p) => p.isPredefined && ((p.audioCount || 0) > 0 || p.coverArt))].sort((a, b) => {
        const dateA = new Date(a.created_at).getTime();
        const dateB = new Date(b.created_at).getTime();
        return dateB - dateA;
    });
  }, [playlists]);

  useEffect(() => {
    if (!metadata) return;

    // 🎯 Filter out Quran & Nasheed to avoid duplicates (Quran has fixed section, Nasheed is reserved)
    const filteredCategories = metadata.categories.filter(
      name => name !== 'Quran' && name !== 'Nasheed'
    );

    const categorySections: SectionDefinition[] = filteredCategories.map(name => ({ type: "category", name }));
    const artistSections: SectionDefinition[] = metadata.artists.map(name => ({ type: "artist", name }));
    const platformSections: SectionDefinition[] = platforms
      .filter((p) => (p.podcast_count ?? 0) > 0)
      .map((p) => ({ type: "platform", name: p.name }));

    // The taxonomy lists have no DISTINCT on name, so two rows with the same
    // name would otherwise render two sections under one React key.
    const seen = new Set<string>();
    const combined = [...categorySections, ...artistSections, ...platformSections].filter(
      (section) => {
        const key = `${section.type}-${section.name}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      },
    );
    setShuffledSections(shuffleArray(combined));
  }, [metadata, platforms]);

  // Fetch the platform list once; a failed call never breaks categories/artists.
  useEffect(() => {
    let cancelled = false;
    apiClient
      .get("platforms.php", { action: "list" })
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data) ? data : [];
        setPlatforms(list);
      })
      .catch(() => {
        // Platforms are optional on the homepage — ignore failures gracefully.
        setPlatforms([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);


  const displayedSections = useMemo(() => {
    return shuffledSections.slice(0, visibleSections);
  }, [shuffledSections, visibleSections]);

  const hasMoreSections = visibleSections < shuffledSections.length;

  const loadMoreSections = useCallback(() => {
    if (isSectionLoading) return;
    setIsSectionLoading(true);
    setTimeout(() => {
      setVisibleSections(
        (prev) => prev + SECTION_INCREMENT,
      );
      setIsSectionLoading(false);
    }, 500); 
  }, [isSectionLoading]);

  useEffect(() => {
    if (!loaderEl || !hasMoreSections) return;
    if (typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (
          entries[0].isIntersecting &&
          hasMoreSections &&
          !isSectionLoading
        ) {
          loadMoreSections();
        }
      },
      { rootMargin: "200px" },
    );

    observer.observe(loaderEl);
    return () => observer.disconnect();
  }, [loaderEl, hasMoreSections, isSectionLoading, loadMoreSections]);


  // Initial load shows skeletons for every fixed default section. Once the
  // requests settle (success or failure), data decides which sections stay.
  if (!isClient || podcastsLoading || playlistsLoading) {
    return (
      <main className={cn("p-4 sm:p-6 lg:p-8", "pb-24 md:pb-8")}>
        <hr className="h-20 border-transparent md:hidden" />
        <div className="space-y-8">
          {showTitle && (
            <Skeleton className="mb-6 h-9 w-48" aria-hidden="true" />
          )}
          <HorizontalSectionSkeleton title="Recently Added" kind="podcast" />
          <HorizontalSectionSkeleton title="Playlists" kind="playlist" />
          <HorizontalSectionSkeleton title="Quran" kind="podcast" />
        </div>
      </main>
    );
  }

  if (podcastsError || playlistsError) {
    return (
      <main className={cn("p-4 sm:p-6 lg:p-8", "pb-24 md:pb-8")}>
        <hr className="h-20 border-transparent md:hidden" />
        <div className="space-y-8">
          {showTitle && (
            <h1 className="font-headline mb-6 text-3xl font-bold tracking-tight">
              Browse All
            </h1>
          )}
          <CatalogueErrorState
            onRetry={() => {
              reloadPodcasts();
              reloadPlaylists();
            }}
          />
        </div>
      </main>
    );
  }

  return (
    <main
      className={cn("p-4 sm:p-6 lg:p-8", "pb-24 md:pb-8")}
    >
      <hr className="h-20 border-transparent md:hidden" />
      <div className="space-y-8">
        {showTitle && (
          <h1 className="font-headline mb-6 text-3xl font-bold tracking-tight">
            Browse All
          </h1>
        )}
        
        {/* Fixed Section 1: Recently Added */}
        <CategorySection
          title="Recently Added"
          podcasts={podcasts}
          type="recent"
          layout="row"
        />

        {/* Fixed Section 2: For You (Personalized Suggestions) */}
        <ForYouSection />

        {/* Fixed Section 3: Playlists
            The whole list is already in memory — this section never paged — so
            the row needs no sentinel, only the scroll. */}
        {predefinedPlaylists.length > 0 && (
          <PodcastRow title="Playlists">
            {predefinedPlaylists.map((playlist) => (
              <div key={playlist.id} className={ROW_ITEM}>
                <PlaylistCard playlist={playlist} />
              </div>
            ))}
          </PodcastRow>
        )}

        {/* Fixed Section 4: Quran */}
        <CategorySection
          title="Quran"
          type="quran"
          name="Quran"
          layout="row"
        />

        {/* Shuffled Dynamic Sections (Lazy Loaded) */}
        {displayedSections.map((section, sectionIndex) => (
          <CategorySection
            key={`${section.type}-${section.name}`}
            title={section.name}
            type={section.type}
            name={section.name}
            layout="row"
            // Only the topmost section's first cover is the page's largest
            // paint; the rest load at their own pace.
            isFirstOnPage={sectionIndex === 0}
          />
        ))}

        <div ref={setLoaderEl}>
           {hasMoreSections && <Loader />}
        </div>

      </div>
    </main>
  );
}
