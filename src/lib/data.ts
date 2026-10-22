import { supabase } from "./supabase";
import { apiClient } from "./api-client";
import type { Podcast, Playlist, User } from "./types";
import { startOfDay, subDays, formatISO } from "date-fns";

/** The alternate-mirror columns are text[] over PostgREST; tolerate anything. */
const asSourceList = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
    .filter((entry) => entry.length > 0);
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

    return (data || []).map((item: any) => ({
      id: String(item.id),
      title: item.title,
      artist: (item.podcast_artists ?? []).map((pa: any) => pa.artists?.name).filter(Boolean),
      categories: (item.podcast_categories ?? []).map((pc: any) => pc.categories?.name).filter(Boolean),
      coverArt: item.cover_art ?? "",
      coverArtHint: item.cover_art_hint ?? "",
      audioUrl: item.audio_url ?? "",
      duration: typeof item.duration === "number" ? item.duration : null,
      audioSources: asSourceList(item.audio_sources),
      coverArtSources: asSourceList(item.cover_art_sources),
      created_at: item.created_at,
    }));
  } catch (error) {
    console.error("Error fetching podcasts:", error);
    return [];
  }
}

export async function getPlaylists(): Promise<Playlist[]> {
  try {
    return await apiClient.get("playlists.php", { action: "list" });
  } catch (error) {
    console.error("Error fetching playlists:", error);
    return [];
  }
}

export async function getUsers(): Promise<User[]> {
  try {
    return await apiClient.get("users.php", { action: "list" });
  } catch (error) {
    console.error("Error fetching users:", error);
    return [];
  }
}

export async function getListeningActivity(userId: string) {
  const sevenDaysAgo = formatISO(startOfDay(subDays(new Date(), 6)));
  
  try {
    const data = await apiClient.get("stats.php", { 
        action: "listening_activity",
        user_uid: userId, 
        since: sevenDaysAgo 
    });

    const activityByDate: Record<string, number> = {};

    data.forEach((item: any) => {
      const date = item.last_played_at.split("T")[0];
      if (!activityByDate[date]) {
        activityByDate[date] = 0;
      }
      activityByDate[date] += (item.duration || 0);
    });

    return activityByDate;
  } catch (error) {
    console.error("Error fetching listening activity:", error);
    return {};
  }
}

export async function getRecentListeningStats(userId: string) {
  const thirtyDaysAgo = formatISO(subDays(new Date(), 30));

  try {
    const data = await apiClient.get("stats.php", { 
        action: "listening_stats", 
        user_uid: userId, 
        since: thirtyDaysAgo 
    });

    const playedPodcastIds = new Set<string>();
    const artistCounts = new Map<string, number>();
    const categoryCounts = new Map<string, number>();

    data.forEach((item: any) => {
      playedPodcastIds.add(item.id);

      const artists = Array.isArray(item.artist) ? item.artist : [item.artist];
      artists.forEach((artist) => {
        if (artist) artistCounts.set(artist, (artistCounts.get(artist) || 0) + 1);
      });

      const categories = Array.isArray(item.categories) ? item.categories : [item.categories];
      categories.forEach((category: string) => {
        if (category) categoryCounts.set(category, (categoryCounts.get(category) || 0) + 1);
      });
    });

    const totalPlayed = playedPodcastIds.size;
    const favoriteArtist = [...artistCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "N/A";
    const favoriteCategory = [...categoryCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "N/A";

    return { totalPlayed, favoriteArtist, favoriteCategory };
  } catch (error) {
    console.error("Error fetching listening stats:", error);
    return { totalPlayed: 0, favoriteArtist: "N/A", favoriteCategory: "N/A" };
  }
}

export async function getPaginatedPodcasts(page: number, limit: number) {
  const offset = (page - 1) * limit;

  try {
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

    const typedData = (data || []).map((item: any) => ({
      id: String(item.id),
      title: item.title,
      artist: (item.podcast_artists ?? []).map((pa: any) => pa.artists?.name).filter(Boolean),
      categories: (item.podcast_categories ?? []).map((pc: any) => pc.categories?.name).filter(Boolean),
      coverArt: item.cover_art ?? "",
      coverArtHint: item.cover_art_hint ?? "",
      audioUrl: item.audio_url ?? "",
      duration: typeof item.duration === "number" ? item.duration : null,
      audioSources: asSourceList(item.audio_sources),
      coverArtSources: asSourceList(item.cover_art_sources),
      created_at: item.created_at,
    }));

    return { podcasts: typedData, count: count ?? 0 };
  } catch (error) {
    console.error("Error fetching paginated podcasts:", error);
    return { podcasts: [], count: 0 };
  }
}

export async function getPaginatedUsers(page: number, limit: number) {
  const offset = (page - 1) * limit;

  try {
    const data = await apiClient.get("users.php", { action: "list", limit, offset });
    const stats = await apiClient.get("stats.php", { action: "counts" });
    return { users: data as User[], count: stats.users ?? 0 };
  } catch (error) {
    console.error("Error fetching paginated users:", error);
    return { users: [], count: 0 };
  }
}

export async function getPaginatedPlaylists(page: number, limit: number) {
  const offset = (page - 1) * limit;

  try {
    const data = await apiClient.get("playlists.php", { action: "list", limit, offset });
    const stats = await apiClient.get("stats.php", { action: "counts" });
    return { playlists: data as Playlist[], count: stats.playlists ?? 0 };
  } catch (error) {
    console.error("Error fetching paginated playlists:", error);
    return { playlists: [], count: 0 };
  }
}
