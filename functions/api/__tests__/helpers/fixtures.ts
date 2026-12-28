import type {
  FakeState,
  PlaylistRecord,
  PodcastRecord,
  TaxonomyRecord,
} from "./fake-db"
import { createEmptyState } from "./fake-db"

export const ORIGIN = "https://app.example.test"
export const PAST = "2020-01-01T00:00:00.000Z"
export const FUTURE = "2999-01-01T00:00:00.000Z"

export const ADMIN_USER_ID = "11111111-1111-4111-8111-111111111111"
export const ARTIST_A = "22222222-2222-4222-8222-222222222221"
export const ARTIST_FUTURE = "22222222-2222-4222-8222-222222222222"
export const CATEGORY_A = "33333333-3333-4333-8333-333333333331"
export const CATEGORY_FUTURE = "33333333-3333-4333-8333-333333333332"
export const PLATFORM_A = "55555555-5555-4555-8555-555555555551"
export const PLATFORM_FUTURE = "55555555-5555-4555-8555-555555555552"
export const PODCAST_A = "44444444-4444-4444-8444-444444444441"
export const PODCAST_B = "44444444-4444-4444-8444-444444444442"
export const PODCAST_FUTURE = "44444444-4444-4444-8444-444444444443"
export const PLAYLIST_A = "66666666-6666-4666-8666-666666666661"
export const PLAYLIST_FUTURE = "66666666-6666-4666-8666-666666666662"

export const ADMIN_SESSION = {
  id: ADMIN_USER_ID,
  email: "admin@example.test",
  display_name: "Admin",
  avatar_url: null,
  admin_role: "super_admin",
}

export const NON_ADMIN_SESSION = {
  id: ADMIN_USER_ID,
  email: "member@example.test",
  display_name: "Member",
  avatar_url: null,
  admin_role: null,
}

export function podcastRecord(
  id: string,
  title: string,
  createdAt: string,
  overrides: Partial<PodcastRecord> = {}
): PodcastRecord {
  return {
    id,
    title,
    cover_art: "https://cdn.example.test/cover.jpg",
    audio_url: "https://cdn.example.test/audio.mp3",
    audio_sources: ["https://cdn.example.test/audio.mp3"],
    cover_art_sources: ["https://cdn.example.test/cover.jpg"],
    duration: 120,
    created_at: createdAt,
    ...overrides,
  }
}

export function taxonomyRecord(
  uuid: string,
  name: string,
  createdAt: string
): TaxonomyRecord {
  return {
    uuid,
    name,
    description: `${name} description`,
    image_url: "https://cdn.example.test/image.jpg",
    created_at: createdAt,
  }
}

export function playlistRecord(
  id: string,
  name: string,
  createdAt: string
): PlaylistRecord {
  return {
    id,
    name,
    description: `${name} description`,
    cover_art: "https://cdn.example.test/playlist.jpg",
    created_at: createdAt,
  }
}

export function createCatalogueState(): FakeState {
  const state = createEmptyState()
  state.artists.push(
    taxonomyRecord(ARTIST_A, "Artist A", PAST),
    taxonomyRecord(ARTIST_FUTURE, "Artist Future", FUTURE)
  )
  state.categories.push(
    taxonomyRecord(CATEGORY_A, "Category A", PAST),
    taxonomyRecord(CATEGORY_FUTURE, "Category Future", FUTURE)
  )
  state.platforms.push(
    taxonomyRecord(PLATFORM_A, "Platform A", PAST),
    taxonomyRecord(PLATFORM_FUTURE, "Platform Future", FUTURE)
  )
  state.podcasts.push(
    podcastRecord(PODCAST_A, "Episode A", PAST),
    podcastRecord(PODCAST_B, "Episode B", PAST),
    podcastRecord(PODCAST_FUTURE, "Episode Future", FUTURE)
  )
  state.podcastArtists.push(
    { podcast_id: PODCAST_A, artist_uuid: ARTIST_A },
    { podcast_id: PODCAST_A, artist_uuid: ARTIST_FUTURE },
    { podcast_id: PODCAST_B, artist_uuid: ARTIST_A },
    { podcast_id: PODCAST_FUTURE, artist_uuid: ARTIST_A }
  )
  state.podcastCategories.push(
    { podcast_id: PODCAST_A, category_uuid: CATEGORY_A },
    { podcast_id: PODCAST_A, category_uuid: CATEGORY_FUTURE },
    { podcast_id: PODCAST_B, category_uuid: CATEGORY_A },
    { podcast_id: PODCAST_FUTURE, category_uuid: CATEGORY_A }
  )
  state.podcastPlatforms.push(
    { podcast_id: PODCAST_A, platform_id: PLATFORM_A },
    { podcast_id: PODCAST_A, platform_id: PLATFORM_FUTURE },
    { podcast_id: PODCAST_B, platform_id: PLATFORM_A },
    { podcast_id: PODCAST_FUTURE, platform_id: PLATFORM_A }
  )
  state.playlists.push(
    playlistRecord(PLAYLIST_A, "Playlist A", PAST),
    playlistRecord(PLAYLIST_FUTURE, "Playlist Future", FUTURE)
  )
  state.playlistItems.push(
    {
      id: "77777777-7777-4777-8777-777777777771",
      playlist_id: PLAYLIST_A,
      podcast_id: PODCAST_B,
      sort_order: 1,
    },
    {
      id: "77777777-7777-4777-8777-777777777772",
      playlist_id: PLAYLIST_A,
      podcast_id: PODCAST_A,
      sort_order: 2,
    },
    {
      id: "77777777-7777-4777-8777-777777777773",
      playlist_id: PLAYLIST_A,
      podcast_id: PODCAST_FUTURE,
      sort_order: 3,
    },
    {
      id: "77777777-7777-4777-8777-777777777774",
      playlist_id: PLAYLIST_FUTURE,
      podcast_id: PODCAST_A,
      sort_order: 1,
    }
  )
  return state
}
