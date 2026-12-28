

import type { Playlist, Podcast } from "@/lib/types";
import type React from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { useUser } from "./UserContext";
import { apiClient } from "@/lib/api-client";
import {
  loadLocalPlaylists,
  persistLocalPlaylists,
  getOfflineCache,
} from "@/lib/favoritesDB";


const FAVORITES_PLAYLIST_NAME = "Favorites";
const GUEST_FAVORITES_PLAYLIST_ID = "favorites-guest";

interface PlaylistContextType {
  playlists: Playlist[];
  isLoading: boolean;
  error: string | null;
  reload: () => void;
  createPlaylist: (name: string, podcastIds?: string[], cover?: string | null) => void;
  updatePlaylist: (playlistId: string, data: { name?: string, cover?: string | null }) => Promise<void>;
  deletePlaylist: (playlistId: string) => void;
  addPodcastToGuestPlaylist: (playlistId: string, podcastId: string) => void;
  removePodcastFromGuestPlaylist: (playlistId: string, podcastId: string) => void;
  addPodcastToUserPlaylist: (playlistId: string, podcastId: string) => Promise<void>;
  removePodcastFromUserPlaylist: (playlistId: string, podcastId: string) => Promise<void>;
  reorderUserPlaylist: (playlistId: string, orderedPodcastIds: string[]) => Promise<void>;
  getPodcastsForPlaylist: (
    playlistId: string,
    allPodcasts: Podcast[],
  ) => Podcast[];
  getPlaylistById: (playlistId: string) => Playlist | undefined;
  toggleFavorite: (playlistId: string) => void;
  toggleFavoritePodcast: (podcastId: string) => void;
  isFavoritePodcast: (podcastId: string) => boolean;
  FAVORITES_PLAYLIST_ID: string | undefined;
}

const PlaylistContext = createContext<PlaylistContextType | undefined>(
  undefined,
);

export const usePlaylist = () => {
  const context = useContext(PlaylistContext);
  if (!context) {
    throw new Error("usePlaylist must be used within a PlaylistProvider");
  }
  return context;
};

export const PlaylistProvider = ({
  children,
}: {
  children: React.ReactNode;
}) => {
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const { user, loading: userLoading } = useUser();
  const [FAVORITES_PLAYLIST_ID, setFavoritesPlaylistId] = useState<string | undefined>();

  const reload = useCallback(() => {
    setError(null);
    setIsLoading(true);
    setReloadToken((token) => token + 1);
  }, []);

  useEffect(() => {
    const loadPlaylists = async () => {
      const updateAndCachePlaylists = (newPlaylists: Playlist[], favId?: string) => {
        setPlaylists(newPlaylists);
        if (favId) setFavoritesPlaylistId(favId);
      };

      setIsLoading(true);
      setError(null);
      try {
        const predefinedPlaylistsDb = await apiClient.get('playlists.php', { action: 'list' });

        let predefinedPlaylists: Playlist[] = (predefinedPlaylistsDb || []).map((p: any) => ({
          ...p,
          id: String(p.id),
          isPredefined: p.isPredefined !== undefined ? !!p.isPredefined : true,
        }));

        // ── Load local data from IndexedDB ──
        let localData = await loadLocalPlaylists();

        // ── Migration: move localStorage data to IndexedDB on first run ──
        if (!localData) {
          try {
            const legacyRaw = localStorage.getItem("podcast_playlists_guest");
            if (legacyRaw) {
              const legacyPlaylists: Playlist[] = JSON.parse(legacyRaw);
              await persistLocalPlaylists(legacyPlaylists);
              localData = await loadLocalPlaylists();
              // Clean up legacy localStorage after successful migration
              localStorage.removeItem("podcast_playlists_guest");
            }
          } catch {
            // ignore migration errors
          }
        }

        if (localData) {
          // Apply favorite status from IndexedDB
          const { favoriteIds, userPlaylists } = localData;

          predefinedPlaylists = predefinedPlaylists.map((p) => ({
            ...p,
            isFavorite: favoriteIds.includes(String(p.id)),
          }));

          // Find or create "Favorites" playlist
          let favoritesPlaylist = userPlaylists.find(
            (p) => p.name === FAVORITES_PLAYLIST_NAME,
          );
          if (!favoritesPlaylist) {
            favoritesPlaylist = {
              id: GUEST_FAVORITES_PLAYLIST_ID,
              name: FAVORITES_PLAYLIST_NAME,
              podcast_ids: [],
              isPredefined: false,
              isFavorite: false,
              created_at: new Date().toISOString(),
              cover: null,
            };
            userPlaylists.unshift(favoritesPlaylist);
          }

          updateAndCachePlaylists(
            [...predefinedPlaylists, ...userPlaylists],
            favoritesPlaylist.id,
          );
        } else {
          // No local data — start fresh with empty Favorites playlist
          const favoritesPlaylist: Playlist = {
            id: GUEST_FAVORITES_PLAYLIST_ID,
            name: FAVORITES_PLAYLIST_NAME,
            podcast_ids: [],
            isPredefined: false,
            isFavorite: false,
            created_at: new Date().toISOString(),
            cover: null,
          };
          updateAndCachePlaylists(
            [...predefinedPlaylists, favoritesPlaylist],
            favoritesPlaylist.id,
          );
        }
      } catch (err) {
        console.error("Error fetching predefined playlists from API (trying offline cache):", err);

        // Fallback: try IndexedDB offline cache
        const offlineCache = await getOfflineCache();
        if (offlineCache) {
          const favPlaylist = offlineCache.find(
            (p) => p.name === FAVORITES_PLAYLIST_NAME,
          );
          setPlaylists(offlineCache);
          if (favPlaylist) setFavoritesPlaylistId(favPlaylist.id);
        } else {
          setError("Playlists could not be loaded.");
        }
      } finally {
        setIsLoading(false);
      }
    };

    if (!userLoading) {
      loadPlaylists();
    }
  }, [user, userLoading, reloadToken]);

  const persistGenericPlaylists = useCallback(async (updatedPlaylists: Playlist[]) => {
    try {
      await persistLocalPlaylists(updatedPlaylists);
    } catch (error) {
      console.error("Failed to save playlists to IndexedDB", error);
    }
    setPlaylists(updatedPlaylists);
  }, []);

  const savePlaylistsForGuest = (updatedPlaylists: Playlist[]) => {
      persistGenericPlaylists(updatedPlaylists);
  };

  const createPlaylist = useCallback(
    async (name: string, podcastIds: string[] = [], cover: string | null = null) => {
      if (name === FAVORITES_PLAYLIST_NAME) return;

      const newPlaylist: Playlist = {
        id: crypto.randomUUID?.() || Date.now().toString(),
        name,
        podcast_ids: podcastIds,
        isPredefined: false,
        isFavorite: false,
        created_at: new Date().toISOString(),
        cover: cover,
      };
      const updatedPlaylists = [...playlists, newPlaylist];
      savePlaylistsForGuest(updatedPlaylists);
    },
    [playlists, savePlaylistsForGuest],
  );

  const updatePlaylist = useCallback(
    async (playlistId: string, data: { name?: string; cover?: string | null }) => {
      const playlistToUpdate = playlists.find((p) => p.id === playlistId);
      if (!playlistToUpdate || playlistToUpdate.isPredefined) {
        throw new Error("Cannot update this playlist.");
      }

      const normalizedData = {
        ...data,
        name: data.name?.trim() || playlistToUpdate.name,
        cover: data.cover === "" ? null : (data.cover ?? playlistToUpdate.cover),
      };
      const updatedData = { ...playlistToUpdate, ...normalizedData };
      const updatedPlaylists = playlists.map((p) =>
        p.id === playlistId ? updatedData : p
      );

      savePlaylistsForGuest(updatedPlaylists);
    },
    [playlists, savePlaylistsForGuest]
  );

  const deletePlaylist = useCallback(
    async (playlistId: string) => {
      const playlistToDelete = playlists.find(p => p.id === playlistId);
      if (!playlistToDelete || playlistToDelete.isPredefined || playlistToDelete.name === FAVORITES_PLAYLIST_NAME) return;

      const updatedPlaylists = playlists.filter(p => p.id !== playlistId);
      savePlaylistsForGuest(updatedPlaylists);
    },
    [playlists, savePlaylistsForGuest],
  );

  const addPodcastToGuestPlaylist = (playlistId: string, podcastId: string) => {
      const playlist = playlists.find((p) => p.id === playlistId);
      if (!playlist || playlist.isPredefined || playlist.podcast_ids.includes(podcastId)) return;

      const newPodcastIds = [...playlist.podcast_ids, podcastId];
      const updatedPlaylists = playlists.map((p) =>
          p.id === playlistId ? { ...p, podcast_ids: newPodcastIds } : p
      );
      savePlaylistsForGuest(updatedPlaylists);
  };

  const addPodcastToUserPlaylist = async (playlistId: string, podcastId: string) => {
      const playlist = playlists.find((p) => p.id === playlistId);
      if (!playlist || playlist.podcast_ids.includes(podcastId)) {
        throw new Error("Cannot add to this playlist.");
      }

      const newPodcastIds = [...playlist.podcast_ids, podcastId];
      const updatedPlaylists = playlists.map(p => p.id === playlistId ? {...p, podcast_ids: newPodcastIds} : p);

      savePlaylistsForGuest(updatedPlaylists);
  };

  const removePodcastFromGuestPlaylist = (playlistId: string, podcastId: string) => {
      const playlist = playlists.find((p) => p.id === playlistId);
      if (!playlist) return;
      
      const newPodcastIds = playlist.podcast_ids.filter((id) => id !== podcastId);
      const updatedPlaylists = playlists.map((p) =>
          p.id === playlistId ? { ...p, podcast_ids: newPodcastIds } : p
      );
      savePlaylistsForGuest(updatedPlaylists);
  };

  const removePodcastFromUserPlaylist = async (playlistId: string, podcastId: string) => {
    const playlist = playlists.find((p) => p.id === playlistId);
    if (!playlist) {
        return Promise.reject(new Error("Playlist not found or user not authorized."));
    }

    const newPodcastIds = playlist.podcast_ids.filter((id) => id !== podcastId);
    const updatedPlaylists = playlists.map(p => p.id === playlistId ? {...p, podcast_ids: newPodcastIds} : p);

    savePlaylistsForGuest(updatedPlaylists);
  };


  const reorderUserPlaylist = async (playlistId: string, orderedPodcastIds: string[]) => {
    const playlist = playlists.find((p) => p.id === playlistId);
    if (!playlist) return;

    const existing = playlist.podcast_ids ?? [];
    const incoming = orderedPodcastIds ?? [];
    if (existing.length === 0 || incoming.length === 0) return;

    // The grid only renders the current page (and a search filter narrows it
    // further), so `incoming` can be a strict subset of the playlist. Writing
    // it as the whole list silently dropped every episode that was not on
    // screen. Instead, keep the full list and move the reordered items into
    // the slots they already occupied.
    const incomingSet = new Set(incoming);
    const nextIds = existing.slice();
    let cursor = 0;
    for (let i = 0; i < existing.length; i += 1) {
      if (!incomingSet.has(existing[i])) continue;
      nextIds[i] = incoming[cursor];
      cursor += 1;
    }

    // Never write a list that lost or gained an episode.
    if (
      nextIds.length !== existing.length ||
      new Set(nextIds).size !== new Set(existing).size
    ) {
      console.warn("reorderUserPlaylist: refusing to write an order that changed the ids");
      return;
    }

    const updatedPlaylists = playlists.map(p =>
      p.id === playlistId ? { ...p, podcast_ids: nextIds } : p
    );

    savePlaylistsForGuest(updatedPlaylists);
  };

  const getPodcastsForPlaylist = useCallback(
    (playlistId: string, allPodcasts: Podcast[]) => {
      const playlist = playlists.find((p) => p.id === playlistId);
      if (!playlist || !playlist.podcast_ids) return [];
      return playlist.podcast_ids
        .map((id) => allPodcasts.find((p) => p.id === id))
        .filter((p): p is Podcast => !!p);
    },
    [playlists],
  );

  const getPlaylistById = useCallback(
    (playlistId: string) => {
      return playlists.find((p) => p.id === playlistId);
    },
    [playlists],
  );
  
  const toggleFavorite = useCallback(
    async (playlistId: string) => {
       const playlist = playlists.find(p => String(p.id) === String(playlistId));
       if (!playlist) return;

       // All users (guest + logged-in): local only, no cloud sync
       const updatedPlaylist = { ...playlist, isFavorite: !playlist.isFavorite };
       const updatedPlaylists = playlists.map(p => String(p.id) === String(playlistId) ? updatedPlaylist : p);
       savePlaylistsForGuest(updatedPlaylists);
    },
    [playlists, savePlaylistsForGuest]
  );

  const isFavoritePodcast = useCallback(
    (podcastId: string) => {
      if (!FAVORITES_PLAYLIST_ID) return false;
      const favoritesPlaylist = playlists.find(
        (p) => p.id === FAVORITES_PLAYLIST_ID
      );
      return favoritesPlaylist?.podcast_ids?.includes(podcastId) ?? false;
    },
    [playlists, FAVORITES_PLAYLIST_ID],
  );


  const toggleFavoritePodcast = useCallback(
    async (podcastId: string) => {
      if (!FAVORITES_PLAYLIST_ID) {
        console.error("Favorites playlist ID not found");
        return;
      }

      const isAlreadyFavorite = isFavoritePodcast(podcastId);

      // ── Optimistic UI update ──
      const favPlaylist = playlists.find(p => p.id === FAVORITES_PLAYLIST_ID);
      if (favPlaylist) {
        const newIds = isAlreadyFavorite
          ? favPlaylist.podcast_ids.filter(id => id !== podcastId)
          : [...favPlaylist.podcast_ids, podcastId];
        setPlaylists(prev => prev.map(p =>
          p.id === FAVORITES_PLAYLIST_ID ? { ...p, podcast_ids: newIds } : p
        ));
      }

      // All users (guest + logged-in): local only, no cloud sync
      if (isAlreadyFavorite) {
        removePodcastFromGuestPlaylist(FAVORITES_PLAYLIST_ID, podcastId);
      } else {
        addPodcastToGuestPlaylist(FAVORITES_PLAYLIST_ID, podcastId);
      }
    },
    [FAVORITES_PLAYLIST_ID, isFavoritePodcast, playlists,
     addPodcastToGuestPlaylist, removePodcastFromGuestPlaylist],
  );


  const value = {
    playlists,
    isLoading,
    error,
    reload,
    createPlaylist,
    updatePlaylist,
    deletePlaylist,
    addPodcastToGuestPlaylist,
    removePodcastFromGuestPlaylist,
    addPodcastToUserPlaylist,
    removePodcastFromUserPlaylist,
    reorderUserPlaylist,
    getPodcastsForPlaylist,
    getPlaylistById,
    toggleFavorite,
    toggleFavoritePodcast,
    isFavoritePodcast,
    FAVORITES_PLAYLIST_ID,
  };

  return (
    <PlaylistContext.Provider value={value}>{children}</PlaylistContext.Provider>
  );
};
