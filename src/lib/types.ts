
export type Podcast = {
  id: string;
  title: string;
  artist: string[];
  platforms?: string[];
  categories: string[];
  coverArt: string;
  audioUrl: string;
  created_at: string;
  /**
   * Alternate mirrors, tried in order when the primary URL cannot be used.
   * Primary stays authoritative: coverArt/audioUrl are always tried first.
   */
  coverArtSources?: string[] | null;
  audioSources?: string[] | null;
  /** Length in seconds, stored by the admin scan. Null when not known yet. */
  duration?: number | null;
  /** ISO 639-1 language code (e.g. "bn", "en", "hi", "ur", "ar"). Null when not set. */
  language?: string | null;
};

export type Platform = {
  uuid: string;
  name: string;
  description: string;
  image_url: string | null;
  podcast_count: number;
  /** Playlists holding at least one audio from this platform. */
  playlist_count?: number | null;
  podcasts: Podcast[];
};

export type PlatformArtist = {
  uuid: string;
  name: string;
  description: string;
  image_url: string | null;
  podcast_count: number;
  created_at?: string;
};

/**
 * Structural header shape shared by the platform and artist pages: whatever
 * the shared header needs without caring which taxonomy it renders.
 * `Platform` satisfies it as-is.
 */
export type EntityHeader = {
  name: string;
  description?: string | null;
  image_url?: string | null;
  podcast_count: number;
  /** Playlists holding at least one audio from this taxonomy. */
  playlist_count?: number | null;
  /** Embedded audios; only `.length` is read (Play all). */
  podcasts: readonly unknown[];
};

/**
 * Platform row on an artist page's Home tab, as served by the artist
 * sub-resource endpoints — `PlatformArtist` plus the playlist count.
 */
export type ArtistPlatform = {
  uuid: string;
  name: string;
  description: string;
  image_url: string | null;
  podcast_count: number;
  playlist_count?: number | null;
  created_at?: string;
};

/**
 * Playlist as served by the platform sub-resource endpoints — the same shape
 * as `Playlist`, just surfaced under its own name for the platform tabs.
 */
export type PlatformPlaylist = Playlist;

/**
 * Category as served by the platform sub-resource endpoints. `podcast_count`
 * counts only the audios that belong to that platform.
 */
export type PlatformCategory = {
  uuid: string;
  name: string;
  description: string;
  image_url: string | null;
  podcast_count: number;
  created_at?: string;
};

export type Playlist = {
  id: string;
  name: string;
  podcast_ids: string[];
  podcasts?: Podcast[];
  created_at: string;
  cover: string | null;
  coverArt?: string | null;
  user_uid?: string; // For user-created playlists in DB
  isPredefined?: boolean; // For local predefined playlists
  isFavorite?: boolean; // For local state management
  audioCount?: number;
};

export type User = {
  uid: string;
  full_name: string;
  image: string | null;
  username: string;
  email: string;
  pass: string;
  created_at: string;
  updated_at: string;
  playlists_ids: string[];
};
