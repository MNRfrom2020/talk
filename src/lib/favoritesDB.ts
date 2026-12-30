import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Playlist } from "./types";

const DB_NAME = "favorites-db";
const DB_VERSION = 1;

interface FavoritesDB extends DBSchema {
  /** IDs of predefined playlists the user has favorited */
  favoritePredefinedIds: {
    key: string; // always "ids"
    value: { ids: string[]; updatedAt: number };
  };

  /** User-created playlists (including "Favorites" with podcast_ids) */
  userPlaylists: {
    key: string; // playlist id
    value: Playlist;
  };

  /** Full snapshot for offline recovery */
  offlineCache: {
    key: string; // always "all"
    value: { playlists: Playlist[]; updatedAt: number };
  };
}

let dbPromise: Promise<IDBPDatabase<FavoritesDB>> | null = null;

function getDb(): Promise<IDBPDatabase<FavoritesDB>> | null {
  if (typeof window === "undefined") return null;
  if (!dbPromise) {
    dbPromise = openDB<FavoritesDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("favoritePredefinedIds")) {
          db.createObjectStore("favoritePredefinedIds");
        }
        if (!db.objectStoreNames.contains("userPlaylists")) {
          db.createObjectStore("userPlaylists", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("offlineCache")) {
          db.createObjectStore("offlineCache");
        }
      },
    });
  }
  return dbPromise;
}

// ─── Predefined Favorites (heart button on admin playlists) ───

export async function getFavoritePredefinedIds(): Promise<string[]> {
  const db = getDb();
  if (!db) return [];
  const record = await (await db).get("favoritePredefinedIds", "ids");
  return record?.ids ?? [];
}

export async function saveFavoritePredefinedIds(ids: string[]): Promise<void> {
  const db = getDb();
  if (!db) return;
  await (await db).put(
    "favoritePredefinedIds",
    {
      ids,
      updatedAt: Date.now(),
    },
    "ids",
  );
}

export async function toggleFavoritePredefinedId(
  playlistId: string,
): Promise<string[]> {
  const current = await getFavoritePredefinedIds();
  const next = current.includes(playlistId)
    ? current.filter((id) => id !== playlistId)
    : [...current, playlistId];
  await saveFavoritePredefinedIds(next);
  return next;
}

// ─── User Playlists (Favorites list + custom playlists) ───

export async function getUserPlaylists(): Promise<Playlist[]> {
  const db = getDb();
  if (!db) return [];
  return (await db).getAll("userPlaylists");
}

export async function saveUserPlaylist(playlist: Playlist): Promise<void> {
  const db = getDb();
  if (!db) return;
  await (await db).put("userPlaylists", playlist);
}

export async function deleteUserPlaylist(playlistId: string): Promise<void> {
  const db = getDb();
  if (!db) return;
  await (await db).delete("userPlaylists", playlistId);
}

export async function saveAllUserPlaylists(playlists: Playlist[]): Promise<void> {
  const db = getDb();
  if (!db) return;
  const tx = (await db).transaction("userPlaylists", "readwrite");
  await tx.store.clear();
  for (const p of playlists) {
    await tx.store.put(p);
  }
  await tx.done;
}

// ─── Offline Cache (full snapshot) ───

export async function getOfflineCache(): Promise<Playlist[] | null> {
  const db = getDb();
  if (!db) return null;
  const record = await (await db).get("offlineCache", "all");
  return record?.playlists ?? null;
}

export async function saveOfflineCache(playlists: Playlist[]): Promise<void> {
  const db = getDb();
  if (!db) return;
  await (await db).put(
    "offlineCache",
    {
      playlists,
      updatedAt: Date.now(),
    },
    "all",
  );
}

// ─── Bulk raw helpers for backup/restore ───

export interface RawFavoritesData {
  favoritePredefinedIds: { ids: string[]; updatedAt: number } | null;
  userPlaylists: Playlist[];
}

export async function getRawFavoritesData(): Promise<RawFavoritesData> {
  const db = getDb();
  if (!db) return { favoritePredefinedIds: null, userPlaylists: [] };

  const dbInstance = await db;
  const [favoriteRecord, userPlaylists] = await Promise.all([
    dbInstance.get("favoritePredefinedIds", "ids"),
    dbInstance.getAll("userPlaylists"),
  ]);

  return {
    favoritePredefinedIds: favoriteRecord
      ? { ids: [...favoriteRecord.ids], updatedAt: favoriteRecord.updatedAt }
      : null,
    userPlaylists,
  };
}

export async function replaceRawFavoritesData(
  data: RawFavoritesData,
): Promise<void> {
  const db = getDb();
  if (!db) return;

  const dbInstance = await db;
  const tx = dbInstance.transaction(
    ["favoritePredefinedIds", "userPlaylists"],
    "readwrite",
  );
  const favoritesStore = tx.objectStore("favoritePredefinedIds");
  const playlistsStore = tx.objectStore("userPlaylists");

  await favoritesStore.clear();
  if (data.favoritePredefinedIds) {
    await favoritesStore.put(
      {
        ids: [...data.favoritePredefinedIds.ids],
        updatedAt: data.favoritePredefinedIds.updatedAt,
      },
      "ids",
    );
  }

  await playlistsStore.clear();
  for (const playlist of data.userPlaylists) {
    await playlistsStore.put(playlist);
  }
  await tx.done;
}

// ─── Combined helpers for PlaylistContext ───

/**
 * Load all locally-stored playlist data from IndexedDB.
 * Returns { favoriteIds, userPlaylists } or null if empty.
 */
export async function loadLocalPlaylists(): Promise<{
  favoriteIds: string[];
  userPlaylists: Playlist[];
} | null> {
  const [favoriteIds, userPlaylists] = await Promise.all([
    getFavoritePredefinedIds(),
    getUserPlaylists(),
  ]);

  if (favoriteIds.length === 0 && userPlaylists.length === 0) {
    return null;
  }

  return { favoriteIds, userPlaylists };
}

/**
 * Persist the full playlist state to IndexedDB.
 * Splits into: predefined favorites, user playlists, and offline cache.
 */
export async function persistLocalPlaylists(
  playlists: Playlist[],
): Promise<void> {
  const predefinedFavorites = playlists
    .filter((p) => p.isPredefined && p.isFavorite)
    .map((p) => p.id);

  const userPlaylists = playlists.filter((p) => !p.isPredefined);

  await Promise.all([
    saveFavoritePredefinedIds(predefinedFavorites),
    saveAllUserPlaylists(userPlaylists),
    saveOfflineCache(playlists),
  ]);
}
