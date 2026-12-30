type UnknownRow = Record<string, unknown>

interface RelationRef {
  uuid: string
  name: string
}

export interface AdminPodcast {
  id: string
  title: string
  artist: string[]
  artist_uuids: string[]
  categories: string[]
  category_uuids: string[]
  platforms: string[]
  platform_ids: string[]
  language?: string | null
  coverArt: string
  audioUrl: string
  duration: number | null
  audioSources: string[]
  coverArtSources: string[]
  created_at: string
}

export interface AdminPlaylist {
  id: string
  name: string
  description: string
  podcast_ids: string[]
  created_at: string
  coverArt: string | null
}

export interface AdminTaxonomy {
  uuid: string
  name: string
  description: string
  image_url: string | null
  created_at: string
  podcast_count: number
}

export interface AdminPlatform {
  uuid: string
  name: string
  description: string
  image_url: string | null
  created_at: string
}

export interface PublicPodcast {
  id: string
  title: string
  cover_art: string
  audio_url: string
  audio_sources: string[]
  cover_art_sources: string[]
  duration: number | null
  created_at: string
  artist: string[]
  categories: string[]
  platforms: string[]
  language?: string | null
  coverArt: string
  audioUrl: string
  audioSources: string[]
  coverArtSources: string[]
}

export interface PublicPlaylist {
  id: string
  name: string
  description: string | null
  cover_art: string | null
  coverArt: string | null
  created_at: string
  createdAt: string
  podcast_ids: string[]
  podcastIds: string[]
  is_predefined: boolean
  isPredefined: boolean
  audioCount: number
  podcasts: PublicPodcast[]
}

export interface PublicTaxonomy {
  uuid: string
  name: string
  description: string
  image_url: string | null
  created_at: string
  podcast_count: number
  /**
   * Platforms and artists: how many playlists hold at least one audio from
   * this taxonomy. Undefined for categories, which have no such relation.
   */
  playlist_count?: number
  podcasts: PublicPodcast[]
}

export interface AdminPlaylistItemRow {
  podcast_id?: unknown
  sort_order?: unknown
}

export function normalizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
    .filter((entry) => entry.length > 0)
}

function stringOr(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback
}

function nullableString(value: unknown): string | null {
  return typeof value === "string" ? value : null
}

function toIsoString(value: unknown): string {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? "" : value.toISOString()
  }
  return typeof value === "string" ? value : ""
}

function toDuration(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return null
}

function parseJsonArray(value: unknown): unknown[] | null {
  if (Array.isArray(value)) return value
  if (typeof value !== "string") return null
  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

function extractRelations(
  row: UnknownRow,
  key: "artists" | "categories" | "platforms"
): RelationRef[] {
  const legacyKey =
    key === "artists"
      ? "podcast_artists"
      : key === "categories"
        ? "podcast_categories"
        : "podcast_platforms"
  const raw = row[key] ?? row[legacyKey]
  const entries = parseJsonArray(raw)
  if (!entries) return []

  const result: RelationRef[] = []
  for (const entry of entries) {
    if (typeof entry === "string") {
      const name = entry.trim()
      if (name) result.push({ uuid: "", name })
      continue
    }
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue

    const record = entry as UnknownRow
    const nested = record[key]
    const target =
      nested && typeof nested === "object" && !Array.isArray(nested)
        ? (nested as UnknownRow)
        : record
    const name = stringOr(target.name, "").trim()
    if (!name) continue
    const uuid =
      typeof target.uuid === "string"
        ? target.uuid
        : typeof target.id === "string"
          ? target.id
          : ""
    result.push({ uuid, name })
  }
  return result
}

export function mapPublicPodcast(row: UnknownRow): PublicPodcast {
  const artists = extractRelations(row, "artists")
  const categories = extractRelations(row, "categories")
  const platforms = extractRelations(row, "platforms")
  const coverArt = stringOr(row.cover_art, "")
  const audioUrl = stringOr(row.audio_url, "")
  const audioSources = normalizeStringArray(row.audio_sources)
  const coverArtSources = normalizeStringArray(row.cover_art_sources)

  return {
    id: String(row.id ?? ""),
    title: stringOr(row.title, ""),
    cover_art: coverArt,
    audio_url: audioUrl,
    audio_sources: audioSources,
    cover_art_sources: coverArtSources,
    duration: toDuration(row.duration),
    created_at: toIsoString(row.created_at),
    artist: artists.map((entry) => entry.name),
    categories: categories.map((entry) => entry.name),
    platforms: platforms.map((entry) => entry.name),
    language: nullableString(row.language),
    // Camel-case aliases used by src/lib/data.ts / src/lib/types.ts.
    coverArt,
    audioUrl,
    audioSources,
    coverArtSources,
  }
}

export function mapPublicPlaylist(
  row: UnknownRow,
  podcasts: PublicPodcast[]
): PublicPlaylist {
  const id = String(row.id ?? "")
  const name = stringOr(row.name, "")
  const description = nullableString(row.description)
  const coverArt = nullableString(row.cover_art)
  const createdAt = toIsoString(row.created_at)
  const podcastIds = podcasts.map((podcast) => podcast.id)
  // Prefer the count the query computed — it is the playlist's real audio
  // total even when the embedded list is truncated or filtered — and only
  // fall back to the embedded rows when the column was not selected.
  const audioCount =
    typeof row.audio_count === "number" && Number.isFinite(row.audio_count)
      ? Math.max(0, Math.floor(row.audio_count))
      : typeof row.audioCount === "number" && Number.isFinite(row.audioCount)
        ? Math.max(0, Math.floor(row.audioCount))
        : podcastIds.length

  return {
    id,
    name,
    description,
    cover_art: coverArt,
    coverArt,
    created_at: createdAt,
    createdAt,
    podcast_ids: podcastIds,
    podcastIds,
    is_predefined: true,
    isPredefined: true,
    audioCount,
    podcasts,
  }
}

export function mapPublicTaxonomy(
  row: UnknownRow,
  podcasts: PublicPodcast[]
): PublicTaxonomy {
  return {
    uuid: String(row.uuid ?? ""),
    name: stringOr(row.name, ""),
    description: stringOr(row.description, ""),
    image_url: nullableString(row.image_url),
    created_at: toIsoString(row.created_at),
    podcast_count: podcasts.length,
    podcasts,
  }
}

export function mapAdminPodcast(row: UnknownRow): AdminPodcast {
  const artists = extractRelations(row, "artists")
  const categories = extractRelations(row, "categories")
  const platforms = extractRelations(row, "platforms")

  return {
    id: String(row.id ?? ""),
    title: stringOr(row.title, ""),
    artist: artists.map((entry) => entry.name),
    artist_uuids: artists.map((entry) => entry.uuid).filter(Boolean),
    categories: categories.map((entry) => entry.name),
    category_uuids: categories.map((entry) => entry.uuid).filter(Boolean),
    platforms: platforms.map((entry) => entry.name),
    platform_ids: platforms.map((entry) => entry.uuid).filter(Boolean),
    language: nullableString(row.language),
    coverArt: stringOr(row.cover_art, ""),
    audioUrl: stringOr(row.audio_url, ""),
    duration: toDuration(row.duration),
    audioSources: normalizeStringArray(row.audio_sources),
    coverArtSources: normalizeStringArray(row.cover_art_sources),
    created_at: toIsoString(row.created_at),
  }
}

export function mapAdminPlaylist(
  row: UnknownRow,
  items: AdminPlaylistItemRow[]
): AdminPlaylist {
  const podcastIds = [...items]
    .sort((left, right) => {
      const leftOrder = Number(left.sort_order ?? 0)
      const rightOrder = Number(right.sort_order ?? 0)
      return (
        (Number.isFinite(leftOrder) ? leftOrder : 0) -
        (Number.isFinite(rightOrder) ? rightOrder : 0)
      )
    })
    .map((item) => String(item.podcast_id ?? ""))
    .filter(Boolean)

  return {
    id: String(row.id ?? ""),
    name: stringOr(row.name, ""),
    description: stringOr(row.description, ""),
    podcast_ids: podcastIds,
    created_at: toIsoString(row.created_at),
    coverArt: nullableString(row.cover_art),
  }
}

export function mapAdminTaxonomy(row: UnknownRow): AdminTaxonomy {
  const count = toDuration(row.podcast_count)
  return {
    uuid: String(row.uuid ?? ""),
    name: stringOr(row.name, ""),
    description: stringOr(row.description, ""),
    image_url: nullableString(row.image_url),
    created_at: toIsoString(row.created_at),
    podcast_count: count ?? 0,
  }
}

export function mapAdminPlatform(row: UnknownRow): AdminPlatform {
  return {
    uuid: String(row.uuid ?? ""),
    name: stringOr(row.name, ""),
    description: stringOr(row.description, ""),
    image_url: nullableString(row.image_url),
    created_at: toIsoString(row.created_at),
  }
}
