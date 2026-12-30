/**
 * src/lib/api-client.ts
 *
 * Public catalogue API client. Reads come from /api/public/* on the app
 * server; user data lives locally (IndexedDB) plus the Google Drive backup.
 */

import type {
  ArtistPlatform,
  Platform,
  PlatformArtist,
  PlatformCategory,
  PlatformPlaylist,
} from "./types";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ─── Helpers ───
function normaliseSourceList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
    .filter((entry) => entry.length > 0);
}

export type ApiQueryParams = Record<string, string | number | undefined | null>;

// Neon PostgreSQL scales to zero after a quiet period, so the first request
// after a break can be slow or fail while the database wakes up. Each attempt
// gets a generous timeout; transient failures are retried with backoff.
const PUBLIC_FETCH_TIMEOUT_MS = 13_000;
const PUBLIC_FETCH_MAX_ATTEMPTS = 3;
const PUBLIC_FETCH_BACKOFF_MS = [1500, 3000];
const RETRYABLE_STATUSES = new Set([502, 503, 504]);

export class PublicApiError extends Error {
  readonly status: number | null;
  readonly code: string;
  readonly retryable: boolean;

  constructor(
    message: string,
    options: { status?: number | null; code?: string; retryable?: boolean } = {},
  ) {
    super(message);
    this.name = "PublicApiError";
    this.status = options.status ?? null;
    this.code = options.code ?? "request_failed";
    this.retryable = options.retryable ?? false;
  }
}

const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

async function fetchPublicOnce<T>(path: string, query: string): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    PUBLIC_FETCH_TIMEOUT_MS,
  );
  try {
    const response = await fetch(query ? `${path}?${query}` : path, {
      credentials: "same-origin",
      signal: controller.signal,
    });

    if (!response.ok) {
      let code = `http_${response.status}`;
      try {
        const body = await response.json();
        if (body && typeof body.error === "string") code = body.error;
      } catch {
        // Keep the status-based code.
      }
      throw new PublicApiError(`Public API request failed: ${code}`, {
        status: response.status,
        code,
        retryable: RETRYABLE_STATUSES.has(response.status),
      });
    }

    return (await response.json()) as T;
  } finally {
    clearTimeout(timeout);
  }
}

export async function publicApiGet<T = any>(
  path: string,
  params: ApiQueryParams = {},
): Promise<T> {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const query = search.toString();

  for (let attempt = 0; attempt < PUBLIC_FETCH_MAX_ATTEMPTS; attempt += 1) {
    try {
      return await fetchPublicOnce<T>(path, query);
    } catch (error) {
      const isTimeout =
        error instanceof Error &&
        (error.name === "AbortError" || error.name === "TimeoutError");
      const isNetworkError = error instanceof TypeError;
      const retryable =
        error instanceof PublicApiError
          ? error.retryable
          : isTimeout || isNetworkError;
      const isLastAttempt = attempt >= PUBLIC_FETCH_MAX_ATTEMPTS - 1;

      if (!retryable || isLastAttempt) {
        if (isTimeout) {
          throw new PublicApiError("Public API request timed out", {
            code: "timeout",
            retryable: true,
          });
        }
        throw error;
      }

      await wait(PUBLIC_FETCH_BACKOFF_MS[attempt] ?? 3000);
    }
  }

  throw new PublicApiError("Public API request failed", { code: "failed" });
}

function listItems<T = any>(data: any, key: string): T[] {
  if (Array.isArray(data)) return data as T[];
  if (data && Array.isArray(data[key])) return data[key] as T[];
  return [];
}

function listCount(data: any, fallback: number): number {
  if (data && typeof data.count === "number" && Number.isFinite(data.count)) {
    return data.count;
  }
  return fallback;
}

function mapPodcastRow(row: any) {
  const artist = Array.isArray(row.artist)
    ? row.artist.filter((entry: unknown) => typeof entry === "string")
    : [];
  const platforms = Array.isArray(row.platforms)
    ? row.platforms.filter((entry: unknown) => typeof entry === "string")
    : [];
  const categories = Array.isArray(row.categories)
    ? row.categories.filter((entry: unknown) => typeof entry === "string")
    : [];
  const coverArt = row.coverArt ?? row.cover_art ?? "";
  const audioUrl = row.audioUrl ?? row.audio_url ?? "";
  const audioSources = normaliseSourceList(row.audioSources ?? row.audio_sources);
  const coverArtSources = normaliseSourceList(
    row.coverArtSources ?? row.cover_art_sources,
  );

  return {
    id: String(row.id ?? ""),
    title: row.title ?? "",
    cover_art: coverArt,
    audio_url: audioUrl,
    audio_sources: audioSources,
    cover_art_sources: coverArtSources,
    duration: typeof row.duration === "number" ? row.duration : null,
    language: row.language ?? null,
    created_at: row.created_at ?? "",
    artist,
    platforms,
    categories,
    // Camel-case aliases used by the UI.
    coverArt,
    audioUrl,
    audioSources,
    coverArtSources,
  };
}

function mapPlaylistRow(row: any, isPredefined = true) {
  const podcastIds = Array.isArray(row.podcast_ids)
    ? row.podcast_ids.map(String)
    : Array.isArray(row.podcastIds)
      ? row.podcastIds.map(String)
      : [];
  const coverArt = row.coverArt ?? row.cover_art ?? null;
  const createdAt = row.createdAt ?? row.created_at ?? "";
  const podcasts = Array.isArray(row.podcasts)
    ? row.podcasts.map(mapPodcastRow)
    : [];
  // Prefer the count the API computed; fall back to the embedded rows.
  const audioCount =
    typeof row.audioCount === "number" && Number.isFinite(row.audioCount)
      ? row.audioCount
      : typeof row.audio_count === "number" && Number.isFinite(row.audio_count)
        ? row.audio_count
        : podcastIds.length;

  return {
    id: String(row.id ?? ""),
    name: row.name ?? "",
    description: row.description ?? null,
    cover_art: coverArt,
    coverArt,
    cover: coverArt,
    created_at: createdAt,
    createdAt,
    podcast_ids: podcastIds,
    podcastIds,
    is_predefined: isPredefined,
    isPredefined,
    audioCount,
    podcasts,
  };
}

function mapTaxonomyRow(row: any) {
  return {
    uuid: String(row.uuid ?? ""),
    name: row.name ?? "",
    description: row.description ?? "",
    image_url: row.image_url ?? null,
  };
}

/**
 * Taxonomy sub-resources embed a `podcast_count` scoped to that taxonomy, so
 * the rows keep it. General catalogue lists drop it (their mapper predates
 * it). Platforms and artists also carry a `playlist_count`, and detail rows
 * embed their `podcasts`.
 */
function mapTaxonomyWithCount(row: any) {
  const playlistCount =
    typeof row?.playlist_count === "number" &&
    Number.isFinite(row.playlist_count)
      ? row.playlist_count
      : undefined;
  const podcasts = Array.isArray(row?.podcasts)
    ? row.podcasts.map(mapPodcastRow)
    : undefined;
  return {
    ...mapTaxonomyRow(row),
    podcast_count:
      typeof row?.podcast_count === "number" && Number.isFinite(row.podcast_count)
        ? row.podcast_count
        : 0,
    ...(playlistCount !== undefined ? { playlist_count: playlistCount } : {}),
    ...(podcasts ? { podcasts } : {}),
  };
}

function mapPlatformRow(row: any): Platform {
  const podcasts = Array.isArray(row?.podcasts)
    ? row.podcasts.map(mapPodcastRow)
    : [];
  const podcastCount =
    typeof row?.podcast_count === "number"
      ? row.podcast_count
      : podcasts.length;
  const playlistCount =
    typeof row?.playlist_count === "number" &&
    Number.isFinite(row.playlist_count)
      ? row.playlist_count
      : null;

  return {
    uuid: String(row?.uuid ?? ""),
    name: row?.name ?? "",
    description: row?.description ?? "",
    image_url: row?.image_url ?? null,
    podcast_count: podcastCount,
    playlist_count: playlistCount,
    podcasts,
  };
}

// ─── Main API Client ───
export const apiClient = {
  // ═══════════════════════════════════════════════════════
  // GET handler — routes endpoint+params to /api/public/*
  // ═══════════════════════════════════════════════════════
  async get(endpoint: string, params: Record<string, any> = {}): Promise<any> {
    const action = params.action ?? "list";

    // ── podcasts.php ──
    if (endpoint === "podcasts.php") {
      if (action === "meta") return this._podcastsMeta(params);
      if (action === "get") return this._podcastsGet(params);
      return this._podcastsList(params);
    }

    // ── categories.php ──
    if (endpoint === "categories.php") {
      if (action === "get") return this._categoriesGet(params);
      if (action === "podcasts") return this._categoriesPodcasts(params);
      return this._categoriesList();
    }

    // ── artists.php ──
    if (endpoint === "artists.php") {
      if (action === "get") return this._artistsGet(params);
      if (action === "podcasts") return this._artistsPodcasts(params);
      return this._artistsList();
    }

    // ── platforms.php ──
    if (endpoint === "platforms.php") {
      if (action === "get") return this._platformsGet(params);
      if (action === "podcasts") return this._platformsPodcasts(params);
      return this._platformsList();
    }

    // ── playlists.php ──
    if (endpoint === "playlists.php") {
      if (action === "get") return this._playlistsGet(params);
      if (action === "podcasts") return this._playlistsPodcasts(params);
      return this._playlistsList(params);
    }

    // ── listening_history.php ──
    if (endpoint === "listening_history.php") {
      if (action === "last_played") return this._historyLastPlayed(params);
      return this._historyList(params);
    }

    // ── stats.php ──
    if (endpoint === "stats.php") {
      if (action === "listening_activity") return this._statsListeningActivity(params);
      if (action === "listening_stats") return this._statsListeningStats(params);
      return this._statsCounts();
    }

    // ── actions.php (GET actions) ──
    if (endpoint === "actions.php") {
      if (action === "get_user_favorites") return this._getFavorites(params);
      return {};
    }

    // ── user_auth.php ──
    if (endpoint === "user_auth.php") {
      return null;
    }

    console.warn(`Unhandled GET endpoint: ${endpoint}`, params);
    return {};
  },

  // ═══════════════════════════════════════════════════════
  // Private: Podcasts
  // ═══════════════════════════════════════════════════════
  async _podcastsList(params: Record<string, any>) {
    const limit = Math.min(Math.max(Number(params.limit) || 2000, 1), 2000);
    const offset = Math.max(Number(params.offset) || 0, 0);
    const requestedIds: string[] | null = params.podcast_ids
      ? String(params.podcast_ids)
          .split(",")
          .map((entry) => entry.trim())
          .filter(Boolean)
      : null;

    const rawPlaylistId = params.playlist_id
      ? String(params.playlist_id).trim()
      : "";

    if (rawPlaylistId && UUID_PATTERN.test(rawPlaylistId)) {
      const playlist = await publicApiGet<any>(
        `/api/public/playlists/${encodeURIComponent(rawPlaylistId)}`,
      );
      let podcasts: any[] = Array.isArray(playlist?.podcasts)
        ? playlist.podcasts
        : [];
      if (params.category) {
        podcasts = podcasts.filter(
          (item) =>
            Array.isArray(item.categories) &&
            item.categories.includes(params.category),
        );
      }
      if (params.artist) {
        podcasts = podcasts.filter(
          (item) =>
            Array.isArray(item.artist) && item.artist.includes(params.artist),
        );
      }
      if (requestedIds && requestedIds.length > 0) {
        const allowed = new Set(requestedIds);
        podcasts = podcasts.filter((item) => allowed.has(String(item.id)));
      }
      return podcasts.slice(offset, offset + limit).map(mapPodcastRow);
    }

    // Non-UUID playlist_id is a comma-separated list of podcast IDs.
    const ids =
      requestedIds && requestedIds.length > 0
        ? requestedIds
        : rawPlaylistId
          ? rawPlaylistId.split(",").map((entry) => entry.trim()).filter(Boolean)
          : null;

    const data = await publicApiGet<any>("/api/public/podcasts", {
      limit,
      offset,
      category: params.category,
      artist: params.artist,
      search: params.search || undefined,
      podcast_ids: ids && ids.length > 0 ? ids.join(",") : undefined,
    });

    return listItems(data, "podcasts").map(mapPodcastRow);
  },

  async _podcastsGet(params: Record<string, any>) {
    const data = await publicApiGet<any>(
      `/api/public/podcasts/${encodeURIComponent(String(params.id ?? ""))}`,
    );
    return mapPodcastRow(data);
  },

  async _podcastsMeta(_params?: Record<string, any>) {
    const [catData, artistData] = await Promise.all([
      publicApiGet<any>("/api/public/categories", { limit: 2000 }),
      publicApiGet<any>("/api/public/artists", { limit: 2000 }),
    ]);

    const categoryRows = listItems(catData, "categories");
    const categories = [
      ...new Set(
        categoryRows
          .filter((row: any) => (row?.podcast_count ?? 0) > 0)
          .map((row: any) => row.name)
          .filter(Boolean),
      ),
    ].sort() as string[];

    const artistRows = listItems(artistData, "artists");
    const allArtists = [
      ...new Set(
        artistRows
          .filter((row: any) => (row?.podcast_count ?? 0) > 0)
          .map((row: any) => row.name)
          .filter(Boolean),
      ),
    ].sort() as string[];

    const excludeArtists = [
      "Mahmud Huzaifa",
      "Mazharul Islam",
      "Moeen Uddin",
      "Usaid Zahid Siddique",
      "MercifulServant",
    ];
    const artists = allArtists.filter(
      (artist) => !excludeArtists.includes(artist.trim()),
    );

    return {
      categories,
      artists,
      // Raw rows alongside the filtered name lists so catalogue screens can
      // show artwork and podcast counts without a second request. The name
      // lists above stay authoritative for which entries are displayed.
      categoryRows,
      artistRows,
    };
  },

  // ═══════════════════════════════════════════════════════
  // Private: Categories
  // ═══════════════════════════════════════════════════════
  async _categoriesList() {
    const data = await publicApiGet<any>("/api/public/categories", {
      limit: 2000,
    });
    return listItems(data, "categories").map(mapTaxonomyRow);
  },

  async _categoriesGet(params: Record<string, any>) {
    const data = await publicApiGet<any>(
      `/api/public/categories/${encodeURIComponent(String(params.uuid ?? ""))}`,
    );
    return mapTaxonomyRow(data);
  },

  async _categoriesPodcasts(params: Record<string, any>) {
    const data = await publicApiGet<any>(
      `/api/public/categories/${encodeURIComponent(String(params.uuid ?? ""))}`,
    );
    const podcasts = Array.isArray(data?.podcasts) ? data.podcasts : [];
    return podcasts.map(mapPodcastRow);
  },

  // ═══════════════════════════════════════════════════════
  // Private: Artists
  // ═══════════════════════════════════════════════════════
  async _artistsList() {
    const data = await publicApiGet<any>("/api/public/artists", {
      limit: 2000,
    });
    return listItems(data, "artists").map(mapTaxonomyWithCount);
  },

  async _artistsGet(params: Record<string, any>) {
    const data = await publicApiGet<any>(
      `/api/public/artists/${encodeURIComponent(String(params.uuid ?? ""))}`,
    );
    return mapTaxonomyRow(data);
  },

  async _artistsPodcasts(params: Record<string, any>) {
    const data = await publicApiGet<any>(
      `/api/public/artists/${encodeURIComponent(String(params.uuid ?? ""))}`,
    );
    const podcasts = Array.isArray(data?.podcasts) ? data.podcasts : [];
    return podcasts.map(mapPodcastRow);
  },

  // ═══════════════════════════════════════════════════════
  // Private: Platforms
  // ═══════════════════════════════════════════════════════
  async _platformsList() {
    const data = await publicApiGet<any>("/api/public/platforms", {
      limit: 2000,
    });
    return listItems(data, "platforms").map(mapPlatformRow);
  },

  

  async getPlatformArtists(platformName: string): Promise<PlatformArtist[]> {
    const id = platformName.trim()
    const data = await publicApiGet<any>(
      `/api/public/platforms/${encodeURIComponent(id)}/artists`
    )
    return listItems(data, "artists").map(mapTaxonomyWithCount)
  },

  /** Categories holding at least one of this platform's audios. */
  async getPlatformCategories(
    platformName: string,
  ): Promise<PlatformCategory[]> {
    const id = platformName.trim();
    const data = await publicApiGet<any>(
      `/api/public/platforms/${encodeURIComponent(id)}/categories`,
    );
    return listItems(data, "categories").map(mapTaxonomyWithCount);
  },

  /** Audios of one platform, newest first, one page at a time. */
  async getPlatformPodcasts(
    platformName: string,
    options: { page?: number; limit?: number; offset?: number } = {},
  ): Promise<{ podcasts: ReturnType<typeof mapPodcastRow>[]; totalPages: number }> {
    const id = platformName.trim();
    const limit = Math.max(1, Math.floor(Number(options.limit) || 18));
    const page = Math.max(1, Math.floor(Number(options.page) || 1));
    // An explicit offset wins so callers that append pages of differing sizes
    // (the home row loads 12 then 10) can page off the list they actually hold.
    const explicitOffset = options.offset;
    const offset =
      explicitOffset !== undefined &&
      Number.isFinite(explicitOffset) &&
      explicitOffset >= 0
        ? Math.floor(explicitOffset)
        : (page - 1) * limit;
    const data = await publicApiGet<any>(
      `/api/public/platforms/${encodeURIComponent(id)}/podcasts`,
      { limit, offset },
    );
    const podcasts = listItems(data, "podcasts").map(mapPodcastRow);
    const count = listCount(data, podcasts.length);
    return { podcasts, totalPages: Math.max(1, Math.ceil(count / limit)) };
  },

  /**
   * Playlists related to a platform, one page at a time.
   * `mode=exclusive` (default) keeps playlists built only from this platform's
   * audios; `mode=any` keeps playlists containing at least one of them.
   */
  async getPlatformPlaylists(
    platformName: string,
    options: {
      mode?: "exclusive" | "any";
      page?: number;
      limit?: number;
      include_items?: boolean;
    } = {},
  ): Promise<{ playlists: PlatformPlaylist[]; totalPages: number }> {
    const id = platformName.trim();
    const limit = Math.max(1, Math.floor(Number(options.limit) || 18));
    const page = Math.max(1, Math.floor(Number(options.page) || 1));
    const data = await publicApiGet<any>(
      `/api/public/platforms/${encodeURIComponent(id)}/playlists`,
      {
        mode: options.mode === "any" ? "any" : "exclusive",
        limit,
        offset: (page - 1) * limit,
        ...(options.include_items === false ? { include_items: "false" } : {}),
      },
    );
    const playlists: PlatformPlaylist[] = listItems(data, "playlists").map(
      (row: any) => mapPlaylistRow(row, true),
    );
    const count = listCount(data, playlists.length);
    return { playlists, totalPages: Math.max(1, Math.ceil(count / limit)) };
  },

  async getArtistPlatforms(artistName: string): Promise<ArtistPlatform[]> {
    const id = artistName.trim()
    const data = await publicApiGet<any>(
      `/api/public/artists/${encodeURIComponent(id)}/platforms`
    )
    return listItems(data, "platforms").map(mapTaxonomyWithCount)
  },

  /** Categories holding at least one of this artist's audios. */
  async getArtistCategories(
    artistName: string,
  ): Promise<PlatformCategory[]> {
    const id = artistName.trim();
    const data = await publicApiGet<any>(
      `/api/public/artists/${encodeURIComponent(id)}/categories`,
    );
    return listItems(data, "categories").map(mapTaxonomyWithCount);
  },

  /** Audios of one artist, newest first, one page at a time. */
  async getArtistPodcasts(
    artistName: string,
    options: { page?: number; limit?: number; offset?: number } = {},
  ): Promise<{ podcasts: ReturnType<typeof mapPodcastRow>[]; totalPages: number }> {
    const id = artistName.trim();
    const limit = Math.max(1, Math.floor(Number(options.limit) || 18));
    const page = Math.max(1, Math.floor(Number(options.page) || 1));
    // An explicit offset wins so callers that append pages of differing sizes
    // (the home row loads 12 then 10) can page off the list they actually hold.
    const explicitOffset = options.offset;
    const offset =
      explicitOffset !== undefined &&
      Number.isFinite(explicitOffset) &&
      explicitOffset >= 0
        ? Math.floor(explicitOffset)
        : (page - 1) * limit;
    const data = await publicApiGet<any>(
      `/api/public/artists/${encodeURIComponent(id)}/podcasts`,
      { limit, offset },
    );
    const podcasts = listItems(data, "podcasts").map(mapPodcastRow);
    const count = listCount(data, podcasts.length);
    return { podcasts, totalPages: Math.max(1, Math.ceil(count / limit)) };
  },

  /**
   * Playlists related to an artist, one page at a time.
   * `mode=exclusive` (default) keeps playlists built only from this artist's
   * audios; `mode=any` keeps playlists containing at least one of them.
   */
  async getArtistPlaylists(
    artistName: string,
    options: {
      mode?: "exclusive" | "any";
      page?: number;
      limit?: number;
      include_items?: boolean;
    } = {},
  ): Promise<{ playlists: PlatformPlaylist[]; totalPages: number }> {
    const id = artistName.trim();
    const limit = Math.max(1, Math.floor(Number(options.limit) || 18));
    const page = Math.max(1, Math.floor(Number(options.page) || 1));
    const data = await publicApiGet<any>(
      `/api/public/artists/${encodeURIComponent(id)}/playlists`,
      {
        mode: options.mode === "any" ? "any" : "exclusive",
        limit,
        offset: (page - 1) * limit,
        ...(options.include_items === false ? { include_items: "false" } : {}),
      },
    );
    const playlists: PlatformPlaylist[] = listItems(data, "playlists").map(
      (row: any) => mapPlaylistRow(row, true),
    );
    const count = listCount(data, playlists.length);
    return { playlists, totalPages: Math.max(1, Math.ceil(count / limit)) };
  },

async _platformsGet(params: Record<string, any>) {
    const id = String(params.uuid ?? params.id ?? "");
    const data = await publicApiGet<any>(
      `/api/public/platforms/${encodeURIComponent(id)}`,
    );
    return mapPlatformRow(data);
  },

  async _platformsPodcasts(params: Record<string, any>) {
    const platform = await this._platformsGet(params);
    return platform.podcasts;
  },

  // ═══════════════════════════════════════════════════════
  // Private: Playlists
  // ═══════════════════════════════════════════════════════
  async _playlistsList(params: Record<string, any>) {
    const userUid = params.user_uid;

    if (userUid) {
      // User playlists are strictly managed locally via IndexedDB
      return [];
    }

    const data = await publicApiGet<any>("/api/public/playlists", {
      limit: 2000,
    });
    return listItems(data, "playlists").map((row: any) =>
      mapPlaylistRow(row, true),
    );
  },

  async _playlistsGet(params: Record<string, any>) {
    const data = await publicApiGet<any>(
      `/api/public/playlists/${encodeURIComponent(String(params.id ?? ""))}`,
    );
    return mapPlaylistRow(data, true);
  },

  async _playlistsPodcasts(params: Record<string, any>) {
    const data = await publicApiGet<any>(
      `/api/public/playlists/${encodeURIComponent(String(params.id ?? ""))}`,
    );
    const podcasts = Array.isArray(data?.podcasts) ? data.podcasts : [];
    return podcasts.map(mapPodcastRow);
  },

  // ═══════════════════════════════════════════════════════
  // Private: Listening History (Handled locally in IndexedDB)
  // ═══════════════════════════════════════════════════════
  async _historyList(_params?: Record<string, any>) {
    return [];
  },

  async _historyLastPlayed(_params?: Record<string, any>) {
    return null;
  },

  // ═══════════════════════════════════════════════════════
  // Private: Stats
  // ═══════════════════════════════════════════════════════
  async _statsCounts() {
    const [podcastData, playlistData] = await Promise.all([
      publicApiGet<any>("/api/public/podcasts", { limit: 1 }),
      publicApiGet<any>("/api/public/playlists", { limit: 1 }),
    ]);

    return {
      podcasts: listCount(podcastData, 0),
      playlists: listCount(playlistData, 0),
    };
  },

  async _statsListeningActivity(_params?: Record<string, any>) {
    return [];
  },

  async _statsListeningStats(_params?: Record<string, any>) {
    return [];
  },

  // ═══════════════════════════════════════════════════════
  // Private: Favorites (Handled locally in IndexedDB)
  // ═══════════════════════════════════════════════════════
  async _getFavorites(_params?: Record<string, any>) {
    return { playlist_ids: [] };
  },
};
