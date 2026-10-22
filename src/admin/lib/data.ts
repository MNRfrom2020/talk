import { supabase } from "@/lib/supabase";
import type { Artist, Category, Podcast, Playlist } from "./types";

export async function getPodcastCount(): Promise<number> {
  try {
    const { count, error } = await supabase
      .from("podcasts")
      .select("*", { count: "exact", head: true });
    if (error) throw error;
    return count ?? 0;
  } catch (error) {
    console.error("Error fetching podcast count:", error);
    return 0;
  }
}

export async function getArtistCount(): Promise<number> {
  try {
    const { count, error } = await supabase
      .from("artists")
      .select("*", { count: "exact", head: true });
    if (error) throw error;
    return count ?? 0;
  } catch (error) {
    console.error("Error fetching artist count:", error);
    return 0;
  }
}

export async function getCategoryCount(): Promise<number> {
  try {
    const { count, error } = await supabase
      .from("categories")
      .select("*", { count: "exact", head: true });
    if (error) throw error;
    return count ?? 0;
  } catch (error) {
    console.error("Error fetching category count:", error);
    return 0;
  }
}

export async function getPlaylistCount(): Promise<number> {
  try {
    const { count, error } = await supabase
      .from("playlists")
      .select("*", { count: "exact", head: true });
    if (error) throw error;
    return count ?? 0;
  } catch (error) {
    console.error("Error fetching playlist count:", error);
    return 0;
  }
}

/**
 * The alternate-mirror columns are text[] over PostgREST. Without this the
 * textarea stayed empty even though the database had rows saved: the admin
 * editor only ever sees what this mapper carries across.
 */
const asSourceList = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
    .filter((entry) => entry.length > 0);
};

const mapPodcast = (item: any): Podcast => ({
  id: String(item.id),
  title: item.title,
  artist: (item.podcast_artists ?? [])
    .map((pa: any) => pa.artists?.name)
    .filter(Boolean),
  artist_uuids: (item.podcast_artists ?? [])
    .map((pa: any) => pa.artists?.uuid)
    .filter(Boolean),
  categories: (item.podcast_categories ?? [])
    .map((pc: any) => pc.categories?.name)
    .filter(Boolean),
  category_uuids: (item.podcast_categories ?? [])
    .map((pc: any) => pc.categories?.uuid)
    .filter(Boolean),
  coverArt: item.cover_art,
  coverArtHint: item.cover_art_hint,
  audioUrl: item.audio_url,
  duration: typeof item.duration === "number" ? item.duration : null,
  audioSources: asSourceList(item.audio_sources),
  coverArtSources: asSourceList(item.cover_art_sources),
  created_at: item.created_at,
});

const mapPlaylist = (item: any): Playlist => {
  const podcastIds = (item.admin_playlist_items ?? [])
    .sort((a: any, b: any) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
    .map((pi: any) => String(pi.podcast_id));

  return {
    id: String(item.id),
    name: item.name,
    description: item.description ?? "",
    podcast_ids: podcastIds,
    created_at: item.created_at,
    coverArt: item.cover_art ?? null,
  };
};

export async function getPodcasts(): Promise<Podcast[]> {
  try {
    const { data, error } = await supabase
      .from("podcasts")
      .select(
        `
        id, title, cover_art, cover_art_hint, audio_url, duration,
        audio_sources, cover_art_sources, created_at,
        podcast_artists(artists(uuid, name)),
        podcast_categories(categories(uuid, name))
      `
      )
      .order("created_at", { ascending: false })
      .limit(1000);
    if (error) throw error;
    return (data || []).map(mapPodcast);
  } catch (error) {
    console.error("Error fetching podcasts:", error);
    return [];
  }
}

export async function getPlaylists(): Promise<Playlist[]> {
  try {
    const { data, error } = await supabase
      .from("playlists")
      .select(
        `
        id, name, description, cover_art, created_at,
        admin_playlist_items(podcast_id, sort_order)
      `
      )
      .order("created_at", { ascending: false })
      .limit(1000);
    if (error) throw error;
    return (data || []).map(mapPlaylist);
  } catch (error) {
    console.error("Error fetching playlists:", error);
    return [];
  }
}

export async function getArtists(): Promise<Artist[]> {
  try {
    const { data, error } = await supabase
      .from("artists")
      .select(
        `
        uuid, name, description, image_url, created_at,
        podcast_artists(podcast_id)
      `
      )
      .order("created_at", { ascending: false })
      .limit(1000);
    if (error) throw error;
    return (data || []).map((row: any) => ({
      uuid: row.uuid,
      name: row.name,
      description: row.description ?? "",
      image_url: row.image_url ?? null,
      created_at: row.created_at,
      podcast_count: row.podcast_artists?.length ?? 0,
    }));
  } catch (error) {
    console.error("Error fetching artists:", error);
    return [];
  }
}

export async function getCategories(): Promise<Category[]> {
  try {
    const { data, error } = await supabase
      .from("categories")
      .select(
        `
        uuid, name, description, image_url, created_at,
        podcast_categories(podcast_id)
      `
      )
      .order("created_at", { ascending: false })
      .limit(1000);
    if (error) throw error;
    return (data || []).map((row: any) => ({
      uuid: row.uuid,
      name: row.name,
      description: row.description ?? "",
      image_url: row.image_url ?? null,
      created_at: row.created_at,
      podcast_count: row.podcast_categories?.length ?? 0,
    }));
  } catch (error) {
    console.error("Error fetching categories:", error);
    return [];
  }
}

export async function getPaginatedPodcasts(page: number, limit: number) {
  try {
    const offset = (page - 1) * limit;
    const { data, count, error } = await supabase
      .from("podcasts")
      .select(
        `
        id, title, cover_art, cover_art_hint, audio_url, duration,
        audio_sources, cover_art_sources, created_at,
        podcast_artists(artists(uuid, name)),
        podcast_categories(categories(uuid, name))
      `,
        { count: "exact" }
      )
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);
    if (error) throw error;
    const typedData = (data || []).map(mapPodcast);
    return { podcasts: typedData, count: count ?? 0 };
  } catch (error) {
    console.error("Error fetching paginated podcasts:", error);
    return { podcasts: [], count: 0 };
  }
}

export async function getPaginatedArtists(page: number, limit: number) {
  try {
    const offset = (page - 1) * limit;
    const { data, count, error } = await supabase
      .from("artists")
      .select(
        `
        uuid, name, description, image_url, created_at,
        podcast_artists(podcast_id)
      `,
        { count: "exact" }
      )
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);
    if (error) throw error;
    const typedData: Artist[] = (data || []).map((row: any) => ({
      uuid: row.uuid,
      name: row.name,
      description: row.description ?? "",
      image_url: row.image_url ?? null,
      created_at: row.created_at,
      podcast_count: row.podcast_artists?.length ?? 0,
    }));
    return { artists: typedData, count: count ?? 0 };
  } catch (error) {
    console.error("Error fetching paginated artists:", error);
    return { artists: [], count: 0 };
  }
}

export async function getPaginatedCategories(page: number, limit: number) {
  try {
    const offset = (page - 1) * limit;
    const { data, count, error } = await supabase
      .from("categories")
      .select(
        `
        uuid, name, description, image_url, created_at,
        podcast_categories(podcast_id)
      `,
        { count: "exact" }
      )
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);
    if (error) throw error;
    const typedData: Category[] = (data || []).map((row: any) => ({
      uuid: row.uuid,
      name: row.name,
      description: row.description ?? "",
      image_url: row.image_url ?? null,
      created_at: row.created_at,
      podcast_count: row.podcast_categories?.length ?? 0,
    }));
    return { categories: typedData, count: count ?? 0 };
  } catch (error) {
    console.error("Error fetching paginated categories:", error);
    return { categories: [], count: 0 };
  }
}

export async function getPaginatedPlaylists(page: number, limit: number) {
  try {
    const offset = (page - 1) * limit;
    const { data, count, error } = await supabase
      .from("playlists")
      .select(
        `
        id, name, description, cover_art, created_at,
        admin_playlist_items(podcast_id, sort_order)
      `,
        { count: "exact" }
      )
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);
    if (error) throw error;
    const typedData = (data || []).map(mapPlaylist);
    return { playlists: typedData, count: count ?? 0 };
  } catch (error) {
    console.error("Error fetching paginated playlists:", error);
    return { playlists: [], count: 0 };
  }
}

/**
 * Episode durations, without listening to anything.
 *
 * The length of an audio file lives in its own metadata, and a browser reads
 * that from just the first few kilobytes — no audio is played. Loading 168
 * episodes for real would be gigabytes and hours; asking for metadata is a few
 * kilobytes each and finishes in seconds.
 *
 * Rows are written one at a time as each is resolved, so a long scan is not
 * lost if the tab is closed part way through: whatever was written stays.
 */
export async function getPodcastsMissingDuration(limit = 500): Promise<
  { id: string; title: string; audioUrl: string }[]
> {
  const { data, error } = await supabase
    .from("podcasts")
    .select("id, title, audio_url")
    .is("duration", null)
    .limit(limit);
  if (error) throw error;
  return (data || []).map((row: any) => ({
    id: String(row.id),
    title: row.title,
    audioUrl: row.audio_url,
  }));
}

/**
 * Reads the length of one episode without playing it. Resolves to seconds, or
 * null when the file cannot be reached or reports no length.
 */
export function readAudioDuration(url: string, timeoutMs = 45_000): Promise<number | null> {
  return new Promise((resolve) => {
    const audio = new Audio();
    let settled = false;

    const finish = (value: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      // Release the connection: without this the browser keeps the partial
      // response around and a long scan piles up stalled requests.
      audio.removeAttribute("src");
      audio.load();
      resolve(value);
    };

    const timer = setTimeout(() => finish(null), timeoutMs);

    audio.preload = "metadata";
    audio.addEventListener("loadedmetadata", () => {
      // Some archives report Infinity until the file is seekable; treat that
      // as unknown rather than writing a nonsense duration.
      const value = audio.duration;
      finish(Number.isFinite(value) && value > 0 ? Math.round(value) : null);
    });
    // An empty src resolves the event, which must not be read as length zero.
    audio.addEventListener("error", () => finish(null));
    audio.src = url;
  });
}

/**
 * Scans episodes and stores each duration as it is discovered. `onProgress` is
 * called after every episode so the caller can show movement.
 */
export async function backfillDurations(
  episodes: { id: string; title: string; audioUrl: string }[],
  onProgress?: (done: number, total: number, episode: { id: string; title: string }, seconds: number | null) => void,
): Promise<{ saved: number; failed: number }> {
  let saved = 0;
  let failed = 0;

  for (let index = 0; index < episodes.length; index++) {
    const episode = episodes[index];
    // Sequential on purpose: firing 168 requests at once would look like an
    // attack and most of them would fail.
    const seconds = await readAudioDuration(episode.audioUrl);

    if (seconds === null) {
      failed++;
    } else {
      // goTrue-free write: RLS already allows the admin session to update.
      const { error } = await supabase
        .from("podcasts")
        .update({ duration: seconds })
        .eq("id", episode.id);
      if (error) {
        failed++;
        console.error(`Could not save duration for ${episode.title}:`, error.message);
      } else {
        saved++;
      }
    }

    onProgress?.(index + 1, episodes.length, episode, seconds);
  }

  return { saved, failed };
}
