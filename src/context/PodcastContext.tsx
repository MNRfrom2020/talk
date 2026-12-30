import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type ReactNode,
  useEffect,
} from "react";
import type { Podcast } from "@/lib/types";
import { apiClient } from "@/lib/api-client";
import { useUser } from "./UserContext";

interface PodcastMetadata {
  categories: string[];
  artists: string[];
}

interface PodcastContextType {
  podcasts: Podcast[]; // Serves as cache or "Recently Added" list
  metadata: PodcastMetadata | null;
  isLoading: boolean;
  error: string | null;
  reload: () => void;
  addPodcast: (podcast: Omit<Podcast, "id">) => void;
  fetchPodcasts: (params?: { action?: string; category?: string; artist?: string; playlist_id?: string; podcast_ids?: string | string[]; limit?: number; offset?: number }) => Promise<Podcast[]>;
}

const PodcastContext = createContext<PodcastContextType | undefined>(
  undefined,
);

export const usePodcast = () => {
  const context = useContext(PodcastContext);
  if (!context) {
    throw new Error("usePodcast must be used within a PodcastProvider");
  }
  return context;
};

/** Alternate-source arrays; tolerate anything unexpected. */
const toSourceList = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
    .filter((entry) => entry.length > 0);
};

// Map API response to Frontend Podcast type
const mapPodcast = (item: any): Podcast => ({
  id: String(item.id),
  title: item.title ?? "",
  coverArt: item.coverArt ?? item.cover_art ?? "",
  audioUrl: item.audioUrl ?? item.audio_url ?? "",
  audioSources: toSourceList(item.audioSources ?? item.audio_sources),
  coverArtSources: toSourceList(item.coverArtSources ?? item.cover_art_sources),
  duration: typeof item.duration === "number" ? item.duration : null,
  language: item.language ?? null,
  created_at: item.created_at ?? "",
  artist: Array.isArray(item.artist) ? item.artist : [],
  platforms: Array.isArray(item.platforms) ? item.platforms : [],
  categories: Array.isArray(item.categories) ? item.categories : [],
});

export const PodcastProvider = ({ children }: { children: ReactNode }) => {
  const { loading: userLoading } = useUser();
  const [podcasts, setPodcasts] = useState<Podcast[]>([]);
  const [metadata, setMetadata] = useState<PodcastMetadata | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const reload = useCallback(() => {
    setError(null);
    setIsLoading(true);
    setReloadToken((token) => token + 1);
  }, []);

  const fetchPodcasts = async (params: {
    action?: string;
    category?: string;
    artist?: string;
    playlist_id?: string;
    podcast_ids?: string | string[];
    limit?: number;
    offset?: number;
  } = {}): Promise<Podcast[]> => {
    try {
      const podcastIds = params.podcast_ids
        ? Array.isArray(params.podcast_ids)
          ? params.podcast_ids.join(",")
          : String(params.podcast_ids)
        : undefined;

      const data = await apiClient.get("podcasts.php", {
        action: "list",
        category: params.category,
        artist: params.artist,
        playlist_id: params.playlist_id,
        podcast_ids: podcastIds,
        limit: params.limit ?? 50,
        offset: params.offset ?? 0,
      });

      return (Array.isArray(data) ? data : []).map(mapPodcast);
    } catch (error) {
      // Re-throw so callers can tell "the request failed" from "there is
      // genuinely nothing here". Swallowing it as [] made one network blip
      // look like an empty list, which permanently latched
      // `hasMore = false` and truncated the page.
      console.error("Error fetching podcasts:", error);
      throw error;
    }
  };

  useEffect(() => {
    if (userLoading) return;

    let cancelled = false;

    const initData = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const [categoriesData, artistsData] = await Promise.all([
          apiClient.get("categories.php", { action: "list" }),
          apiClient.get("artists.php", { action: "list" }),
        ]);

        if (cancelled) return;

        setMetadata({
          artists: (artistsData || []).map((artist: any) => artist.name).filter(Boolean),
          categories: (categoriesData || []).map((category: any) => category.name).filter(Boolean),
        });

        // Fetch initial "Recently Added" list (first page) ordered by created_at DESC
        const initialPodcasts = await fetchPodcasts({ action: "list", limit: 50 });
        if (cancelled) return;
        setPodcasts(initialPodcasts);
      } catch (err) {
        console.error("Error initializing podcast data:", err);
        if (!cancelled) {
          setError("The catalogue could not be loaded.");
        }
      } finally {
        // A failed request must also leave the skeleton, or the page would
        // stay on loading forever.
        if (!cancelled) setIsLoading(false);
      }
    };

    initData();
    return () => {
      cancelled = true;
    };
  }, [userLoading, reloadToken]);

  const addPodcast = useCallback(
    (podcast: Omit<Podcast, "id">) => {
      void podcast;
      // Adding podcasts is an admin action through /api/admin/*. The public
      // context only refreshes its cached list.
      void fetchPodcasts({ action: "list", limit: 50 })
        .then(setPodcasts)
        .catch((error) => {
          console.error("Error refreshing podcasts:", error);
        });
    },
    [],
  );

  // Expose a stable reference. `fetchPodcasts` is re-created on every render,
  // and consumers list it in effect dependency arrays, so an unstable
  // identity re-ran those effects (and their queries) on every render.
  const fetchPodcastsRef = useRef(fetchPodcasts);
  fetchPodcastsRef.current = fetchPodcasts;
  const stableFetchPodcasts = useCallback(
    (params?: Parameters<typeof fetchPodcasts>[0]) => fetchPodcastsRef.current(params),
    [],
  );

  const value = {
    podcasts,
    metadata,
    isLoading,
    error,
    reload,
    addPodcast,
    fetchPodcasts: stableFetchPodcasts,
  };

  return (
    <PodcastContext.Provider value={value}>
      {children}
    </PodcastContext.Provider>
  );
};
