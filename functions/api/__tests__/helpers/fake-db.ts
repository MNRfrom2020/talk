import type { Queryable } from "../../../auth/db"

export type Row = Record<string, unknown>

export interface PodcastRecord {
  id: string
  title: string
  cover_art: string
  audio_url: string
  audio_sources: string[]
  cover_art_sources: string[]
  duration: number | null
  created_at: string
}

export interface TaxonomyRecord {
  uuid: string
  name: string
  description: string
  image_url: string | null
  created_at: string
}

export interface PlaylistRecord {
  id: string
  name: string
  description: string
  cover_art: string | null
  created_at: string
}

export interface PlaylistItemRecord {
  id: string
  playlist_id: string
  podcast_id: string
  sort_order: number
}

export interface AuditRecord {
  id: number
  actor_user_id: unknown
  action: unknown
  target_table: unknown
  target_id: unknown
  before_summary: unknown
  after_summary: unknown
  request_id: unknown
  created_at?: string
}

export interface FakeState {
  podcasts: PodcastRecord[]
  artists: TaxonomyRecord[]
  categories: TaxonomyRecord[]
  platforms: TaxonomyRecord[]
  playlists: PlaylistRecord[]
  podcastArtists: Array<{ podcast_id: string; artist_uuid: string }>
  podcastCategories: Array<{ podcast_id: string; category_uuid: string }>
  podcastPlatforms: Array<{ podcast_id: string; platform_id: string }>
  playlistItems: PlaylistItemRecord[]
  auditLog: AuditRecord[]
}

export interface SessionFixture {
  id: string
  email: string | null
  display_name: string | null
  avatar_url: string | null
  admin_role: string | null
}

export interface QueryLogEntry {
  sql: string
  values: unknown[]
  inTransaction: boolean
}

export interface FakeStats {
  connects: number
  begins: number
  commits: number
  rollbacks: number
  releases: number
}

export interface FakeHooks {
  failWhen?: (sql: string, values: unknown[]) => boolean
  rowCountWhen?: (sql: string, values: unknown[], actual: number) => number
}

export interface FakeDatabaseOptions {
  session?: SessionFixture | null
  state?: FakeState
  hooks?: FakeHooks
}

interface QueryResult {
  rows: Row[]
  rowCount: number | null
}

export function createEmptyState(): FakeState {
  return {
    podcasts: [],
    artists: [],
    categories: [],
    platforms: [],
    playlists: [],
    podcastArtists: [],
    podcastCategories: [],
    podcastPlatforms: [],
    playlistItems: [],
    auditLog: [],
  }
}

export function cloneState(state: FakeState): FakeState {
  return structuredClone(state)
}

function normalizeSql(sql: string): string {
  return sql.replace(/\s+/g, " ").trim()
}

function isPast(createdAt: string, nowMs: number): boolean {
  return Date.parse(createdAt) <= nowMs
}

function preferPublicFilter(sql: string, alias: string): boolean {
  return sql.includes(`${alias}.created_at <= now()`)
}

function jsonSummary(value: unknown): unknown {
  if (typeof value !== "string") return value ?? null
  try {
    return JSON.parse(value) as unknown
  } catch {
    return value
  }
}

function matchesLike(value: unknown, pattern: string): boolean {
  const source = pattern
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/%/g, ".*")
    .replace(/_/g, ".")
  return new RegExp(`^${source}$`, "i").test(String(value ?? ""))
}

function auditEntryMatches(
  entry: AuditRecord,
  sql: string,
  values: unknown[]
): boolean {
  const whereMatch = sql.match(/\bWHERE\b(.*?)(?:\bORDER BY\b|$)/i)
  if (!whereMatch) return true
  const where = whereMatch[1].trim()
  if (!where) return true

  for (const match of where.matchAll(
    /al\.(target_table|action) = \$(\d+)/g
  )) {
    const column = match[1] as "target_table" | "action"
    if (String(entry[column] ?? "") !== String(values[Number(match[2]) - 1] ?? "")) {
      return false
    }
  }

  const searchMatch = /al\.(?:target_id|action) ILIKE \$(\d+)/.exec(where)
  if (searchMatch) {
    const pattern = String(values[Number(searchMatch[1]) - 1] ?? "")
    if (
      !matchesLike(entry.target_id, pattern) &&
      !matchesLike(entry.action, pattern)
    ) {
      return false
    }
  }

  return true
}

function podcastRow(
  state: FakeState,
  podcast: PodcastRecord,
  sql: string,
  nowMs: number
): Row {
  const includeArtist = (createdAt: string) =>
    !preferPublicFilter(sql, "a") || isPast(createdAt, nowMs)
  const includeCategory = (createdAt: string) =>
    !preferPublicFilter(sql, "c") || isPast(createdAt, nowMs)
  const includePlatform = (createdAt: string) =>
    !preferPublicFilter(sql, "pf") || isPast(createdAt, nowMs)

  const artists = state.podcastArtists
    .filter((link) => link.podcast_id === podcast.id)
    .map((link) =>
      state.artists.find((artist) => artist.uuid === link.artist_uuid)
    )
    .filter((artist): artist is TaxonomyRecord => {
      if (!artist) return false
      return includeArtist(artist.created_at)
    })
    .map((artist) => ({ uuid: artist.uuid, name: artist.name }))

  const categories = state.podcastCategories
    .filter((link) => link.podcast_id === podcast.id)
    .map((link) =>
      state.categories.find((category) => category.uuid === link.category_uuid)
    )
    .filter((category): category is TaxonomyRecord => {
      if (!category) return false
      return includeCategory(category.created_at)
    })
    .map((category) => ({ uuid: category.uuid, name: category.name }))

  const platforms = state.podcastPlatforms
    .filter((link) => link.podcast_id === podcast.id)
    .map((link) =>
      state.platforms.find((platform) => platform.uuid === link.platform_id)
    )
    .filter((platform): platform is TaxonomyRecord => {
      if (!platform) return false
      return includePlatform(platform.created_at)
    })
    .map((platform) => ({ uuid: platform.uuid, name: platform.name }))

  return { ...podcast, artists, categories, platforms }
}

/**
 * Rows for the artist playlists sub-resource: public playlists whose public
 * audios are (exclusive) all linked to the artist, or (any) at least one
 * linked. Playlists with no public audio at all are dropped, matching the
 * HAVING clause in listPublicArtistPlaylists.
 */
function artistPlaylistRows(
  state: FakeState,
  sql: string,
  artistId: string,
  nowMs: number
): Row[] {
  const exclusive = sql.includes("podcast_artists pa_other")
  const linkedToArtist = (podcastId: string) =>
    state.podcastArtists.some(
      (link) => link.podcast_id === podcastId && link.artist_uuid === artistId
    )
  const rows: Row[] = []
  for (const playlist of state.playlists) {
    if (
      preferPublicFilter(sql, "pl") &&
      !isPast(playlist.created_at, nowMs)
    ) {
      continue
    }
    const publicPodcastIds = state.playlistItems
      .filter((item) => item.playlist_id === playlist.id)
      .map((item) => state.podcasts.find((p) => p.id === item.podcast_id))
      .filter((podcast): podcast is PodcastRecord => {
        if (!podcast) return false
        return !preferPublicFilter(sql, "p") || isPast(podcast.created_at, nowMs)
      })
      .map((podcast) => podcast.id)
    if (publicPodcastIds.length === 0) continue
    const distinct = [...new Set(publicPodcastIds)]
    const linked = distinct.filter((podcastId) => linkedToArtist(podcastId))
    if (exclusive) {
      if (linked.length !== distinct.length) continue
    } else if (linked.length === 0) {
      continue
    }
    rows.push({
      id: playlist.id,
      name: playlist.name,
      description: playlist.description,
      cover_art: playlist.cover_art,
      created_at: playlist.created_at,
      audio_count: distinct.length,
    })
  }
  rows.sort((left, right) => {
    const leftTime = Date.parse(String(left.created_at))
    const rightTime = Date.parse(String(right.created_at))
    if (leftTime !== rightTime) return rightTime - leftTime
    return String(right.id).localeCompare(String(left.id))
  })
  return rows
}

function applyUpdates(
  record: Record<string, unknown>,
  assignments: string,
  values: unknown[]
): void {
  const pattern = /\b([a-z_]+)\s*=\s*\$(\d+)(?:::text\[\]|::timestamptz)?/g
  for (const match of assignments.matchAll(pattern)) {
    const column = match[1]
    const index = Number(match[2]) - 1
    record[column] = values[index]
  }
}

/* -------------------------------------------------------------------------- */
/*                              Query execution                               */
/* -------------------------------------------------------------------------- */

function executeQuery(
  state: FakeState,
  sql: string,
  values: unknown[],
  session: SessionFixture | null
): QueryResult {
  const nowMs = Date.now()
  const ok = (rows: Row[], rowCount = rows.length): QueryResult => ({
    rows,
    rowCount,
  })

  if (sql === "SELECT 1 AS ok") {
    return ok([{ ok: 1 }], 1)
  }

  if (sql.includes("FROM app_sessions s")) {
    return ok([])
  }

  if (sql.startsWith("INSERT INTO admin_audit_log")) {
    const nextId =
      state.auditLog.reduce(
        (highest: number, entry: AuditRecord) =>
          entry.id > highest ? entry.id : highest,
        0,
      ) + 1
    state.auditLog.push({
      id: nextId,
      actor_user_id: values[0],
      action: values[1],
      target_table: values[2],
      target_id: values[3],
      before_summary: jsonSummary(values[4]),
      after_summary: jsonSummary(values[5]),
      request_id: values[6],
      created_at: new Date().toISOString(),
    })
    return ok([{ id: "audit" }], 1)
  }

  if (sql.includes("FROM admin_audit_log al")) {
    const filtered = state.auditLog.filter((entry) =>
      auditEntryMatches(entry, sql, values)
    )

    if (sql.startsWith("SELECT count(*)")) {
      return ok([{ count: filtered.length }], 1)
    }

    const ordered = [...filtered].sort((left, right) => {
      const leftTime = left.created_at ? Date.parse(left.created_at) : Number.NaN
      const rightTime = right.created_at
        ? Date.parse(right.created_at)
        : Number.NaN
      if (Number.isFinite(leftTime) && Number.isFinite(rightTime)) {
        if (leftTime !== rightTime) return rightTime - leftTime
      } else if (Number.isFinite(leftTime) !== Number.isFinite(rightTime)) {
        return Number.isFinite(leftTime) ? -1 : 1
      }
      return Number(right.id) - Number(left.id)
    })

    let rows = ordered
    const pageMatch = sql.match(/LIMIT \$(\d+) OFFSET \$(\d+)/)
    if (pageMatch) {
      const limit = Number(values[Number(pageMatch[1]) - 1])
      const offset = Number(values[Number(pageMatch[2]) - 1])
      rows = ordered.slice(offset, offset + limit)
    }

    return ok(
      rows.map((entry) => {
        const actor =
          session && String(session.id) === String(entry.actor_user_id)
            ? session
            : null
        return {
          id: entry.id,
          actor_user_id: entry.actor_user_id,
          actor_name: actor ? actor.display_name : null,
          actor_email: actor ? actor.email : null,
          action: entry.action,
          target_table: entry.target_table,
          target_id: entry.target_id,
          before_summary: entry.before_summary ?? null,
          after_summary: entry.after_summary ?? null,
          request_id: entry.request_id ?? null,
          created_at: entry.created_at ?? null,
        }
      })
    )
  }

  const countPodcasts = sql.match(
    /^SELECT count\(\*\)::int AS count FROM podcasts p\b/
  )
  if (countPodcasts) {
    const rows = state.podcasts.filter(
      (podcast) =>
        !preferPublicFilter(sql, "p") || isPast(podcast.created_at, nowMs)
    )
    return ok([{ count: rows.length }], 1)
  }
  const countTaxonomy = sql.match(
    /^SELECT count\(\*\)::int AS count FROM (artists|categories|platforms) (a|c|pf)\b/
  )
  if (countTaxonomy) {
    const table = countTaxonomy[1] as
      | "artists"
      | "categories"
      | "platforms"
    const alias = countTaxonomy[2]
    const rows = state[table].filter(
      (record) =>
        !preferPublicFilter(sql, alias) || isPast(record.created_at, nowMs)
    )
    return ok([{ count: rows.length }], 1)
  }
  const countPlaylists = sql.match(
    /^SELECT count\(\*\)::int AS count FROM playlists pl\b/
  )
  if (countPlaylists) {
    const rows = state.playlists.filter(
      (playlist) =>
        !preferPublicFilter(sql, "pl") || isPast(playlist.created_at, nowMs)
    )
    return ok([{ count: rows.length }], 1)
  }
  const countAdminTaxonomy = sql.match(
    /^SELECT count\(\*\)::int AS count FROM (artists|categories|platforms) t\b/
  )
  if (countAdminTaxonomy) {
    const table = countAdminTaxonomy[1] as
      | "artists"
      | "categories"
      | "platforms"
    return ok([{ count: state[table].length }], 1)
  }

  // playlist_count for /api/public/platforms (list + detail): distinct
  // playlists holding at least one audio from the platform. Mirrors the SQL
  // in fetchPlatformPlaylistCounts — platform and playlist date filters only,
  // since that query joins no podcasts table.
  if (
    sql.includes("FROM podcast_platforms pp") &&
    sql.includes("count(DISTINCT api.playlist_id)")
  ) {
    const requested = new Set(
      (Array.isArray(values[0]) ? values[0] : [values[0]]).map(String),
    )
    const rows: Row[] = []
    for (const platform of state.platforms) {
      if (!requested.has(platform.uuid)) continue
      if (preferPublicFilter(sql, "pf") && !isPast(platform.created_at, nowMs)) {
        continue
      }
      const playlistIds = new Set<string>()
      for (const link of state.podcastPlatforms) {
        if (link.platform_id !== platform.uuid) continue
        for (const item of state.playlistItems) {
          if (item.podcast_id !== link.podcast_id) continue
          const playlist = state.playlists.find(
            (candidate) => candidate.id === item.playlist_id,
          )
          if (!playlist) continue
          if (
            preferPublicFilter(sql, "pl") &&
            !isPast(playlist.created_at, nowMs)
          ) {
            continue
          }
          playlistIds.add(playlist.id)
        }
      }
      if (playlistIds.size > 0) {
        rows.push({
          platform_id: platform.uuid,
          playlist_count: playlistIds.size,
        })
      }
    }
    return ok(rows)
  }

  // playlist_count for /api/public/artists (list + detail): distinct
  // playlists holding at least one audio linked to the artist. Mirrors the
  // SQL in fetchArtistPlaylistCounts — artist and playlist date filters only,
  // since that query joins no podcasts table.
  if (
    sql.includes("FROM podcast_artists pa") &&
    sql.includes("count(DISTINCT api.playlist_id)")
  ) {
    const requested = new Set(
      (Array.isArray(values[0]) ? values[0] : [values[0]]).map(String),
    )
    const rows: Row[] = []
    for (const artist of state.artists) {
      if (!requested.has(artist.uuid)) continue
      if (preferPublicFilter(sql, "a") && !isPast(artist.created_at, nowMs)) {
        continue
      }
      const playlistIds = new Set<string>()
      for (const link of state.podcastArtists) {
        if (link.artist_uuid !== artist.uuid) continue
        for (const item of state.playlistItems) {
          if (item.podcast_id !== link.podcast_id) continue
          const playlist = state.playlists.find(
            (candidate) => candidate.id === item.playlist_id,
          )
          if (!playlist) continue
          if (
            preferPublicFilter(sql, "pl") &&
            !isPast(playlist.created_at, nowMs)
          ) {
            continue
          }
          playlistIds.add(playlist.id)
        }
      }
      if (playlistIds.size > 0) {
        rows.push({
          artist_id: artist.uuid,
          playlist_count: playlistIds.size,
        })
      }
    }
    return ok(rows)
  }

  if (sql.includes("FROM podcasts p")) {
    const detail = sql.includes("p.id = $1::uuid") && sql.includes("LIMIT 1")
    const candidates = state.podcasts.filter((podcast) => {
      if (detail && podcast.id !== String(values[0])) return false
      if (preferPublicFilter(sql, "p") && !isPast(podcast.created_at, nowMs)) {
        return false
      }
      return true
    })
    const rows = candidates.map((podcast) =>
      podcastRow(state, podcast, sql, nowMs)
    )
    return ok(
      detail ? rows.slice(0, 1) : rows,
      detail ? rows.length : rows.length
    )
  }

  if (
    sql.startsWith(
      "SELECT podcast_id::text AS podcast_id, sort_order FROM admin_playlist_items"
    )
  ) {
    const playlistId = String(values[0])
    const rows = state.playlistItems
      .filter((item) => item.playlist_id === playlistId)
      .sort((left, right) => left.sort_order - right.sort_order)
      .map((item) => ({
        podcast_id: item.podcast_id,
        sort_order: item.sort_order,
      }))
    return ok(rows)
  }

  // Artist playlists sub-resource: paginated list. Modeled on the SQL in
  // listPublicArtistPlaylists — exclusive mode keeps playlists whose every
  // public audio is linked to the artist, any mode keeps playlists holding at
  // least one of them.
  if (
    sql.includes(
      "FROM playlists pl JOIN admin_playlist_items api ON api.playlist_id = pl.id"
    ) &&
    sql.includes("podcast_artists") &&
    sql.includes("LIMIT $2 OFFSET $3")
  ) {
    const rows = artistPlaylistRows(state, sql, String(values[0]), nowMs)
    const limit = Number(values[1])
    const offset = Number(values[2])
    return ok(rows.slice(offset, offset + limit))
  }

  // Count variant of the artist playlists query: SELECT count(*) FROM
  // (<base query>) AS artist_playlists.
  if (
    sql.startsWith("SELECT count(*)::int AS count FROM (") &&
    sql.includes("podcast_artists") &&
    sql.includes("FROM playlists pl JOIN admin_playlist_items api")
  ) {
    const rows = artistPlaylistRows(state, sql, String(values[0]), nowMs)
    return ok([{ count: rows.length }], 1)
  }

  if (
    sql.includes("FROM admin_playlist_items api") &&
    sql.includes("JOIN playlists pl") &&
    sql.includes("JOIN podcasts p")
  ) {
    const rawIds = values[0]
    const playlistIds = new Set(
      (Array.isArray(rawIds) ? rawIds : [rawIds]).map(String)
    )
    const rows: Row[] = []
    for (const item of [...state.playlistItems].sort(
      (left, right) =>
        left.playlist_id.localeCompare(right.playlist_id) ||
        left.sort_order - right.sort_order
    )) {
      if (!playlistIds.has(item.playlist_id)) continue
      const playlist = state.playlists.find(
        (candidate) => candidate.id === item.playlist_id
      )
      const podcast = state.podcasts.find(
        (candidate) => candidate.id === item.podcast_id
      )
      if (!playlist || !podcast) continue
      if (
        preferPublicFilter(sql, "pl") &&
        !isPast(playlist.created_at, nowMs)
      ) {
        continue
      }
      if (preferPublicFilter(sql, "p") && !isPast(podcast.created_at, nowMs)) {
        continue
      }
      rows.push({
        relation_uuid: item.playlist_id,
        playlist_id: item.playlist_id,
        sort_order: item.sort_order,
        ...podcastRow(state, podcast, sql, nowMs),
      })
    }
    return ok(rows)
  }

  if (
    sql.includes("FROM admin_playlist_items api") &&
    sql.includes("api.playlist_id = ANY($1::uuid[])")
  ) {
    const playlistIds = new Set((values[0] as unknown[]).map(String))
    const rows = state.playlistItems
      .filter((item) => playlistIds.has(item.playlist_id))
      .sort(
        (left, right) =>
          left.playlist_id.localeCompare(right.playlist_id) ||
          left.sort_order - right.sort_order
      )
      .map((item) => ({
        relation_uuid: item.playlist_id,
        playlist_id: item.playlist_id,
        podcast_id: item.podcast_id,
        sort_order: item.sort_order,
      }))
    return ok(rows)
  }

  if (
    sql.startsWith("SELECT") &&
    sql.includes("FROM playlists WHERE id = $1::uuid")
  ) {
    const row = state.playlists.find(
      (playlist) => playlist.id === String(values[0])
    )
    return row ? ok([{ ...row }], 1) : ok([], 0)
  }

  if (sql.includes("FROM playlists pl")) {
    const detail = sql.includes("pl.id = $1::uuid") && sql.includes("LIMIT 1")
    const rows = state.playlists
      .filter((playlist) => {
        if (
          preferPublicFilter(sql, "pl") &&
          !isPast(playlist.created_at, nowMs)
        ) {
          return false
        }
        if (detail) return playlist.id === String(values[0])
        return true
      })
      .map((playlist) => ({ ...playlist }))
    return ok(detail ? rows.slice(0, 1) : rows)
  }

  // Artist podcasts sub-resource: the paginated list variant of the embedded
  // artists query below. Matched first so LIMIT/OFFSET applies — the branch
  // underneath would otherwise return every matching row unpaginated.
  if (
    sql.includes(
      "FROM podcast_artists pa JOIN podcasts p ON p.id = pa.podcast_id JOIN artists a ON a.uuid = pa.artist_uuid"
    ) &&
    sql.includes("LIMIT $2 OFFSET $3")
  ) {
    const artist = state.artists.find(
      (candidate) => candidate.uuid === String(values[0])
    )
    if (
      preferPublicFilter(sql, "a") &&
      (!artist || !isPast(artist.created_at, nowMs))
    ) {
      return ok([])
    }
    const rows = state.podcastArtists
      .filter((link) => link.artist_uuid === String(values[0]))
      .map((link) => state.podcasts.find((p) => p.id === link.podcast_id))
      .filter((podcast): podcast is PodcastRecord => {
        if (!podcast) return false
        return !preferPublicFilter(sql, "p") || isPast(podcast.created_at, nowMs)
      })
      .map((podcast) => podcastRow(state, podcast, sql, nowMs))
    const limit = Number(values[1])
    const offset = Number(values[2])
    return ok(rows.slice(offset, offset + limit))
  }

  if (
    sql.includes(
      "FROM podcast_artists pa JOIN podcasts p ON p.id = pa.podcast_id JOIN artists a ON a.uuid = pa.artist_uuid"
    )
  ) {
    const rawIds = values[0]
    const ids = new Set((Array.isArray(rawIds) ? rawIds : [rawIds]).map(String))
    const rows: Row[] = []
    for (const link of state.podcastArtists) {
      if (!ids.has(link.artist_uuid)) continue
      const podcast = state.podcasts.find((item) => item.id === link.podcast_id)
      const artist = state.artists.find(
        (item) => item.uuid === link.artist_uuid
      )
      if (!podcast || !artist) continue
      if (preferPublicFilter(sql, "p") && !isPast(podcast.created_at, nowMs)) {
        continue
      }
      if (preferPublicFilter(sql, "a") && !isPast(artist.created_at, nowMs)) {
        continue
      }
      rows.push({
        relation_uuid: link.artist_uuid,
        artist_uuid: link.artist_uuid,
        ...podcastRow(state, podcast, sql, nowMs),
      })
    }
    return ok(rows)
  }

  if (
    sql.includes(
      "FROM podcast_categories pc JOIN podcasts p ON p.id = pc.podcast_id JOIN categories c ON c.uuid = pc.category_uuid"
    )
  ) {
    const rawIds = values[0]
    const ids = new Set((Array.isArray(rawIds) ? rawIds : [rawIds]).map(String))
    const rows: Row[] = []
    for (const link of state.podcastCategories) {
      if (!ids.has(link.category_uuid)) continue
      const podcast = state.podcasts.find((item) => item.id === link.podcast_id)
      const category = state.categories.find(
        (item) => item.uuid === link.category_uuid
      )
      if (!podcast || !category) continue
      if (preferPublicFilter(sql, "p") && !isPast(podcast.created_at, nowMs)) {
        continue
      }
      if (preferPublicFilter(sql, "c") && !isPast(category.created_at, nowMs)) {
        continue
      }
      rows.push({
        relation_uuid: link.category_uuid,
        category_uuid: link.category_uuid,
        ...podcastRow(state, podcast, sql, nowMs),
      })
    }
    return ok(rows)
  }

  if (
    sql.includes(
      "FROM podcast_platforms pp JOIN podcasts p ON p.id = pp.podcast_id JOIN platforms pf ON pf.uuid = pp.platform_id"
    )
  ) {
    const rawIds = values[0]
    const ids = new Set((Array.isArray(rawIds) ? rawIds : [rawIds]).map(String))
    const rows: Row[] = []
    for (const link of state.podcastPlatforms) {
      if (!ids.has(link.platform_id)) continue
      const podcast = state.podcasts.find((item) => item.id === link.podcast_id)
      const platform = state.platforms.find(
        (item) => item.uuid === link.platform_id
      )
      if (!podcast || !platform) continue
      if (preferPublicFilter(sql, "p") && !isPast(podcast.created_at, nowMs)) {
        continue
      }
      if (preferPublicFilter(sql, "pf") && !isPast(platform.created_at, nowMs)) {
        continue
      }
      rows.push({
        relation_uuid: link.platform_id,
        platform_id: link.platform_id,
        ...podcastRow(state, podcast, sql, nowMs),
      })
    }
    return ok(rows)
  }

  // Artist platforms sub-resource embed: audios of the artist's platforms,
  // keyed by platform. This query joins no platforms table (unlike the
  // platform list embed above), so match it explicitly.
  if (
    sql.includes(
      "FROM podcast_platforms pp JOIN podcasts p ON p.id = pp.podcast_id"
    ) &&
    sql.includes("pp.platform_id = ANY($1::uuid[])") &&
    !sql.includes(
      "FROM podcast_platforms pp JOIN podcasts p ON p.id = pp.podcast_id JOIN platforms pf"
    )
  ) {
    const rawIds = values[0]
    const ids = new Set((Array.isArray(rawIds) ? rawIds : [rawIds]).map(String))
    const rows: Row[] = []
    for (const link of state.podcastPlatforms) {
      if (!ids.has(link.platform_id)) continue
      const podcast = state.podcasts.find((item) => item.id === link.podcast_id)
      if (!podcast) continue
      if (preferPublicFilter(sql, "p") && !isPast(podcast.created_at, nowMs)) {
        continue
      }
      rows.push({
        relation_uuid: link.platform_id,
        platform_id: link.platform_id,
        ...podcastRow(state, podcast, sql, nowMs),
      })
    }
    return ok(rows)
  }

  const adminTaxonomy = sql.match(
    /FROM (artists|categories|platforms) t\b/
  )
  if (adminTaxonomy) {
    const table = adminTaxonomy[1] as
      | "artists"
      | "categories"
      | "platforms"
    const links =
      table === "artists"
        ? state.podcastArtists
        : table === "categories"
          ? state.podcastCategories
          : state.podcastPlatforms
    const linkKey =
      table === "artists"
        ? "artist_uuid"
        : table === "categories"
          ? "category_uuid"
          : "platform_id"
    const detail = sql.includes("t.uuid = $1::uuid") && sql.includes("LIMIT 1")
    const rows = state[table]
      .filter((record) => !detail || record.uuid === String(values[0]))
      .map((record) => ({
        ...record,
        podcast_count: linkKey
          ? links.filter(
              (link) =>
                (link as unknown as Record<string, unknown>)[linkKey] ===
                record.uuid
            ).length
          : 0,
      }))
    return ok(detail ? rows.slice(0, 1) : rows)
  }

  const publicArtists = /FROM artists a\b/.test(sql)
  const publicCategories = /FROM categories c\b/.test(sql)
  const publicPlatforms = /FROM platforms pf\b/.test(sql)
  if (publicArtists || publicCategories || publicPlatforms) {
    const table = publicArtists
      ? "artists"
      : publicCategories
        ? "categories"
        : "platforms"
    const alias = publicArtists ? "a" : publicCategories ? "c" : "pf"
    const detail =
      sql.includes(`${alias}.uuid = $1::uuid`) && sql.includes("LIMIT 1")
    const rows = state[table]
      .filter((record) => {
        if (
          preferPublicFilter(sql, alias) &&
          !isPast(record.created_at, nowMs)
        ) {
          return false
        }
        if (detail) return record.uuid === String(values[0])
        return true
      })
      .map((record) => ({ ...record }))
    return ok(detail ? rows.slice(0, 1) : rows)
  }

  if (sql.startsWith("INSERT INTO podcasts")) {
    const record: PodcastRecord = {
      id: String(values[0]),
      title: String(values[1]),
      cover_art: String(values[2]),
      audio_url: String(values[3]),
      audio_sources: (values[4] as string[]) ?? [],
      cover_art_sources: (values[5] as string[]) ?? [],
      duration: (values[6] as number | null) ?? null,
      created_at: String(values[7]),
    }
    state.podcasts.push(record)
    return ok([{ id: record.id }], 1)
  }

  if (sql.startsWith("INSERT INTO podcast_artists")) {
    const podcastId = String(values[0])
    const artistUuids = (values[1] as string[]) ?? []
    for (const artistUuid of artistUuids) {
      state.podcastArtists.push({
        podcast_id: podcastId,
        artist_uuid: artistUuid,
      })
    }
    return ok(
      artistUuids.map(() => ({ podcast_id: podcastId })),
      artistUuids.length
    )
  }

  if (sql.startsWith("INSERT INTO podcast_categories")) {
    const podcastId = String(values[0])
    const categoryUuids = (values[1] as string[]) ?? []
    for (const categoryUuid of categoryUuids) {
      state.podcastCategories.push({
        podcast_id: podcastId,
        category_uuid: categoryUuid,
      })
    }
    return ok(
      categoryUuids.map(() => ({ podcast_id: podcastId })),
      categoryUuids.length
    )
  }

  if (sql.startsWith("INSERT INTO podcast_platforms")) {
    const podcastId = String(values[0])
    const platformIds = (values[1] as string[]) ?? []
    for (const platformId of platformIds) {
      state.podcastPlatforms.push({
        podcast_id: podcastId,
        platform_id: platformId,
      })
    }
    return ok(
      platformIds.map(() => ({ podcast_id: podcastId })),
      platformIds.length
    )
  }

  if (sql.startsWith("INSERT INTO playlists")) {
    const record: PlaylistRecord = {
      id: String(values[0]),
      name: String(values[1]),
      description: String(values[2] ?? ""),
      cover_art: (values[3] as string | null) ?? null,
      created_at: String(values[4]),
    }
    state.playlists.push(record)
    return ok([{ id: record.id }], 1)
  }

  if (sql.startsWith("INSERT INTO admin_playlist_items")) {
    const pattern = /\(\$(\d+)::uuid, \$(\d+)::uuid, \$(\d+)::uuid, \$(\d+)\)/g
    const matches = [...sql.matchAll(pattern)]
    const inserted: PlaylistItemRecord[] = matches.map((match) => ({
      id: String(values[Number(match[1]) - 1]),
      playlist_id: String(values[Number(match[2]) - 1]),
      podcast_id: String(values[Number(match[3]) - 1]),
      sort_order: Number(values[Number(match[4]) - 1]),
    }))
    state.playlistItems.push(...inserted)
    return ok(
      inserted.map((item) => ({ id: item.id })),
      inserted.length
    )
  }

  if (
    sql.startsWith("INSERT INTO artists") ||
    sql.startsWith("INSERT INTO categories") ||
    sql.startsWith("INSERT INTO platforms")
  ) {
    const table = sql.startsWith("INSERT INTO artists")
      ? "artists"
      : sql.startsWith("INSERT INTO categories")
        ? "categories"
        : "platforms"
    const record: TaxonomyRecord = {
      uuid: String(values[0]),
      name: String(values[1]),
      description: String(values[2] ?? ""),
      image_url: (values[3] as string | null) ?? null,
      created_at: String(values[4]),
    }
    state[table].push(record)
    return ok([{ uuid: record.uuid }], 1)
  }

  const updateMatch = sql.match(
    /^UPDATE (podcasts|playlists|artists|categories|platforms) SET (.*?) WHERE (id|uuid) = \$(\d+)::uuid/
  )
  if (updateMatch) {
    const [, table, assignments, idColumn, idParam] = updateMatch
    const tableKey =
      table === "podcasts" ||
      table === "playlists" ||
      table === "artists" ||
      table === "categories" ||
      table === "platforms"
        ? table
        : null
    if (!tableKey) throw new Error(`Unhandled update table: ${table}`)
    const idValue = String(values[Number(idParam) - 1])
    const rows = (
      state[tableKey] as unknown as Array<Record<string, unknown>>
    ).filter((record) => String(record[idColumn]) === idValue)
    for (const record of rows) applyUpdates(record, assignments, values)
    return ok(
      rows.map((record) => ({ [idColumn]: record[idColumn] })),
      rows.length
    )
  }

  const deleteRelation = sql.match(
    /^DELETE FROM (podcast_artists|podcast_categories|podcast_platforms) WHERE (podcast_id|artist_uuid|category_uuid|platform_id) = \$1::uuid/
  )
  if (deleteRelation) {
    const [, table, column] = deleteRelation
    const value = String(values[0])
    if (table === "podcast_artists") {
      const before = state.podcastArtists.length
      state.podcastArtists = state.podcastArtists.filter(
        (link) => (link as unknown as Record<string, unknown>)[column] !== value
      )
      return ok([], before - state.podcastArtists.length)
    }
    if (table === "podcast_categories") {
      const before = state.podcastCategories.length
      state.podcastCategories = state.podcastCategories.filter(
        (link) => (link as unknown as Record<string, unknown>)[column] !== value
      )
      return ok([], before - state.podcastCategories.length)
    }
    const before = state.podcastPlatforms.length
    state.podcastPlatforms = state.podcastPlatforms.filter(
      (link) => (link as unknown as Record<string, unknown>)[column] !== value
    )
    return ok([], before - state.podcastPlatforms.length)
  }

  if (sql.startsWith("DELETE FROM admin_playlist_items WHERE")) {
    const value = String(values[0])
    const column = sql.includes("playlist_id") ? "playlist_id" : "podcast_id"
    const before = state.playlistItems.length
    state.playlistItems = state.playlistItems.filter(
      (item) => String(item[column]) !== value
    )
    return ok([], before - state.playlistItems.length)
  }

  if (sql === "DELETE FROM admin_audit_log") {
    const before = state.auditLog.length
    state.auditLog = []
    return ok([], before)
  }

  if (sql.startsWith("DELETE FROM admin_audit_log WHERE id = $1::bigint")) {
    const id = Number(values[0])
    const before = state.auditLog.length
    state.auditLog = state.auditLog.filter((entry) => entry.id !== id)
    return ok([], before - state.auditLog.length)
  }

  if (
    sql.startsWith("DELETE FROM admin_audit_log WHERE id = ANY($1::bigint[])")
  ) {
    const ids = (Array.isArray(values[0]) ? values[0] : []).map(Number)
    const before = state.auditLog.length
    state.auditLog = state.auditLog.filter((entry) => !ids.includes(entry.id))
    return ok([], before - state.auditLog.length)
  }

  const deleteRecord = sql.match(
    /^DELETE FROM (podcasts|playlists|artists|categories|platforms) WHERE (id|uuid) = \$1::uuid RETURNING/
  )
  if (deleteRecord) {
    const [, table, idColumn] = deleteRecord
    const value = String(values[0])
    const key =
      table === "podcasts" ||
      table === "playlists" ||
      table === "artists" ||
      table === "categories" ||
      table === "platforms"
        ? table
        : null
    if (!key) throw new Error(`Unhandled delete table: ${table}`)
    const rows = state[key] as unknown as Array<Record<string, unknown>>
    const removed = rows.filter((record) => String(record[idColumn]) === value)
    state[key] = rows.filter(
      (record) => String(record[idColumn]) !== value
    ) as unknown as never
    return ok(
      removed.map((record) => ({ [idColumn]: record[idColumn] })),
      removed.length
    )
  }

  throw new Error(`Unhandled fake query: ${sql}`)
}

export class FakeDatabase implements Queryable {
  state: FakeState
  session: SessionFixture | null
  hooks: FakeHooks
  stats: FakeStats = {
    connects: 0,
    begins: 0,
    commits: 0,
    rollbacks: 0,
    releases: 0,
  }
  log: QueryLogEntry[] = []

  constructor(options: FakeDatabaseOptions = {}) {
    this.state = options.state ?? createEmptyState()
    this.session = options.session ?? null
    this.hooks = options.hooks ?? {}
  }

  private execute(
    state: FakeState,
    rawSql: string,
    values: unknown[],
    inTransaction: boolean
  ): QueryResult {
    const sql = normalizeSql(rawSql)
    this.log.push({ sql, values, inTransaction })
    if (sql.includes("FROM app_sessions s")) {
      this.stats.begins += 0
      const row = this.session
      return {
        rows: row ? [{ ...row }] : [],
        rowCount: row ? 1 : 0,
      }
    }
    if (this.hooks.failWhen?.(sql, values)) {
      const error = new Error("injected_failure") as Error & { code?: string }
      if (sql.startsWith("DELETE FROM admin_audit_log")) error.code = "42501"
      throw error
    }
    const result = executeQuery(state, sql, values, this.session)
    if (this.hooks.rowCountWhen && result.rowCount !== null) {
      result.rowCount = this.hooks.rowCountWhen(sql, values, result.rowCount)
    }
    return result
  }

  async query<T = Row>(
    text: string,
    values: unknown[] = []
  ): Promise<{ rows: T[]; rowCount: number | null }> {
    const result = this.execute(this.state, text, values, false)
    return { rows: result.rows as T[], rowCount: result.rowCount }
  }

  async connect() {
    this.stats.connects += 1
    const pending = cloneState(this.state)
    let released = false
    return {
      query: async <T = Row>(
        text: string,
        values: unknown[] = []
      ): Promise<{ rows: T[]; rowCount: number | null }> => {
        const sql = normalizeSql(text)
        if (sql === "BEGIN") {
          this.stats.begins += 1
          this.log.push({ sql, values, inTransaction: true })
          return { rows: [] as T[], rowCount: null }
        }
        if (sql === "COMMIT") {
          this.stats.commits += 1
          this.log.push({ sql, values, inTransaction: true })
          Object.assign(this.state, cloneState(pending))
          return { rows: [] as T[], rowCount: null }
        }
        if (sql === "ROLLBACK") {
          this.stats.rollbacks += 1
          this.log.push({ sql, values, inTransaction: true })
          return { rows: [] as T[], rowCount: null }
        }
        const result = this.execute(pending, text, values, true)
        return { rows: result.rows as T[], rowCount: result.rowCount }
      },
      release: () => {
        if (released) return
        released = true
        this.stats.releases += 1
      },
    }
  }
}
