import { adminApiFetch } from "./api";
import type { Artist, AuditLog, Category, Platform, Podcast, Playlist } from "./types";

interface AdminListResult<T> {
  items: T[];
  count: number;
}

async function listAdmin<T>(
  resource: "podcasts" | "playlists" | "artists" | "categories" | "platforms",
  params: URLSearchParams,
): Promise<AdminListResult<T>> {
  const data = await adminApiFetch<any>(
    `/api/admin/${resource}?${params.toString()}`,
  );
  const items = Array.isArray(data)
    ? (data as T[])
    : Array.isArray(data?.[resource])
      ? (data[resource] as T[])
      : [];
  const count =
    data && typeof data.count === "number" ? data.count : items.length;
  return { items, count };
}

function asSourceList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
    .filter((entry) => entry.length > 0);
}

const mapPodcast = (item: any): Podcast => ({
  id: String(item.id ?? ""),
  title: item.title ?? "",
  artist: Array.isArray(item.artist) ? item.artist : [],
  artist_uuids: Array.isArray(item.artist_uuids) ? item.artist_uuids : [],
  categories: Array.isArray(item.categories) ? item.categories : [],
  category_uuids: Array.isArray(item.category_uuids) ? item.category_uuids : [],
  platforms: Array.isArray(item.platforms) ? item.platforms : [],
  platform_ids: Array.isArray(item.platform_ids) ? item.platform_ids : [],
  coverArt: item.coverArt ?? item.cover_art ?? "",
  audioUrl: item.audioUrl ?? item.audio_url ?? "",
  duration: typeof item.duration === "number" ? item.duration : null,
  audioSources: asSourceList(item.audioSources ?? item.audio_sources),
  coverArtSources: asSourceList(item.coverArtSources ?? item.cover_art_sources),
  created_at: item.created_at ?? "",
});

const mapPlaylist = (item: any): Playlist => ({
  id: String(item.id ?? ""),
  name: item.name ?? "",
  description: item.description ?? "",
  podcast_ids: Array.isArray(item.podcast_ids)
    ? item.podcast_ids.map(String)
    : [],
  created_at: item.created_at ?? "",
  coverArt: item.coverArt ?? item.cover_art ?? null,
});

const mapTaxonomy = <T extends Artist | Category>(item: any): T =>
  ({
    uuid: String(item.uuid ?? ""),
    name: item.name ?? "",
    description: item.description ?? "",
    image_url: item.image_url ?? null,
    created_at: item.created_at ?? "",
    podcast_count:
      typeof item.podcast_count === "number" ? item.podcast_count : 0,
  }) as T;

const mapPlatform = (item: any): Platform => ({
  uuid: String(item.uuid ?? ""),
  name: item.name ?? "",
  description: item.description ?? "",
  image_url: item.image_url ?? null,
  created_at: item.created_at ?? "",
});

export async function getPodcastCount(): Promise<number> {
  try {
    const { count } = await listAdmin("podcasts", new URLSearchParams({ limit: "1" }));
    return count;
  } catch (error) {
    console.error("Error fetching podcast count:", error);
    return 0;
  }
}

export async function getArtistCount(): Promise<number> {
  try {
    const { count } = await listAdmin("artists", new URLSearchParams({ limit: "1" }));
    return count;
  } catch (error) {
    console.error("Error fetching artist count:", error);
    return 0;
  }
}

export async function getCategoryCount(): Promise<number> {
  try {
    const { count } = await listAdmin("categories", new URLSearchParams({ limit: "1" }));
    return count;
  } catch (error) {
    console.error("Error fetching category count:", error);
    return 0;
  }
}

export async function getPlaylistCount(): Promise<number> {
  try {
    const { count } = await listAdmin("playlists", new URLSearchParams({ limit: "1" }));
    return count;
  } catch (error) {
    console.error("Error fetching playlist count:", error);
    return 0;
  }
}

export async function getPlatformCount(): Promise<number> {
  try {
    const { count } = await listAdmin("platforms", new URLSearchParams({ limit: "1" }));
    return count;
  } catch (error) {
    console.error("Error fetching platform count:", error);
    return 0;
  }
}

export async function getPodcasts(): Promise<Podcast[]> {
  try {
    const { items } = await listAdmin<any>(
      "podcasts",
      new URLSearchParams({ limit: "1000" }),
    );
    return items.map(mapPodcast);
  } catch (error) {
    console.error("Error fetching podcasts:", error);
    return [];
  }
}

export async function getPlaylists(): Promise<Playlist[]> {
  try {
    const { items } = await listAdmin<any>(
      "playlists",
      new URLSearchParams({ limit: "1000" }),
    );
    return items.map(mapPlaylist);
  } catch (error) {
    console.error("Error fetching playlists:", error);
    return [];
  }
}

export async function getArtists(): Promise<Artist[]> {
  try {
    const { items } = await listAdmin<any>(
      "artists",
      new URLSearchParams({ limit: "1000" }),
    );
    return items.map((item) => mapTaxonomy<Artist>(item));
  } catch (error) {
    console.error("Error fetching artists:", error);
    return [];
  }
}

export async function getCategories(): Promise<Category[]> {
  try {
    const { items } = await listAdmin<any>(
      "categories",
      new URLSearchParams({ limit: "1000" }),
    );
    return items.map((item) => mapTaxonomy<Category>(item));
  } catch (error) {
    console.error("Error fetching categories:", error);
    return [];
  }
}

export async function getPlatforms(): Promise<Platform[]> {
  try {
    const { items } = await listAdmin<any>(
      "platforms",
      new URLSearchParams({ limit: "1000" }),
    );
    return items.map(mapPlatform);
  } catch (error) {
    console.error("Error fetching platforms:", error);
    return [];
  }
}

export async function getPaginatedPodcasts(page: number, limit: number) {
  try {
    const offset = (page - 1) * limit;
    const { items, count } = await listAdmin<any>(
      "podcasts",
      new URLSearchParams({ limit: String(limit), offset: String(offset) }),
    );
    return { podcasts: items.map(mapPodcast), count };
  } catch (error) {
    console.error("Error fetching paginated podcasts:", error);
    return { podcasts: [], count: 0 };
  }
}

export async function getPaginatedArtists(page: number, limit: number) {
  try {
    const offset = (page - 1) * limit;
    const { items, count } = await listAdmin<any>(
      "artists",
      new URLSearchParams({ limit: String(limit), offset: String(offset) }),
    );
    return {
      artists: items.map((item) => mapTaxonomy<Artist>(item)),
      count,
    };
  } catch (error) {
    console.error("Error fetching paginated artists:", error);
    return { artists: [], count: 0 };
  }
}

export async function getPaginatedCategories(page: number, limit: number) {
  try {
    const offset = (page - 1) * limit;
    const { items, count } = await listAdmin<any>(
      "categories",
      new URLSearchParams({ limit: String(limit), offset: String(offset) }),
    );
    return {
      categories: items.map((item) => mapTaxonomy<Category>(item)),
      count,
    };
  } catch (error) {
    console.error("Error fetching paginated categories:", error);
    return { categories: [], count: 0 };
  }
}

export async function getPaginatedPlatforms(page: number, limit: number) {
  try {
    const offset = (page - 1) * limit;
    const { items, count } = await listAdmin<any>(
      "platforms",
      new URLSearchParams({ limit: String(limit), offset: String(offset) }),
    );
    return { platforms: items.map(mapPlatform), count };
  } catch (error) {
    console.error("Error fetching paginated platforms:", error);
    return { platforms: [], count: 0 };
  }
}

export async function getPaginatedPlaylists(page: number, limit: number) {
  try {
    const offset = (page - 1) * limit;
    const { items, count } = await listAdmin<any>(
      "playlists",
      new URLSearchParams({ limit: String(limit), offset: String(offset) }),
    );
    return { playlists: items.map(mapPlaylist), count };
  } catch (error) {
    console.error("Error fetching paginated playlists:", error);
    return { playlists: [], count: 0 };
  }
}

export interface AuditLogQuery {
  page: number;
  limit: number;
  targetTable?: string;
  action?: string;
  search?: string;
}

export interface AuditLogPage {
  items: AuditLog[];
  total: number;
  page: number;
  limit: number;
}

function mapAuditLog(item: any): AuditLog {
  return {
    id: String(item.id ?? ""),
    actor_user_id: item.actor_user_id ?? null,
    actor_name: item.actor_name ?? null,
    actor_email: item.actor_email ?? null,
    action: item.action ?? "",
    target_table: item.target_table ?? "",
    target_id: item.target_id ?? "",
    before_summary: item.before_summary ?? null,
    after_summary: item.after_summary ?? null,
    request_id: item.request_id ?? null,
    created_at: item.created_at ?? "",
  };
}

export async function getAuditLogs(query: AuditLogQuery): Promise<AuditLogPage> {
  const params = new URLSearchParams({
    page: String(query.page),
    limit: String(query.limit),
  });
  if (query.targetTable) params.set("target_table", query.targetTable);
  if (query.action) params.set("action", query.action);
  if (query.search) params.set("search", query.search);

  const data = await adminApiFetch<any>(
    `/api/admin/audit-logs?${params.toString()}`,
  );
  const items = Array.isArray(data?.items) ? data.items.map(mapAuditLog) : [];
  return {
    items,
    total: typeof data?.total === "number" ? data.total : items.length,
    page: typeof data?.page === "number" ? data.page : query.page,
    limit: typeof data?.limit === "number" ? data.limit : query.limit,
  };
}

export async function deleteAuditLog(id: string): Promise<number> {
  const data = await adminApiFetch<any>(
    `/api/admin/audit-logs/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
  return typeof data?.deletedCount === "number" ? data.deletedCount : 0;
}

export async function deleteAuditLogs(ids: string[]): Promise<number> {
  const data = await adminApiFetch<any>("/api/admin/audit-logs/bulk-delete", {
    method: "POST",
    body: JSON.stringify({ ids }),
  });
  return typeof data?.deletedCount === "number" ? data.deletedCount : 0;
}

export async function deleteAllAuditLogs(): Promise<number> {
  const data = await adminApiFetch<any>("/api/admin/audit-logs", {
    method: "DELETE",
    body: JSON.stringify({ confirm: true }),
  });
  return typeof data?.deletedCount === "number" ? data.deletedCount : 0;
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
  const { items } = await listAdmin<any>(
    "podcasts",
    new URLSearchParams({ limit: "2000" }),
  );
  return items
    .filter((row) => row.duration === null || row.duration === undefined)
    .slice(0, limit)
    .map((row) => ({
      id: String(row.id),
      title: row.title ?? "",
      audioUrl: row.audioUrl ?? row.audio_url ?? "",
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
      try {
        await adminApiFetch(
          `/api/admin/podcasts/${encodeURIComponent(episode.id)}`,
          {
            method: "PATCH",
            body: JSON.stringify({ duration: seconds }),
          },
        );
        saved++;
      } catch (error) {
        failed++;
        console.error(
          `Could not save duration for ${episode.title}:`,
          error instanceof Error ? error.message : error,
        );
      }
    }

    onProgress?.(index + 1, episodes.length, episode, seconds);
  }

  return { saved, failed };
}
