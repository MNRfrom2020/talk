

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
import { supabase } from "@/lib/supabase";
import { useUser } from "./UserContext";

interface PodcastMetadata {
  categories: string[];
  artists: string[];
}

interface PodcastContextType {
  podcasts: Podcast[]; // Serves as cache or "Recently Added" list
  metadata: PodcastMetadata | null;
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

// Escape LIKE wildcards so category/artist names match literally in ilike().
const escapeLikePattern = (value: string) =>
  value.replace(/[\\%_]/g, (char) => `\\${char}`);

// Map Supabase response to Frontend Podcast type
const mapPodcast = (item: any): Podcast => {
  const artists = (item.podcast_artists ?? [])
    .map((pa: any) => pa.artists?.name)
    .filter(Boolean);

  const categories = (item.podcast_categories ?? [])
    .map((pc: any) => pc.categories?.name)
    .filter(Boolean);

/** Alternate-source arrays arrive as text[] over PostgREST; tolerate anything. */
const toSourceList = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
    .filter((entry) => entry.length > 0);
};

  return {
    id: String(item.id),
    title: item.title,
    coverArt: item.cover_art ?? item.coverArt ?? "",
    coverArtHint: item.cover_art_hint ?? item.coverArtHint ?? "",
    audioUrl: item.audio_url ?? item.audioUrl ?? "",
    audioSources: toSourceList(item.audio_sources ?? item.audioSources),
    coverArtSources: toSourceList(item.cover_art_sources ?? item.coverArtSources),
    duration: typeof item.duration === "number" ? item.duration : null,
    created_at: item.created_at,
    artist: artists.length > 0 ? artists : (Array.isArray(item.artist) ? item.artist : item.artist ? [item.artist] : []),
    categories: categories.length > 0 ? categories : (Array.isArray(item.categories) ? item.categories : item.categories ? [item.categories] : []),
  };
};

export const PodcastProvider = ({ children }: { children: ReactNode }) => {
  const { loading: userLoading } = useUser();
  const [podcasts, setPodcasts] = useState<Podcast[]>([]);
  const [metadata, setMetadata] = useState<PodcastMetadata | null>(null);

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
      const byCategory = Boolean(params.category);
      const byArtist = Boolean(params.artist);

      // Category/artist filtering has to happen in SQL, *before* limit/offset.
      // Filtering after .range() made every section fetch the newest podcasts
      // of any category and then discard the non-matching ones, so most
      // category rows rendered empty and never filled up.
      //
      // The `matched_*` embeds are the INNER JOINs that drive the filter. They
      // are aliased so the plain `podcast_categories`/`podcast_artists` embeds
      // still hydrate with the podcast's *complete* lists for the UI.
      let query = supabase
        .from("podcasts")
        .select(
          `
          id, title, cover_art, cover_art_hint, audio_url, duration,
          audio_sources, cover_art_sources, created_at,
          podcast_artists(artists(uuid, name)),
          podcast_categories(categories(uuid, name))${
            byCategory
              ? `,
          matched_categories:podcast_categories!inner(categories!inner(uuid, name))`
              : ""
          }${
            byArtist
              ? `,
          matched_artists:podcast_artists!inner(artists!inner(uuid, name))`
              : ""
          }
        `
        )
        .order("created_at", { ascending: false });

      // Hide future (scheduled/unpublished) podcasts for everyone
      query = query.lte("created_at", new Date().toISOString());

      if (byCategory) {
        query = query.ilike(
          "matched_categories.categories.name",
          escapeLikePattern(params.category as string),
        );
      }

      if (byArtist) {
        query = query.ilike(
          "matched_artists.artists.name",
          escapeLikePattern(params.artist as string),
        );
      }

      // Filter by podcast IDs if specified
      if (params.podcast_ids) {
        const ids = Array.isArray(params.podcast_ids)
          ? params.podcast_ids
          : String(params.podcast_ids).split(",").map((s) => s.trim()).filter(Boolean);
        if (ids.length > 0) {
          query = query.in("id", ids);
        }
      }

      // Filter by playlist ID if specified
      if (params.playlist_id) {
        const { data: items } = await supabase
          .from("admin_playlist_items")
          .select("podcast_id, sort_order")
          .eq("playlist_id", params.playlist_id)
          .order("sort_order", { ascending: true });

        if (items && items.length > 0) {
          const pIds = items.map((i) => String(i.podcast_id));
          query = query.in("id", pIds);
        } else {
          return [];
        }
      }

      // Pagination
      const limit = params.limit ?? 50;
      const offset = params.offset ?? 0;
      query = query.range(offset, offset + limit - 1);

      const { data, error } = await query;
      if (error) throw error;

      return (data || []).map(mapPodcast);
    } catch (error) {
      // Re-throw so callers can tell "the request failed" from "there is
      // genuinely nothing here". Swallowing it as [] made one network blip
      // look like an empty list, which permanently latched
      // `hasMore = false` and truncated the page.
      console.error("Error fetching podcasts from Supabase:", error);
      throw error;
    }
  };

  useEffect(() => {
    if (userLoading) return;

    const initData = async () => {
      try {
        // Fetch metadata (all artists & categories) directly from Supabase
        const [{ data: artistsData }, { data: categoriesData }] = await Promise.all([
          supabase.from("artists").select("name").order("name"),
          supabase.from("categories").select("name").order("name"),
        ]);

        setMetadata({
          artists: (artistsData || []).map((a) => a.name).filter(Boolean),
          categories: (categoriesData || []).map((c) => c.name).filter(Boolean),
        });

        // Fetch initial "Recently Added" list (first page) ordered by created_at DESC
        const initialPodcasts = await fetchPodcasts({ action: "list", limit: 50 });
        setPodcasts(initialPodcasts);
      } catch (error) {
        console.error("Error initializing podcast data:", error);
      }
    };

    initData();
  }, [userLoading]);

  const addPodcast = async (
    podcast: Omit<Podcast, "id" | "created_at">,
  ) => {
    try {
      const { data, error } = await supabase
        .from("podcasts")
        .insert({
          title: podcast.title,
          cover_art: podcast.coverArt,
          cover_art_hint: podcast.coverArtHint || null,
          audio_url: podcast.audioUrl,
        })
        .select("id")
        .single();
      
      if (error) throw error;
      
      if (data) {
        // Re-fetch "Recently Added" list from Supabase
        const updated = await fetchPodcasts({ action: "list", limit: 50 });
        setPodcasts(updated);
      }
    } catch (error) {
      console.error("Error adding podcast:", error);
    }
  };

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
    addPodcast,
    fetchPodcasts: stableFetchPodcasts,
  };

  return (
    <PodcastContext.Provider value={value}>
      {children}
    </PodcastContext.Provider>
  );
};
