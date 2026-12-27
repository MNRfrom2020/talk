import type { Queryable } from "../../../auth/db"

export type Row = Record<string, unknown>

export interface PodcastRecord {
  id: string
  title: string
  cover_art: string
  cover_art_hint: string | null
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
  actor_user_id: unknown
  action: unknown
  target_table: unknown
  target_id: unknown
  before_summary: unknown
  after_summary: unknown
  request_id: unknown
}

export interface FakeState {
  podcasts: PodcastRecord[]
  artists: TaxonomyRecord[]
  categories: TaxonomyRecord[]
  playlists: PlaylistRecord[]
  podcastArtists: Array<{ podcast_id: string; artist_uuid: string }>
  podcastCategories: Array<{ podcast_id: string; category_uuid: string }>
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
    playlists: [],
    podcastArtists: [],
    podcastCategories: [],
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

  return { ...podcast, artists, categories }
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
  values: unknown[]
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
    state.auditLog.push({
      actor_user_id: values[0],
      action: values[1],
      target_table: values[2],
      target_id: values[3],
      before_summary: jsonSummary(values[4]),
      after_summary: jsonSummary(values[5]),
      request_id: values[6],
    })
    return ok([{ id: "audit" }], 1)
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
    /^SELECT count\(\*\)::int AS count FROM (artists|categories) ([ac])\b/
  )
  if (countTaxonomy) {
    const table = countTaxonomy[1] === "artists" ? "artists" : "categories"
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
    /^SELECT count\(\*\)::int AS count FROM (artists|categories) t\b/
  )
  if (countAdminTaxonomy) {
    const table = countAdminTaxonomy[1] === "artists" ? "artists" : "categories"
    return ok([{ count: state[table].length }], 1)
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

  const adminTaxonomy = sql.match(/FROM (artists|categories) t\b/)
  if (adminTaxonomy) {
    const table = adminTaxonomy[1] === "artists" ? "artists" : "categories"
    const links =
      table === "artists" ? state.podcastArtists : state.podcastCategories
    const linkKey = table === "artists" ? "artist_uuid" : "category_uuid"
    const detail = sql.includes("t.uuid = $1::uuid") && sql.includes("LIMIT 1")
    const rows = state[table]
      .filter((record) => !detail || record.uuid === String(values[0]))
      .map((record) => ({
        ...record,
        podcast_count: links.filter(
          (link) =>
            (link as unknown as Record<string, unknown>)[linkKey] ===
            record.uuid
        ).length,
      }))
    return ok(detail ? rows.slice(0, 1) : rows)
  }

  const publicArtists = /FROM artists a\b/.test(sql)
  const publicCategories = /FROM categories c\b/.test(sql)
  if (publicArtists || publicCategories) {
    const table = publicArtists ? "artists" : "categories"
    const alias = publicArtists ? "a" : "c"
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
      cover_art_hint: (values[3] as string | null) ?? null,
      audio_url: String(values[4]),
      audio_sources: (values[5] as string[]) ?? [],
      cover_art_sources: (values[6] as string[]) ?? [],
      duration: (values[7] as number | null) ?? null,
      created_at: String(values[8]),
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
    sql.startsWith("INSERT INTO categories")
  ) {
    const table = sql.startsWith("INSERT INTO artists")
      ? "artists"
      : "categories"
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
    /^UPDATE (podcasts|playlists|artists|categories) SET (.*?) WHERE (id|uuid) = \$(\d+)::uuid/
  )
  if (updateMatch) {
    const [, table, assignments, idColumn, idParam] = updateMatch
    const tableKey =
      table === "podcasts" ||
      table === "playlists" ||
      table === "artists" ||
      table === "categories"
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
    /^DELETE FROM (podcast_artists|podcast_categories) WHERE (podcast_id|artist_uuid|category_uuid) = \$1::uuid/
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
    const before = state.podcastCategories.length
    state.podcastCategories = state.podcastCategories.filter(
      (link) => (link as unknown as Record<string, unknown>)[column] !== value
    )
    return ok([], before - state.podcastCategories.length)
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

  const deleteRecord = sql.match(
    /^DELETE FROM (podcasts|playlists|artists|categories) WHERE (id|uuid) = \$1::uuid RETURNING/
  )
  if (deleteRecord) {
    const [, table, idColumn] = deleteRecord
    const value = String(values[0])
    const key =
      table === "podcasts" ||
      table === "playlists" ||
      table === "artists" ||
      table === "categories"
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
      throw new Error("injected_failure")
    }
    const result = executeQuery(state, sql, values)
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
