
export type Podcast = {
  id: string;
  title: string;
  artist: string[];
  artist_uuids: string[];
  categories: string[];
  category_uuids: string[];
  platforms: string[];
  platform_ids: string[];
  coverArt: string;
  audioUrl: string;
  /** Length in seconds, read once from the file metadata. Null until scanned. */
  duration: number | null;
  /** ISO 639-1 language code (e.g. "bn", "en", "hi", "ur", "ar"). Null when not set. */
  language?: string | null;
  /** Alternate mirrors, tried in order when the primary link fails. */
  audioSources?: string[] | null;
  coverArtSources?: string[] | null;
  created_at: string;
};

export type Playlist = {
  id: string;
  name: string;
  description?: string | null;
  podcast_ids: string[];
  created_at: string;
  coverArt: string | null;
};

export type Artist = {
  uuid: string;
  name: string;
  description?: string | null;
  image_url?: string | null;
  created_at: string;
  podcast_count: number;
};

export type Category = {
  uuid: string;
  name: string;
  description?: string | null;
  image_url?: string | null;
  created_at: string;
  podcast_count: number;
};

export type Platform = {
  uuid: string;
  name: string;
  description?: string | null;
  image_url?: string | null;
  created_at: string;
};

export type AuditLog = {
  id: string;
  actor_user_id: string | null;
  actor_name: string | null;
  actor_email: string | null;
  action: string;
  target_table: string;
  target_id: string;
  before_summary: unknown;
  after_summary: unknown;
  request_id: string | null;
  created_at: string;
};

export type Admin = {
  uid: string;
  username: string;
  name?: string;
  email?: string;
  avatar?: string;
  password?: string;
  role: "superadmin" | "admin" | "editor" | "Super Admin" | "Super User" | string;
  adminRole?: string | null;
  created_at?: string;
  id?: string;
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
