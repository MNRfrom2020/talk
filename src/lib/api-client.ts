/**
 * src/lib/api-client.ts
 *
 * Supabase-powered API client.
 * Replaces the old PHP backend with direct Supabase queries.
 */

import { supabase } from "./supabase";

// ─── Helper: build podcast select string with joins ───
const PODCAST_SELECT = `
  id,
  title,
  cover_art,
  cover_art_hint,
  audio_url,
  audio_sources,
  cover_art_sources,
  duration,
  created_at,
  podcast_artists!inner(artists(name)),
  podcast_categories!inner(categories(name))
`;

const PLAYLIST_SELECT = `
  id,
  name,
  description,
  cover_art,
  created_at,
  admin_playlist_items(podcast_id, sort_order)
`;


// ─── Helpers: map raw Supabase rows to frontend shape ───
/**
 * The alternate-source columns are text[], which PostgREST hands over as an
 * array. Anything unexpected (null, a bare string from a bad row) collapses to
 * an empty list so the rest of the app never has to check.
 */
function normaliseSourceList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
    .filter((entry) => entry.length > 0);
}

function mapPodcastRow(row: any) {
  return {
    id: String(row.id),
    title: row.title,
    cover_art: row.cover_art,
    cover_art_hint: row.cover_art_hint,
    audio_url: row.audio_url,
    audio_sources: normaliseSourceList(row.audio_sources),
    cover_art_sources: normaliseSourceList(row.cover_art_sources),
    duration: typeof row.duration === "number" ? row.duration : null,
    created_at: row.created_at,
    artist: (row.podcast_artists ?? [])
      .map((pa: any) => pa.artists?.name)
      .filter(Boolean),
    categories: (row.podcast_categories ?? [])
      .map((pc: any) => pc.categories?.name)
      .filter(Boolean),
  };
}

function mapPlaylistRow(row: any, isPredefined = true) {
  const podcastIds = (isPredefined ? row.admin_playlist_items : row.playlist_items ?? [])
    .sort((a: any, b: any) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
    .map((item: any) => String(item.podcast_id));

  return {
    id: String(row.id),
    name: row.name,
    description: row.description ?? null,
    cover_art: row.cover_art ?? null,
    coverArt: row.cover_art ?? null,
    created_at: row.created_at,
    createdAt: row.created_at,
    podcast_ids: podcastIds,
    podcastIds,
    is_predefined: isPredefined,
    isPredefined,
    audioCount: podcastIds.length,
  };
}

// ─── Main API Client ───
export const apiClient = {
  // ═══════════════════════════════════════════════════════
  // GET handler — routes endpoint+params to Supabase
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
      // There is no user table behind this any more. Echoing the arguments
      // back looked like a successful profile fetch, and callers spread the
      // result over their user object — which is how names and avatars were
      // silently overwritten with undefined.
      return null;
    }

    console.warn(`Unhandled GET endpoint: ${endpoint}`, params);
    return {};
  },

  // ═══════════════════════════════════════════════════════
  // NOTE: the PHP-era POST dispatcher and its stubs were removed. They
  // reported success without writing anything, so a caller would believe it
  // had synced to a server. All user data is local (IndexedDB) plus the
  // Google Drive backup.

  // ═══════════════════════════════════════════════════════
  // Private: Podcasts
  // ═══════════════════════════════════════════════════════
  async _podcastsList(params: Record<string, any>) {
    const limit = Number(params.limit) || 2000;
    const offset = Number(params.offset) || 0;

    let query = supabase
      .from("podcasts")
      .select(PODCAST_SELECT)
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);

    // Hide future (scheduled/unpublished) podcasts for everyone
    query = query.lte("created_at", new Date().toISOString());

    // Category filter — resolve category name → UUIDs → podcast IDs
    if (params.category) {
      const { data: catRows } = await supabase
        .from("categories")
        .select("uuid")
        .eq("name", params.category);

      const catUuids = (catRows ?? []).map((c: any) => c.uuid);
      if (catUuids.length === 0) return [];

      const { data: pcRows } = await supabase
        .from("podcast_categories")
        .select("podcast_id")
        .in("category_uuid", catUuids);

      const podcastIds = (pcRows ?? []).map((r: any) => r.podcast_id);
      if (podcastIds.length === 0) return [];

      query = query.in("id", podcastIds);
    }

    // Artist filter — resolve artist name → UUIDs → podcast IDs
    if (params.artist) {
      const { data: artRows } = await supabase
        .from("artists")
        .select("uuid")
        .eq("name", params.artist);

      const artUuids = (artRows ?? []).map((a: any) => a.uuid);
      if (artUuids.length === 0) return [];

      const { data: paRows } = await supabase
        .from("podcast_artists")
        .select("podcast_id")
        .in("artist_uuid", artUuids);

      const podcastIds = (paRows ?? []).map((r: any) => r.podcast_id);
      if (podcastIds.length === 0) return [];

      query = query.in("id", podcastIds);
    }

    // Direct podcast_ids filter (comma-separated or array)
    if (params.podcast_ids) {
      const ids = String(params.podcast_ids)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (ids.length > 0) {
        query = query.in("id", ids);
      }
    }

    // Set when a playlist filter is applied, so the curated sort_order can be
    // restored after the `id IN (...)` filter, which has no order of its own.
    let playlistOrder: string[] | null = null;

    // Playlist filter
    if (params.playlist_id) {
      const playlistId = params.playlist_id;
      const isUuid =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          playlistId,
        );

      if (isUuid) {
        const { data: adminItems } = await supabase
          .from("admin_playlist_items")
          .select("podcast_id, sort_order")
          .eq("playlist_id", playlistId)
          .order("sort_order", { ascending: true });

        const ids = (adminItems ?? []).map((i: any) => String(i.podcast_id));
        playlistOrder = ids;
        query = query.in("id", ids);
      } else {
        // Comma-separated IDs
        const ids = playlistId.split(",");
        query = query.in("id", ids);
      }
    }

    const { data, error } = await query;
    if (error) throw error;

    const rows = (data ?? []).map(mapPodcastRow);

    if (playlistOrder) {
      const rank = new Map(playlistOrder.map((id, index) => [id, index]));
      rows.sort(
        (a, b) =>
          (rank.get(String(a.id)) ?? Number.MAX_SAFE_INTEGER) -
          (rank.get(String(b.id)) ?? Number.MAX_SAFE_INTEGER),
      );
    }

    return rows;
  },

  async _podcastsGet(params: Record<string, any>) {
    const { data, error } = await supabase
      .from("podcasts")
      .select(PODCAST_SELECT)
      .eq("id", params.id)
      .single();

    if (error) throw error;
    return mapPodcastRow(data);
  },

  async _podcastsMeta(_params?: Record<string, any>) {
    // Get categories that have at least 1 published podcast
    let catQuery = supabase
      .from("categories")
      .select("name, podcast_categories!inner(podcast_id, podcasts!inner(created_at))");

    catQuery = catQuery.lte(
      "podcast_categories.podcasts.created_at",
      new Date().toISOString(),
    );

    const { data: catData } = await catQuery;
    const categories = [
      ...new Set(
        (catData ?? []).map((c: any) => c.name).filter(Boolean),
      ),
    ].sort();

    // Get artists that have at least 1 published podcast
    let artistQuery = supabase
      .from("artists")
      .select("name, podcast_artists!inner(podcast_id, podcasts!inner(created_at))");

    artistQuery = artistQuery.lte(
      "podcast_artists.podcasts.created_at",
      new Date().toISOString(),
    );

    const { data: artistData } = await artistQuery;
    const allArtists = [
      ...new Set(
        (artistData ?? []).map((a: any) => a.name).filter(Boolean),
      ),
    ].sort();

    const excludeArtists = [
      "Mahmud Huzaifa",
      "Mazharul Islam",
      "Moeen Uddin",
      "Usaid Zahid Siddique",
      "MercifulServant",
    ];
    const artists = allArtists.filter(
      (a) => !excludeArtists.includes(a.trim()),
    );

    return { categories, artists };
  },

  // ═══════════════════════════════════════════════════════
  // Private: Categories
  // ═══════════════════════════════════════════════════════
  async _categoriesList() {
    const { data, error } = await supabase
      .from("categories")
      .select("uuid, name, description, image_url")
      .order("name", { ascending: true });

    if (error) throw error;
    return data ?? [];
  },

  async _categoriesGet(params: Record<string, any>) {
    const { data, error } = await supabase
      .from("categories")
      .select("uuid, name, description, image_url")
      .eq("uuid", params.uuid)
      .single();

    if (error) throw error;
    return data;
  },

  async _categoriesPodcasts(params: Record<string, any>) {
    const { data, error } = await supabase
      .from("podcast_categories")
      .select(`podcast_id, podcasts(${PODCAST_SELECT})`)
      .eq("category_uuid", params.uuid);

    if (error) throw error;
    return (data ?? []).map((row: any) => mapPodcastRow(row.podcasts));
  },

  // ═══════════════════════════════════════════════════════
  // Private: Artists
  // ═══════════════════════════════════════════════════════
  async _artistsList() {
    const { data, error } = await supabase
      .from("artists")
      .select("uuid, name, description, image_url")
      .order("name", { ascending: true });

    if (error) throw error;
    return data ?? [];
  },

  async _artistsGet(params: Record<string, any>) {
    const { data, error } = await supabase
      .from("artists")
      .select("uuid, name, description, image_url")
      .eq("uuid", params.uuid)
      .single();

    if (error) throw error;
    return data;
  },

  async _artistsPodcasts(params: Record<string, any>) {
    const { data, error } = await supabase
      .from("podcast_artists")
      .select(`podcast_id, podcasts(${PODCAST_SELECT})`)
      .eq("artist_uuid", params.uuid);

    if (error) throw error;
    return (data ?? []).map((row: any) => mapPodcastRow(row.podcasts));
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

    // Admin/predefined playlists
    const { data, error } = await supabase
      .from("playlists")
      .select(PLAYLIST_SELECT)
      .order("created_at", { ascending: false });

    if (error) throw error;
    return (data ?? []).map((row) => mapPlaylistRow(row, true));
  },

  async _playlistsGet(params: Record<string, any>) {
    const { data, error } = await supabase
      .from("playlists")
      .select(PLAYLIST_SELECT)
      .eq("id", params.id)
      .single();

    if (error) throw error;
    return mapPlaylistRow(data, true);
  },

  async _playlistsPodcasts(params: Record<string, any>) {
    const { data, error } = await supabase
      .from("admin_playlist_items")
      .select(`podcast_id, sort_order, podcasts(${PODCAST_SELECT})`)
      .eq("playlist_id", params.id)
      .order("sort_order", { ascending: true });

    if (error) throw error;
    return (data ?? []).map((row: any) => mapPodcastRow(row.podcasts));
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
    const [podcastRes, playlistRes] = await Promise.all([
      supabase.from("podcasts").select("id", { count: "exact", head: true }),
      supabase.from("playlists").select("id", { count: "exact", head: true }),
    ]);

    return {
      podcasts: podcastRes.count ?? 0,
      playlists: playlistRes.count ?? 0,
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

  // ═══════════════════════════════════════════════════════
  // Private: Mutations
  // ═══════════════════════════════════════════════════════












  // ═══════════════════════════════════════════════════════
  // Helper: Role verification
  // ═══════════════════════════════════════════════════════
};
