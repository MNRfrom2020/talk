import type { Queryable } from "../auth/db"
import { logAuthEvent, safeErrorCode } from "../auth/http"
import {
  ApiError,
  apiErrorResponse,
  decodePathSegments,
  jsonResponse,
  methodNotAllowed,
} from "./http"
import {
  type PublicPlaylist,
  type PublicPodcast,
  type PublicTaxonomy,
  mapPublicPlaylist,
  mapPublicPodcast,
  mapPublicTaxonomy,
} from "./mappers"
import {
  parseOptionalUuidParam,
  parsePagination,
  parseSearch,
  parseSort,
  parseStringParam,
  parseUuidCsvParam,
  resultCount,
} from "./query"
import { PUBLIC_PODCAST_SELECT_COLUMNS as PODCAST_SELECT_COLUMNS } from "./sql"
import { isUuid } from "./validation"

type Row = Record<string, unknown>

export const PUBLIC_DEFAULT_LIMIT = 200
export const PUBLIC_MAX_LIMIT = 2000

// Edge caching for anonymous catalogue reads only. Fresh data still reaches
// users without a manual refresh: browsers must revalidate, while the CDN can
// hold a short copy and serve stale data while it refreshes.
export const PUBLIC_CACHE_CONTROL =
  "public, s-maxage=60, stale-while-revalidate=300"

export interface PublicListResult<T> {
  items: T[]
  count: number
  paginated: boolean
}

function addParam(values: unknown[], value: unknown): string {
  values.push(value)
  return `$${values.length}`
}

function numericCount(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.max(0, Math.floor(value))
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return Math.max(0, Math.floor(parsed))
  }
  return 0
}

/**
 * Playlists holding at least one audio from each of the given platforms.
 *
 * Both date filters are spelled out in full so a future platform or playlist
 * never counts as owning anything.
 */
async function fetchPlatformPlaylistCounts(
  db: Queryable,
  platformIds: string[]
): Promise<Map<string, number>> {
  const counts = new Map<string, number>()
  if (platformIds.length === 0) return counts

  const result = await db.query<Row>(
    `
      SELECT
        pp.platform_id::text AS platform_id,
        count(DISTINCT api.playlist_id)::int AS playlist_count
      FROM podcast_platforms pp
      JOIN platforms pf ON pf.uuid = pp.platform_id
      JOIN admin_playlist_items api ON api.podcast_id = pp.podcast_id
      JOIN playlists pl ON pl.id = api.playlist_id
      WHERE pp.platform_id = ANY($1::uuid[])
        AND pf.created_at <= now()
        AND pl.created_at <= now()
      GROUP BY pp.platform_id
    `,
    [platformIds]
  )
  for (const row of result.rows) {
    const key = String(row.platform_id ?? "")
    if (!key) continue
    counts.set(key, numericCount(row.playlist_count))
  }
  return counts
}

/**
 * Playlists holding at least one audio from each of the given artists.
 *
 * Both date filters are spelled out in full so a future artist or playlist
 * never counts as owning anything.
 */
async function fetchArtistPlaylistCounts(
  db: Queryable,
  artistIds: string[]
): Promise<Map<string, number>> {
  const counts = new Map<string, number>()
  if (artistIds.length === 0) return counts

  const result = await db.query<Row>(
    `
      SELECT
        pa.artist_uuid::text AS artist_id,
        count(DISTINCT api.playlist_id)::int AS playlist_count
      FROM podcast_artists pa
      JOIN artists a ON a.uuid = pa.artist_uuid
      JOIN admin_playlist_items api ON api.podcast_id = pa.podcast_id
      JOIN playlists pl ON pl.id = api.playlist_id
      WHERE pa.artist_uuid = ANY($1::uuid[])
        AND a.created_at <= now()
        AND pl.created_at <= now()
      GROUP BY pa.artist_uuid
    `,
    [artistIds]
  )
  for (const row of result.rows) {
    const key = String(row.artist_id ?? "")
    if (!key) continue
    counts.set(key, numericCount(row.playlist_count))
  }
  return counts
}

function publicJsonResponse(
  request: Request,
  appOrigin: string,
  body: unknown,
  status = 200
): Response {
  return jsonResponse(request, appOrigin, body, status, {
    "Cache-Control": PUBLIC_CACHE_CONTROL,
  })
}

function listResponse<T>(
  request: Request,
  appOrigin: string,
  key: string,
  result: PublicListResult<T>
): Response {
  if (result.paginated) {
    return publicJsonResponse(
      request,
      appOrigin,
      { [key]: result.items, count: result.count },
      200
    )
  }
  return publicJsonResponse(request, appOrigin, result.items, 200)
}

function buildPublicPodcastWhere(url: URL, values: unknown[]): string[] {
  const clauses: string[] = ["p.created_at <= now()"]

  const search = parseSearch(url)
  if (search !== null) {
    // Escape LIKE metacharacters so user-typed %, _, \ are matched literally.
    const escapedSearch = search.replace(/[\\%_]/g, (char) => `\\${char}`)
    const pattern = addParam(values, `%${escapedSearch}%`)
    clauses.push(`(
      p.title ILIKE ${pattern} ESCAPE '\'
      OR EXISTS (
        SELECT 1
        FROM podcast_artists pa_search
        JOIN artists a_search ON a_search.uuid = pa_search.artist_uuid
        WHERE pa_search.podcast_id = p.id
          AND a_search.created_at <= now()
          AND a_search.name ILIKE ${pattern} ESCAPE '\'
      )
      OR EXISTS (
        SELECT 1
        FROM podcast_categories pc_search
        JOIN categories c_search ON c_search.uuid = pc_search.category_uuid
        WHERE pc_search.podcast_id = p.id
          AND c_search.created_at <= now()
          AND c_search.name ILIKE ${pattern} ESCAPE '\'
      )
      OR EXISTS (
        SELECT 1
        FROM podcast_platforms pp_search
        JOIN platforms pf_search ON pf_search.uuid = pp_search.platform_id
        WHERE pp_search.podcast_id = p.id
          AND pf_search.created_at <= now()
          AND pf_search.name ILIKE ${pattern} ESCAPE '\'
      )
    )`)
  }

  const categoryName = parseStringParam(url, "category")
  if (categoryName !== null) {
    const param = addParam(values, categoryName)
    clauses.push(`EXISTS (
      SELECT 1
      FROM podcast_categories pc_filter
      JOIN categories c_filter ON c_filter.uuid = pc_filter.category_uuid
      WHERE pc_filter.podcast_id = p.id
        AND c_filter.created_at <= now()
        AND c_filter.name = ${param}
    )`)
  }

  const categoryId = parseOptionalUuidParam(url, "category_id")
  if (categoryId !== null) {
    const param = addParam(values, categoryId)
    clauses.push(`EXISTS (
      SELECT 1
      FROM podcast_categories pc_filter_id
      JOIN categories c_filter_id ON c_filter_id.uuid = pc_filter_id.category_uuid
      WHERE pc_filter_id.podcast_id = p.id
        AND pc_filter_id.category_uuid = ${param}::uuid
        AND c_filter_id.created_at <= now()
    )`)
  }

  const artistName = parseStringParam(url, "artist")
  if (artistName !== null) {
    const param = addParam(values, artistName)
    clauses.push(`EXISTS (
      SELECT 1
      FROM podcast_artists pa_filter
      JOIN artists a_filter ON a_filter.uuid = pa_filter.artist_uuid
      WHERE pa_filter.podcast_id = p.id
        AND a_filter.created_at <= now()
        AND a_filter.name = ${param}
    )`)
  }

  const artistId = parseOptionalUuidParam(url, "artist_id")
  if (artistId !== null) {
    const param = addParam(values, artistId)
    clauses.push(`EXISTS (
      SELECT 1
      FROM podcast_artists pa_filter_id
      JOIN artists a_filter_id ON a_filter_id.uuid = pa_filter_id.artist_uuid
      WHERE pa_filter_id.podcast_id = p.id
        AND pa_filter_id.artist_uuid = ${param}::uuid
        AND a_filter_id.created_at <= now()
    )`)
  }

  const playlistId = parseOptionalUuidParam(url, "playlist_id")
  if (playlistId !== null) {
    const param = addParam(values, playlistId)
    clauses.push(`EXISTS (
      SELECT 1
      FROM admin_playlist_items api_filter
      JOIN playlists pl_filter ON pl_filter.id = api_filter.playlist_id
      WHERE api_filter.playlist_id = ${param}::uuid
        AND api_filter.podcast_id = p.id
        AND pl_filter.created_at <= now()
    )`)
  }

  const podcastIds = parseUuidCsvParam(url, "podcast_ids")
  if (podcastIds !== null && podcastIds.length > 0) {
    const param = addParam(values, podcastIds)
    clauses.push(`p.id = ANY(${param}::uuid[])`)
  }

  return clauses
}

export async function listPublicPodcasts(
  db: Queryable,
  url: URL
): Promise<PublicListResult<PublicPodcast>> {
  const pagination = parsePagination(
    url,
    PUBLIC_DEFAULT_LIMIT,
    PUBLIC_MAX_LIMIT
  )
  const orderBy = parseSort(url, {
    created_at: "p.created_at",
    title: "p.title",
    duration: "p.duration",
  })
  const whereValues: unknown[] = []
  const clauses = buildPublicPodcastWhere(url, whereValues)
  const whereSql = clauses.join(" AND ")

  const orderDirection = orderBy.endsWith(" ASC") ? "ASC" : "DESC"

  // Search ranking: exact title match first, then title prefix match, then
  // remaining matches; fall back to the configured sort as tie-breaker.
  let orderSql = `${orderBy}, p.id ${orderDirection}`
  const search = parseSearch(url)
  if (search !== null) {
    const escapedSearch = search.replace(/[\\%_]/g, (char) => `\\${char}`)
    const exactParam = addParam(whereValues, search)
    const prefixParam = addParam(whereValues, `${escapedSearch}%`)
    orderSql = `
      CASE
        WHEN LOWER(p.title) = LOWER(${exactParam}) THEN 0
        WHEN p.title ILIKE ${prefixParam} ESCAPE '\' THEN 1
        ELSE 2
      END,
      ${orderBy}, p.id ${orderDirection}`
  }

  const listValues = [...whereValues]
  const limitParam = addParam(listValues, pagination.limit)
  const offsetParam = addParam(listValues, pagination.offset)

  const result = await db.query<Row>(
    `
      SELECT ${PODCAST_SELECT_COLUMNS}
      FROM podcasts p
      WHERE ${whereSql}
      ORDER BY ${orderSql}
      LIMIT ${limitParam} OFFSET ${offsetParam}
    `,
    listValues
  )
  const items = result.rows.map(mapPublicPodcast)

  let count = items.length
  if (pagination.paginated) {
    const countResult = await db.query<Row>(
      `
        SELECT count(*)::int AS count
        FROM podcasts p
        WHERE ${whereSql}
      `,
      whereValues
    )
    count = resultCount(countResult.rows, items.length)
  }

  return { items, count, paginated: pagination.paginated }
}

export async function getPublicPodcast(
  db: Queryable,
  id: string
): Promise<PublicPodcast | null> {
  const result = await db.query<Row>(
    `
      SELECT ${PODCAST_SELECT_COLUMNS}
      FROM podcasts p
      WHERE p.id = $1::uuid
        AND p.created_at <= now()
      LIMIT 1
    `,
    [id]
  )
  const row = result.rows[0]
  return row ? mapPublicPodcast(row) : null
}

export async function listPublicArtists(
  db: Queryable,
  url: URL
): Promise<PublicListResult<PublicTaxonomy>> {
  const pagination = parsePagination(
    url,
    PUBLIC_DEFAULT_LIMIT,
    PUBLIC_MAX_LIMIT
  )
  const rowsResult = await db.query<Row>(
    `
      SELECT
        a.uuid::text AS uuid,
        a.name,
        a.description,
        a.image_url,
        a.created_at
      FROM artists a
      WHERE a.created_at <= now()
      ORDER BY a.name ASC, a.uuid ASC
      LIMIT $1 OFFSET $2
    `,
    [pagination.limit, pagination.offset]
  )
  const rows = rowsResult.rows
  const podcastsByArtist = new Map<string, PublicPodcast[]>()
  const artistIds = rows
    .map((row) =>
      typeof row.uuid === "string" ? row.uuid : String(row.uuid ?? "")
    )
    .filter(Boolean)

  if (artistIds.length > 0) {
    const podcastResult = await db.query<Row>(
      `
        SELECT
          pa.artist_uuid::text AS relation_uuid,
          pa.artist_uuid::text AS artist_uuid,
          ${PODCAST_SELECT_COLUMNS}
        FROM podcast_artists pa
        JOIN podcasts p ON p.id = pa.podcast_id
        JOIN artists a ON a.uuid = pa.artist_uuid
        WHERE pa.artist_uuid = ANY($1::uuid[])
          AND p.created_at <= now()
          AND a.created_at <= now()
        ORDER BY p.created_at DESC, p.id DESC
      `,
      [artistIds]
    )
    for (const row of podcastResult.rows) {
      const key = String(row.relation_uuid ?? row.artist_uuid ?? "")
      if (!key) continue
      const list = podcastsByArtist.get(key)
      const podcast = mapPublicPodcast(row)
      if (list) {
        list.push(podcast)
      } else {
        podcastsByArtist.set(key, [podcast])
      }
    }
  }

  const playlistCounts = await fetchArtistPlaylistCounts(db, artistIds)

  const items = rows.map((row) => {
    const base = mapPublicTaxonomy(
      row,
      podcastsByArtist.get(String(row.uuid ?? "")) ?? []
    )
    return {
      ...base,
      playlist_count: playlistCounts.get(String(row.uuid ?? "")) ?? 0,
    }
  })

  let count = items.length
  if (pagination.paginated) {
    const countResult = await db.query<Row>(
      "SELECT count(*)::int AS count FROM artists a WHERE a.created_at <= now()"
    )
    count = resultCount(countResult.rows, items.length)
  }
  return { items, count, paginated: pagination.paginated }
}

export async function getPublicArtist(
  db: Queryable,
  uuid: string
): Promise<PublicTaxonomy | null> {
  const artistResult = await db.query<Row>(
    `
      SELECT
        a.uuid::text AS uuid,
        a.name,
        a.description,
        a.image_url,
        a.created_at
      FROM artists a
      WHERE a.uuid = $1::uuid
        AND a.created_at <= now()
      LIMIT 1
    `,
    [uuid]
  )
  const row = artistResult.rows[0]
  if (!row) return null

  const podcastResult = await db.query<Row>(
    `
      SELECT ${PODCAST_SELECT_COLUMNS}
      FROM podcast_artists pa
      JOIN podcasts p ON p.id = pa.podcast_id
      JOIN artists a ON a.uuid = pa.artist_uuid
      WHERE pa.artist_uuid = $1::uuid
        AND p.created_at <= now()
        AND a.created_at <= now()
      ORDER BY p.created_at DESC, p.id DESC
    `,
    [uuid]
  )
  const playlistCounts = await fetchArtistPlaylistCounts(db, [uuid])
  const base = mapPublicTaxonomy(row, podcastResult.rows.map(mapPublicPodcast))
  return { ...base, playlist_count: playlistCounts.get(uuid) ?? 0 }
}

export async function listPublicCategories(
  db: Queryable,
  url: URL
): Promise<PublicListResult<PublicTaxonomy>> {
  const pagination = parsePagination(
    url,
    PUBLIC_DEFAULT_LIMIT,
    PUBLIC_MAX_LIMIT
  )
  const rowsResult = await db.query<Row>(
    `
      SELECT
        c.uuid::text AS uuid,
        c.name,
        c.description,
        c.image_url,
        c.created_at
      FROM categories c
      WHERE c.created_at <= now()
      ORDER BY c.name ASC, c.uuid ASC
      LIMIT $1 OFFSET $2
    `,
    [pagination.limit, pagination.offset]
  )
  const rows = rowsResult.rows
  const podcastsByCategory = new Map<string, PublicPodcast[]>()
  const categoryIds = rows
    .map((row) =>
      typeof row.uuid === "string" ? row.uuid : String(row.uuid ?? "")
    )
    .filter(Boolean)

  if (categoryIds.length > 0) {
    const podcastResult = await db.query<Row>(
      `
        SELECT
          pc.category_uuid::text AS relation_uuid,
          pc.category_uuid::text AS category_uuid,
          ${PODCAST_SELECT_COLUMNS}
        FROM podcast_categories pc
        JOIN podcasts p ON p.id = pc.podcast_id
        JOIN categories c ON c.uuid = pc.category_uuid
        WHERE pc.category_uuid = ANY($1::uuid[])
          AND p.created_at <= now()
          AND c.created_at <= now()
        ORDER BY p.created_at DESC, p.id DESC
      `,
      [categoryIds]
    )
    for (const row of podcastResult.rows) {
      const key = String(row.relation_uuid ?? row.category_uuid ?? "")
      if (!key) continue
      const list = podcastsByCategory.get(key)
      const podcast = mapPublicPodcast(row)
      if (list) {
        list.push(podcast)
      } else {
        podcastsByCategory.set(key, [podcast])
      }
    }
  }

  const items = rows.map((row) =>
    mapPublicTaxonomy(row, podcastsByCategory.get(String(row.uuid ?? "")) ?? [])
  )

  let count = items.length
  if (pagination.paginated) {
    const countResult = await db.query<Row>(
      "SELECT count(*)::int AS count FROM categories c WHERE c.created_at <= now()"
    )
    count = resultCount(countResult.rows, items.length)
  }
  return { items, count, paginated: pagination.paginated }
}

export async function getPublicCategory(
  db: Queryable,
  uuid: string
): Promise<PublicTaxonomy | null> {
  const categoryResult = await db.query<Row>(
    `
      SELECT
        c.uuid::text AS uuid,
        c.name,
        c.description,
        c.image_url,
        c.created_at
      FROM categories c
      WHERE c.uuid = $1::uuid
        AND c.created_at <= now()
      LIMIT 1
    `,
    [uuid]
  )
  const row = categoryResult.rows[0]
  if (!row) return null

  const podcastResult = await db.query<Row>(
    `
      SELECT ${PODCAST_SELECT_COLUMNS}
      FROM podcast_categories pc
      JOIN podcasts p ON p.id = pc.podcast_id
      JOIN categories c ON c.uuid = pc.category_uuid
      WHERE pc.category_uuid = $1::uuid
        AND p.created_at <= now()
        AND c.created_at <= now()
      ORDER BY p.created_at DESC, p.id DESC
    `,
    [uuid]
  )
  return mapPublicTaxonomy(row, podcastResult.rows.map(mapPublicPodcast))
}

export async function listPublicPlatforms(
  db: Queryable,
  url: URL
): Promise<PublicListResult<PublicTaxonomy>> {
  const pagination = parsePagination(
    url,
    PUBLIC_DEFAULT_LIMIT,
    PUBLIC_MAX_LIMIT
  )
  const rowsResult = await db.query<Row>(
    `
      SELECT
        pf.uuid::text AS uuid,
        pf.name,
        pf.description,
        pf.image_url,
        pf.created_at
      FROM platforms pf
      WHERE pf.created_at <= now()
      ORDER BY pf.name ASC, pf.uuid ASC
      LIMIT $1 OFFSET $2
    `,
    [pagination.limit, pagination.offset]
  )
  const rows = rowsResult.rows
  const podcastsByPlatform = new Map<string, PublicPodcast[]>()
  const platformIds = rows
    .map((row) =>
      typeof row.uuid === "string" ? row.uuid : String(row.uuid ?? "")
    )
    .filter(Boolean)

  if (platformIds.length > 0) {
    const podcastResult = await db.query<Row>(
      `
        SELECT
          pp.platform_id::text AS relation_uuid,
          pp.platform_id::text AS platform_id,
          ${PODCAST_SELECT_COLUMNS}
        FROM podcast_platforms pp
        JOIN podcasts p ON p.id = pp.podcast_id
        JOIN platforms pf ON pf.uuid = pp.platform_id
        WHERE pp.platform_id = ANY($1::uuid[])
          AND p.created_at <= now()
          AND pf.created_at <= now()
        ORDER BY p.created_at DESC, p.id DESC
      `,
      [platformIds]
    )
    for (const row of podcastResult.rows) {
      const key = String(row.relation_uuid ?? row.platform_id ?? "")
      if (!key) continue
      const list = podcastsByPlatform.get(key)
      const podcast = mapPublicPodcast(row)
      if (list) {
        list.push(podcast)
      } else {
        podcastsByPlatform.set(key, [podcast])
      }
    }
  }

  const playlistCounts = await fetchPlatformPlaylistCounts(db, platformIds)

  const items = rows.map((row) => {
    const base = mapPublicTaxonomy(
      row,
      podcastsByPlatform.get(String(row.uuid ?? "")) ?? []
    )
    return {
      ...base,
      playlist_count: playlistCounts.get(String(row.uuid ?? "")) ?? 0,
    }
  })

  let count = items.length
  if (pagination.paginated) {
    const countResult = await db.query<Row>(
      "SELECT count(*)::int AS count FROM platforms pf WHERE pf.created_at <= now()"
    )
    count = resultCount(countResult.rows, items.length)
  }
  return { items, count, paginated: pagination.paginated }
}

export async function getPublicPlatform(
  db: Queryable,
  uuid: string
): Promise<PublicTaxonomy | null> {
  const platformResult = await db.query<Row>(
    `
      SELECT
        pf.uuid::text AS uuid,
        pf.name,
        pf.description,
        pf.image_url,
        pf.created_at
      FROM platforms pf
      WHERE pf.uuid = $1::uuid
        AND pf.created_at <= now()
      LIMIT 1
    `,
    [uuid]
  )
  const row = platformResult.rows[0]
  if (!row) return null

  const podcastResult = await db.query<Row>(
    `
      SELECT ${PODCAST_SELECT_COLUMNS}
      FROM podcast_platforms pp
      JOIN podcasts p ON p.id = pp.podcast_id
      JOIN platforms pf ON pf.uuid = pp.platform_id
      WHERE pp.platform_id = $1::uuid
        AND p.created_at <= now()
        AND pf.created_at <= now()
      ORDER BY p.created_at DESC, p.id DESC
    `,
    [uuid]
  )
  const playlistCounts = await fetchPlatformPlaylistCounts(db, [uuid])
  const base = mapPublicTaxonomy(row, podcastResult.rows.map(mapPublicPodcast))
  return { ...base, playlist_count: playlistCounts.get(uuid) ?? 0 }
}

export async function listPublicPlaylists(
  db: Queryable,
  url: URL
): Promise<PublicListResult<PublicPlaylist>> {
  const pagination = parsePagination(
    url,
    PUBLIC_DEFAULT_LIMIT,
    PUBLIC_MAX_LIMIT
  )
  const rowsResult = await db.query<Row>(
    `
      SELECT
        pl.id::text AS id,
        pl.name,
        pl.description,
        pl.cover_art,
        pl.created_at
      FROM playlists pl
      WHERE pl.created_at <= now()
      ORDER BY pl.created_at DESC, pl.id DESC
      LIMIT $1 OFFSET $2
    `,
    [pagination.limit, pagination.offset]
  )
  const rows = rowsResult.rows
  const podcastsByPlaylist = new Map<string, PublicPodcast[]>()
  const playlistIds = rows
    .map((row) => (typeof row.id === "string" ? row.id : String(row.id ?? "")))
    .filter(Boolean)

  if (playlistIds.length > 0) {
    const itemResult = await db.query<Row>(
      `
        SELECT
          api.playlist_id::text AS relation_uuid,
          api.playlist_id::text AS playlist_id,
          api.sort_order,
          ${PODCAST_SELECT_COLUMNS}
        FROM admin_playlist_items api
        JOIN playlists pl ON pl.id = api.playlist_id
        JOIN podcasts p ON p.id = api.podcast_id
        WHERE api.playlist_id = ANY($1::uuid[])
          AND pl.created_at <= now()
          AND p.created_at <= now()
        ORDER BY api.playlist_id ASC, api.sort_order ASC, api.id ASC
      `,
      [playlistIds]
    )
    for (const row of itemResult.rows) {
      const key = String(row.relation_uuid ?? row.playlist_id ?? "")
      if (!key) continue
      const list = podcastsByPlaylist.get(key)
      const podcast = mapPublicPodcast(row)
      if (list) {
        list.push(podcast)
      } else {
        podcastsByPlaylist.set(key, [podcast])
      }
    }
  }

  const items = rows.map((row) =>
    mapPublicPlaylist(row, podcastsByPlaylist.get(String(row.id ?? "")) ?? [])
  )

  let count = items.length
  if (pagination.paginated) {
    const countResult = await db.query<Row>(
      "SELECT count(*)::int AS count FROM playlists pl WHERE pl.created_at <= now()"
    )
    count = resultCount(countResult.rows, items.length)
  }
  return { items, count, paginated: pagination.paginated }
}

export async function getPublicPlaylist(
  db: Queryable,
  id: string
): Promise<PublicPlaylist | null> {
  const playlistResult = await db.query<Row>(
    `
      SELECT
        pl.id::text AS id,

        pl.name,
        pl.description,
        pl.cover_art,
        pl.created_at
      FROM playlists pl
      WHERE pl.id = $1::uuid
        AND pl.created_at <= now()
      LIMIT 1
    `,
    [id]
  )
  const row = playlistResult.rows[0]
  if (!row) return null

  const itemResult = await db.query<Row>(
    `
      SELECT
        api.sort_order,
        ${PODCAST_SELECT_COLUMNS}
      FROM admin_playlist_items api
      JOIN playlists pl ON pl.id = api.playlist_id
      JOIN podcasts p ON p.id = api.podcast_id
      WHERE api.playlist_id = $1::uuid
        AND pl.created_at <= now()
        AND p.created_at <= now()
      ORDER BY api.sort_order ASC, api.id ASC
    `,
    [id]
  )
  return mapPublicPlaylist(row, itemResult.rows.map(mapPublicPodcast))
}


export async function listPublicPlatformArtists(
  db: Queryable,
  platformId: string
): Promise<PublicListResult<PublicTaxonomy>> {
  const result = await db.query<Row>(
    `SELECT
      a.uuid::text AS uuid,
      a.name,
      a.description,
      a.image_url,
      a.created_at,
      count(DISTINCT pa.podcast_id)::int AS podcast_count
    FROM artists a
    JOIN podcast_artists pa ON pa.artist_uuid = a.uuid
    JOIN podcasts p ON p.id = pa.podcast_id
    WHERE p.created_at <= now()
      AND EXISTS (
        SELECT 1
        FROM podcast_platforms pp
        WHERE pp.podcast_id = p.id
          AND pp.platform_id = $1::uuid
      )
    GROUP BY a.uuid, a.name, a.description, a.image_url, a.created_at
    ORDER BY a.name ASC, a.uuid ASC
    `,
    [platformId]
  )
  const rows = result.rows
  const podcastsByArtist = new Map<string, PublicPodcast[]>()
  const artistIds = rows
    .map((row) => typeof row.uuid === "string" ? row.uuid : String(row.uuid ?? ""))
    .filter(Boolean)

  if (artistIds.length > 0) {
    const podcastResult = await db.query<Row>(
      `SELECT
        pa.artist_uuid::text AS relation_uuid,
        pa.artist_uuid::text AS artist_uuid,
        ${PODCAST_SELECT_COLUMNS}
      FROM podcast_artists pa
      JOIN podcasts p ON p.id = pa.podcast_id
      WHERE pa.artist_uuid = ANY($1::uuid[])
        AND p.created_at <= now()
      ORDER BY p.created_at DESC, p.id DESC
      `,
      [artistIds]
    )
    for (const row of podcastResult.rows) {
      const key = String(row.relation_uuid ?? row.artist_uuid ?? "")
      if (!key) continue
      const list = podcastsByArtist.get(key)
      const podcast = mapPublicPodcast(row)
      if (list) {
        list.push(podcast)
      } else {
        podcastsByArtist.set(key, [podcast])
      }
    }
  }

  const items = rows.map((row) =>
    mapPublicTaxonomy(row, podcastsByArtist.get(String(row.uuid ?? "")) ?? [])
  )

  let count = items.length
  return { items, count, paginated: false }
}


/**
 * Audios linked to a platform, newest first, paginated.
 */
export async function listPublicPlatformPodcasts(
  db: Queryable,
  platformId: string,
  url: URL
): Promise<PublicListResult<PublicPodcast>> {
  const pagination = parsePagination(url, PUBLIC_DEFAULT_LIMIT, PUBLIC_MAX_LIMIT)

  const rowsResult = await db.query<Row>(
    `
      SELECT ${PODCAST_SELECT_COLUMNS}
      FROM podcast_platforms pp
      JOIN podcasts p ON p.id = pp.podcast_id
      JOIN platforms pf ON pf.uuid = pp.platform_id
      WHERE pp.platform_id = $1::uuid
        AND p.created_at <= now()
        AND pf.created_at <= now()
      ORDER BY p.created_at DESC, p.id DESC
      LIMIT $2 OFFSET $3
    `,
    [platformId, pagination.limit, pagination.offset]
  )
  const items = rowsResult.rows.map(mapPublicPodcast)

  let count = items.length
  if (pagination.paginated) {
    const countResult = await db.query<Row>(
      `
        SELECT count(*)::int AS count
        FROM podcast_platforms pp
        JOIN podcasts p ON p.id = pp.podcast_id
        JOIN platforms pf ON pf.uuid = pp.platform_id
        WHERE pp.platform_id = $1::uuid
          AND p.created_at <= now()
          AND pf.created_at <= now()
      `,
      [platformId]
    )
    count = resultCount(countResult.rows, items.length)
  }
  return { items, count, paginated: pagination.paginated }
}

/**
 * Categories holding at least one audio from the platform, with only the
 * platform's audios embedded so `podcast_count` reflects this platform.
 */
export async function listPublicPlatformCategories(
  db: Queryable,
  platformId: string
): Promise<PublicListResult<PublicTaxonomy>> {
  const result = await db.query<Row>(
    `SELECT
      c.uuid::text AS uuid,
      c.name,
      c.description,
      c.image_url,
      c.created_at
    FROM categories c
    JOIN podcast_categories pc ON pc.category_uuid = c.uuid
    JOIN podcasts p ON p.id = pc.podcast_id
    WHERE c.created_at <= now()
      AND p.created_at <= now()
      AND EXISTS (
        SELECT 1
        FROM podcast_platforms pp
        WHERE pp.podcast_id = p.id
          AND pp.platform_id = $1::uuid
      )
    GROUP BY c.uuid, c.name, c.description, c.image_url, c.created_at
    ORDER BY c.name ASC, c.uuid ASC
    `,
    [platformId]
  )
  const rows = result.rows
  const podcastsByCategory = new Map<string, PublicPodcast[]>()
  const categoryIds = rows
    .map((row) =>
      typeof row.uuid === "string" ? row.uuid : String(row.uuid ?? "")
    )
    .filter(Boolean)

  if (categoryIds.length > 0) {
    const podcastResult = await db.query<Row>(
      `SELECT
        pc.category_uuid::text AS relation_uuid,
        pc.category_uuid::text AS category_uuid,
        ${PODCAST_SELECT_COLUMNS}
      FROM podcast_categories pc
      JOIN podcasts p ON p.id = pc.podcast_id
      JOIN categories c ON c.uuid = pc.category_uuid
      WHERE pc.category_uuid = ANY($1::uuid[])
        AND p.created_at <= now()
        AND c.created_at <= now()
        AND EXISTS (
          SELECT 1
          FROM podcast_platforms pp
          WHERE pp.podcast_id = p.id
            AND pp.platform_id = $2::uuid
        )
      ORDER BY p.created_at DESC, p.id DESC
      `,
      [categoryIds, platformId]
    )
    for (const row of podcastResult.rows) {
      const key = String(row.relation_uuid ?? row.category_uuid ?? "")
      if (!key) continue
      const list = podcastsByCategory.get(key)
      const podcast = mapPublicPodcast(row)
      if (list) {
        list.push(podcast)
      } else {
        podcastsByCategory.set(key, [podcast])
      }
    }
  }

  const items = rows.map((row) =>
    mapPublicTaxonomy(row, podcastsByCategory.get(String(row.uuid ?? "")) ?? [])
  )
  return { items, count: items.length, paginated: false }
}

/**
 * Playlists related to a platform.
 *
 * `mode=any` keeps playlists with at least one audio from the platform; the
 * default (and `mode=exclusive`) keeps only playlists whose every audio comes
 * from it. Playlists with no audio at all are dropped either way, and
 * `include_items=false` skips embedding the playlist's audios.
 */
export async function listPublicPlatformPlaylists(
  db: Queryable,
  platformId: string,
  url: URL
): Promise<PublicListResult<PublicPlaylist>> {
  const pagination = parsePagination(url, PUBLIC_DEFAULT_LIMIT, PUBLIC_MAX_LIMIT)
  const exclusive = parseStringParam(url, "mode") !== "any"
  const includeItems = parseStringParam(url, "include_items") !== "false"

  const platformClause = exclusive
    ? `
        AND NOT EXISTS (
          SELECT 1
          FROM admin_playlist_items api_other
          JOIN podcasts p_other ON p_other.id = api_other.podcast_id
          WHERE api_other.playlist_id = pl.id
            AND p_other.created_at <= now()
            AND NOT EXISTS (
              SELECT 1
              FROM podcast_platforms pp_other
              WHERE pp_other.podcast_id = api_other.podcast_id
                AND pp_other.platform_id = $1::uuid
            )
        )`
    : `
        AND EXISTS (
          SELECT 1
          FROM podcast_platforms pp
          WHERE pp.podcast_id = api.podcast_id
            AND pp.platform_id = $1::uuid
        )`

  const baseQuery = `
      SELECT
        pl.id::text AS id,
        pl.name,
        pl.description,
        pl.cover_art,
        pl.created_at,
        count(DISTINCT api.podcast_id)::int AS audio_count
      FROM playlists pl
      JOIN admin_playlist_items api ON api.playlist_id = pl.id
      JOIN podcasts p ON p.id = api.podcast_id
      WHERE pl.created_at <= now()
        AND p.created_at <= now()${platformClause}
      GROUP BY pl.id, pl.name, pl.description, pl.cover_art, pl.created_at
      HAVING count(DISTINCT api.podcast_id) > 0`

  const rowsResult = await db.query<Row>(
    `${baseQuery}
      ORDER BY pl.created_at DESC, pl.id DESC
      LIMIT $2 OFFSET $3`,
    [platformId, pagination.limit, pagination.offset]
  )
  const rows = rowsResult.rows

  let count = rows.length
  if (pagination.paginated) {
    const countResult = await db.query<Row>(
      `SELECT count(*)::int AS count FROM (${baseQuery}) AS platform_playlists`,
      [platformId]
    )
    count = resultCount(countResult.rows, rows.length)
  }

  const podcastsByPlaylist = new Map<string, PublicPodcast[]>()
  if (includeItems) {
    const playlistIds = rows
      .map((row) => (typeof row.id === "string" ? row.id : String(row.id ?? "")))
      .filter(Boolean)

    if (playlistIds.length > 0) {
      const itemResult = await db.query<Row>(
        `
          SELECT
            api.playlist_id::text AS relation_uuid,
            api.playlist_id::text AS playlist_id,
            api.sort_order,
            ${PODCAST_SELECT_COLUMNS}
          FROM admin_playlist_items api
          JOIN playlists pl ON pl.id = api.playlist_id
          JOIN podcasts p ON p.id = api.podcast_id
          WHERE api.playlist_id = ANY($1::uuid[])
            AND pl.created_at <= now()
            AND p.created_at <= now()
          ORDER BY api.playlist_id ASC, api.sort_order ASC, api.id ASC
        `,
        [playlistIds]
      )
      for (const row of itemResult.rows) {
        const key = String(row.relation_uuid ?? row.playlist_id ?? "")
        if (!key) continue
        const list = podcastsByPlaylist.get(key)
        const podcast = mapPublicPodcast(row)
        if (list) {
          list.push(podcast)
        } else {
          podcastsByPlaylist.set(key, [podcast])
        }
      }
    }
  }

  const items = rows.map((row) =>
    mapPublicPlaylist(row, podcastsByPlaylist.get(String(row.id ?? "")) ?? [])
  )
  return { items, count, paginated: pagination.paginated }
}

/**
 * Audios linked to an artist, newest first, paginated.
 */
export async function listPublicArtistPodcasts(
  db: Queryable,
  artistId: string,
  url: URL
): Promise<PublicListResult<PublicPodcast>> {
  const pagination = parsePagination(url, PUBLIC_DEFAULT_LIMIT, PUBLIC_MAX_LIMIT)

  const rowsResult = await db.query<Row>(
    `
      SELECT ${PODCAST_SELECT_COLUMNS}
      FROM podcast_artists pa
      JOIN podcasts p ON p.id = pa.podcast_id
      JOIN artists a ON a.uuid = pa.artist_uuid
      WHERE pa.artist_uuid = $1::uuid
        AND p.created_at <= now()
        AND a.created_at <= now()
      ORDER BY p.created_at DESC, p.id DESC
      LIMIT $2 OFFSET $3
    `,
    [artistId, pagination.limit, pagination.offset]
  )
  const items = rowsResult.rows.map(mapPublicPodcast)

  let count = items.length
  if (pagination.paginated) {
    const countResult = await db.query<Row>(
      `
        SELECT count(*)::int AS count
        FROM podcast_artists pa
        JOIN podcasts p ON p.id = pa.podcast_id
        JOIN artists a ON a.uuid = pa.artist_uuid
        WHERE pa.artist_uuid = $1::uuid
          AND p.created_at <= now()
          AND a.created_at <= now()
      `,
      [artistId]
    )
    count = resultCount(countResult.rows, items.length)
  }
  return { items, count, paginated: pagination.paginated }
}

/**
 * Categories holding at least one audio from the artist, with only the
 * artist's audios embedded so `podcast_count` reflects this artist.
 */
export async function listPublicArtistCategories(
  db: Queryable,
  artistId: string
): Promise<PublicListResult<PublicTaxonomy>> {
  const result = await db.query<Row>(
    `SELECT
      c.uuid::text AS uuid,
      c.name,
      c.description,
      c.image_url,
      c.created_at
    FROM categories c
    JOIN podcast_categories pc ON pc.category_uuid = c.uuid
    JOIN podcasts p ON p.id = pc.podcast_id
    WHERE c.created_at <= now()
      AND p.created_at <= now()
      AND EXISTS (
        SELECT 1
        FROM podcast_artists pa
        WHERE pa.podcast_id = p.id
          AND pa.artist_uuid = $1::uuid
      )
    GROUP BY c.uuid, c.name, c.description, c.image_url, c.created_at
    ORDER BY c.name ASC, c.uuid ASC
    `,
    [artistId]
  )
  const rows = result.rows
  const podcastsByCategory = new Map<string, PublicPodcast[]>()
  const categoryIds = rows
    .map((row) =>
      typeof row.uuid === "string" ? row.uuid : String(row.uuid ?? "")
    )
    .filter(Boolean)

  if (categoryIds.length > 0) {
    const podcastResult = await db.query<Row>(
      `SELECT
        pc.category_uuid::text AS relation_uuid,
        pc.category_uuid::text AS category_uuid,
        ${PODCAST_SELECT_COLUMNS}
      FROM podcast_categories pc
      JOIN podcasts p ON p.id = pc.podcast_id
      JOIN categories c ON c.uuid = pc.category_uuid
      WHERE pc.category_uuid = ANY($1::uuid[])
        AND p.created_at <= now()
        AND c.created_at <= now()
        AND EXISTS (
          SELECT 1
          FROM podcast_artists pa
          WHERE pa.podcast_id = p.id
            AND pa.artist_uuid = $2::uuid
        )
      ORDER BY p.created_at DESC, p.id DESC
      `,
      [categoryIds, artistId]
    )
    for (const row of podcastResult.rows) {
      const key = String(row.relation_uuid ?? row.category_uuid ?? "")
      if (!key) continue
      const list = podcastsByCategory.get(key)
      const podcast = mapPublicPodcast(row)
      if (list) {
        list.push(podcast)
      } else {
        podcastsByCategory.set(key, [podcast])
      }
    }
  }

  const items = rows.map((row) =>
    mapPublicTaxonomy(row, podcastsByCategory.get(String(row.uuid ?? "")) ?? [])
  )
  return { items, count: items.length, paginated: false }
}

export async function listPublicArtistPlatforms(
  db: Queryable,
  artistId: string
): Promise<PublicListResult<PublicTaxonomy>> {
  const result = await db.query<Row>(
    `SELECT
      pf.uuid::text AS uuid,
      pf.name,
      pf.description,
      pf.image_url,
      pf.created_at,
      count(DISTINCT pp.podcast_id)::int AS podcast_count
    FROM platforms pf
    JOIN podcast_platforms pp ON pp.platform_id = pf.uuid
    JOIN podcasts p ON p.id = pp.podcast_id
    WHERE p.created_at <= now()
      AND EXISTS (
        SELECT 1
        FROM podcast_artists pa
        WHERE pa.podcast_id = p.id
          AND pa.artist_uuid = $1::uuid
      )
    GROUP BY pf.uuid, pf.name, pf.description, pf.image_url, pf.created_at
    ORDER BY pf.name ASC, pf.uuid ASC
    `,
    [artistId]
  )
  const rows = result.rows
  const podcastsByPlatform = new Map<string, PublicPodcast[]>()
  const platformIds = rows
    .map((row) => typeof row.uuid === "string" ? row.uuid : String(row.uuid ?? ""))
    .filter(Boolean)

  if (platformIds.length > 0) {
    const podcastResult = await db.query<Row>(
      `SELECT
        pp.platform_id::text AS relation_uuid,
        pp.platform_id::text AS platform_id,
        ${PODCAST_SELECT_COLUMNS}
      FROM podcast_platforms pp
      JOIN podcasts p ON p.id = pp.podcast_id
      WHERE pp.platform_id = ANY($1::uuid[])
        AND p.created_at <= now()
      ORDER BY p.created_at DESC, p.id DESC
      `,
      [platformIds]
    )
    for (const row of podcastResult.rows) {
      const key = String(row.relation_uuid ?? row.platform_id ?? "")
      if (!key) continue
      const list = podcastsByPlatform.get(key)
      const podcast = mapPublicPodcast(row)
      if (list) {
        list.push(podcast)
      } else {
        podcastsByPlatform.set(key, [podcast])
      }
    }
  }

  const items = rows.map((row) =>
    mapPublicTaxonomy(row, podcastsByPlatform.get(String(row.uuid ?? "")) ?? [])
  )

  let count = items.length
  return { items, count, paginated: false }
}

/**
 * Playlists related to an artist.
 *
 * `mode=any` keeps playlists with at least one audio from the artist; the
 * default (and `mode=exclusive`) keeps only playlists whose every audio comes
 * from them. Playlists with no audio at all are dropped either way, and
 * `include_items=false` skips embedding the playlist's audios.
 */
export async function listPublicArtistPlaylists(
  db: Queryable,
  artistId: string,
  url: URL
): Promise<PublicListResult<PublicPlaylist>> {
  const pagination = parsePagination(url, PUBLIC_DEFAULT_LIMIT, PUBLIC_MAX_LIMIT)
  const exclusive = parseStringParam(url, "mode") !== "any"
  const includeItems = parseStringParam(url, "include_items") !== "false"

  const artistClause = exclusive
    ? `
        AND NOT EXISTS (
          SELECT 1
          FROM admin_playlist_items api_other
          JOIN podcasts p_other ON p_other.id = api_other.podcast_id
          WHERE api_other.playlist_id = pl.id
            AND p_other.created_at <= now()
            AND NOT EXISTS (
              SELECT 1
              FROM podcast_artists pa_other
              WHERE pa_other.podcast_id = api_other.podcast_id
                AND pa_other.artist_uuid = $1::uuid
            )
        )`
    : `
        AND EXISTS (
          SELECT 1
          FROM podcast_artists pa
          WHERE pa.podcast_id = api.podcast_id
            AND pa.artist_uuid = $1::uuid
        )`

  const baseQuery = `
      SELECT
        pl.id::text AS id,
        pl.name,
        pl.description,
        pl.cover_art,
        pl.created_at,
        count(DISTINCT api.podcast_id)::int AS audio_count
      FROM playlists pl
      JOIN admin_playlist_items api ON api.playlist_id = pl.id
      JOIN podcasts p ON p.id = api.podcast_id
      WHERE pl.created_at <= now()
        AND p.created_at <= now()${artistClause}
      GROUP BY pl.id, pl.name, pl.description, pl.cover_art, pl.created_at
      HAVING count(DISTINCT api.podcast_id) > 0`

  const rowsResult = await db.query<Row>(
    `${baseQuery}
      ORDER BY pl.created_at DESC, pl.id DESC
      LIMIT $2 OFFSET $3`,
    [artistId, pagination.limit, pagination.offset]
  )
  const rows = rowsResult.rows

  let count = rows.length
  if (pagination.paginated) {
    const countResult = await db.query<Row>(
      `SELECT count(*)::int AS count FROM (${baseQuery}) AS artist_playlists`,
      [artistId]
    )
    count = resultCount(countResult.rows, rows.length)
  }

  const podcastsByPlaylist = new Map<string, PublicPodcast[]>()
  if (includeItems) {
    const playlistIds = rows
      .map((row) => (typeof row.id === "string" ? row.id : String(row.id ?? "")))
      .filter(Boolean)

    if (playlistIds.length > 0) {
      const itemResult = await db.query<Row>(
        `
          SELECT
            api.playlist_id::text AS relation_uuid,
            api.playlist_id::text AS playlist_id,
            api.sort_order,
            ${PODCAST_SELECT_COLUMNS}
          FROM admin_playlist_items api
          JOIN playlists pl ON pl.id = api.playlist_id
          JOIN podcasts p ON p.id = api.podcast_id
          WHERE api.playlist_id = ANY($1::uuid[])
            AND pl.created_at <= now()
            AND p.created_at <= now()
          ORDER BY api.playlist_id ASC, api.sort_order ASC, api.id ASC
        `,
        [playlistIds]
      )
      for (const row of itemResult.rows) {
        const key = String(row.relation_uuid ?? row.playlist_id ?? "")
        if (!key) continue
        const list = podcastsByPlaylist.get(key)
        const podcast = mapPublicPodcast(row)
        if (list) {
          list.push(podcast)
        } else {
          podcastsByPlaylist.set(key, [podcast])
        }
      }
    }
  }

  const items = rows.map((row) =>
    mapPublicPlaylist(row, podcastsByPlaylist.get(String(row.id ?? "")) ?? [])
  )
  return { items, count, paginated: pagination.paginated }
}

const PLATFORM_SUBRESOURCES = new Set([
  "artists",
  "podcasts",
  "categories",
  "playlists",
])

const ARTIST_SUBRESOURCES = new Set([
  "podcasts",
  "categories",
  "platforms",
  "playlists",
])

/**
 * Resolve a platform sub-resource identifier — either a uuid or a platform
 * name — to a uuid, but only while the platform itself is public. Returns
 * null when nothing matches so the caller can answer 404.
 */
async function resolvePlatformId(
  db: Queryable,
  id: string
): Promise<string | null> {
  if (isUuid(id)) {
    const result = await db.query<Row>(
      "SELECT uuid::text AS uuid FROM platforms pf WHERE pf.uuid = $1::uuid AND pf.created_at <= now() LIMIT 1",
      [id]
    )
    return result.rows[0] ? id : null
  }
  const result = await db.query<Row>(
    "SELECT uuid::text AS uuid FROM platforms pf WHERE lower(pf.name) = lower($1) AND pf.created_at <= now() ORDER BY pf.created_at ASC, pf.uuid ASC LIMIT 1",
    [id]
  )
  return result.rows[0] ? String(result.rows[0].uuid) : null
}

/**
 * Resolve an artist sub-resource identifier — either a uuid or an artist
 * name — to a uuid, but only while the artist itself is public. Returns
 * null when nothing matches so the caller can answer 404.
 */
async function resolveArtistId(
  db: Queryable,
  id: string
): Promise<string | null> {
  if (isUuid(id)) {
    const result = await db.query<Row>(
      "SELECT uuid::text AS uuid FROM artists a WHERE a.uuid = $1::uuid AND a.created_at <= now() LIMIT 1",
      [id]
    )
    return result.rows[0] ? id : null
  }
  const result = await db.query<Row>(
    "SELECT uuid::text AS uuid FROM artists a WHERE lower(a.name) = lower($1) AND a.created_at <= now() ORDER BY a.created_at ASC, a.uuid ASC LIMIT 1",
    [id]
  )
  return result.rows[0] ? String(result.rows[0].uuid) : null
}

function validatePublicPath(segments: string[]): {
  resource: "podcasts" | "artists" | "categories" | "platforms" | "playlists"
  id: string | null
  sub: string | null
} {
  const resource = segments[2]
  if (
    resource !== "podcasts" &&
    resource !== "artists" &&
    resource !== "categories" &&
    resource !== "platforms" &&
    resource !== "playlists"
  ) {
    throw new ApiError(404, "not_found")
  }
  if (segments.length === 3) return { resource, id: null, sub: null }
  if (segments.length === 4) {
    const id = segments[3]
    if (!isUuid(id)) throw new ApiError(400, "invalid_id")
    return { resource, id, sub: null }
  }
  // Platforms and artists expose sub-resources:
  // /api/public/{platforms|artists}/:id/{sub}. The id may be the uuid or its
  // (URL-encoded) name, so callers that only hold a name don't need a lookup
  // round-trip first.
  if (
    segments.length === 5 &&
    (resource === "platforms" || resource === "artists")
  ) {
    const id = segments[3]
    if (id === "") throw new ApiError(404, "not_found")
    const sub = segments[4]
    const subresources =
      resource === "platforms" ? PLATFORM_SUBRESOURCES : ARTIST_SUBRESOURCES
    if (!subresources.has(sub)) throw new ApiError(404, "not_found")
    return { resource, id, sub }
  }
  throw new ApiError(404, "not_found")
}

export async function handlePublicRequest(
  request: Request,
  appOrigin: string,
  db: Queryable
): Promise<Response> {
  try {
    const url = new URL(request.url)
    const segments = decodePathSegments(url.pathname)
    if (segments[0] !== "api" || segments[1] !== "public") {
      throw new ApiError(404, "not_found")
    }
    const { resource, id, sub } = validatePublicPath(segments)
    if (request.method !== "GET") {
      return methodNotAllowed(request, appOrigin, "GET, OPTIONS")
    }

    if (resource === "podcasts") {
      if (id === null) {
        return listResponse(
          request,
          appOrigin,
          "podcasts",
          await listPublicPodcasts(db, url)
        )
      }
      const podcast = await getPublicPodcast(db, id)
      if (!podcast) throw new ApiError(404, "not_found")
      return publicJsonResponse(request, appOrigin, podcast, 200)
    }

    if (resource === "artists") {
      if (id === null) {
        return listResponse(
          request,
          appOrigin,
          "artists",
          await listPublicArtists(db, url)
        )
      }

      if (sub !== null) {
        // Sub-resources 404 when the artist itself does not exist (or is
        // not public yet), instead of silently returning an empty list.
        const artistId = await resolveArtistId(db, id)
        if (!artistId) throw new ApiError(404, "not_found")

        if (sub === "podcasts") {
          return listResponse(
            request,
            appOrigin,
            "podcasts",
            await listPublicArtistPodcasts(db, artistId, url)
          )
        }
        if (sub === "categories") {
          return listResponse(
            request,
            appOrigin,
            "categories",
            await listPublicArtistCategories(db, artistId)
          )
        }
        if (sub === "platforms") {
          return listResponse(
            request,
            appOrigin,
            "platforms",
            await listPublicArtistPlatforms(db, artistId)
          )
        }
        return listResponse(
          request,
          appOrigin,
          "playlists",
          await listPublicArtistPlaylists(db, artistId, url)
        )
      }

      const artist = await getPublicArtist(db, id)
      if (!artist) throw new ApiError(404, "not_found")
      return publicJsonResponse(request, appOrigin, artist, 200)
    }

    if (resource === "categories") {
      if (id === null) {
        return listResponse(
          request,
          appOrigin,
          "categories",
          await listPublicCategories(db, url)
        )
      }
      const category = await getPublicCategory(db, id)
      if (!category) throw new ApiError(404, "not_found")
      return publicJsonResponse(request, appOrigin, category, 200)
    }

    if (resource === "platforms") {
      if (id === null) {
        return listResponse(
          request,
          appOrigin,
          "platforms",
          await listPublicPlatforms(db, url)
        )
      }

      if (sub !== null) {
        // Sub-resources 404 when the platform itself does not exist (or is
        // not public yet), instead of silently returning an empty list.
        const platformId = await resolvePlatformId(db, id)
        if (!platformId) throw new ApiError(404, "not_found")

        if (sub === "artists") {
          return listResponse(
            request,
            appOrigin,
            "artists",
            await listPublicPlatformArtists(db, platformId)
          )
        }
        if (sub === "podcasts") {
          return listResponse(
            request,
            appOrigin,
            "podcasts",
            await listPublicPlatformPodcasts(db, platformId, url)
          )
        }
        if (sub === "categories") {
          return listResponse(
            request,
            appOrigin,
            "categories",
            await listPublicPlatformCategories(db, platformId)
          )
        }
        return listResponse(
          request,
          appOrigin,
          "playlists",
          await listPublicPlatformPlaylists(db, platformId, url)
        )
      }

      const platform = await getPublicPlatform(db, id)
      if (!platform) throw new ApiError(404, "not_found")
      return publicJsonResponse(request, appOrigin, platform, 200)
    }

    if (id === null) {
      return listResponse(
        request,
        appOrigin,
        "playlists",
        await listPublicPlaylists(db, url)
      )
    }
    const playlist = await getPublicPlaylist(db, id)
    if (!playlist) throw new ApiError(404, "not_found")
    return publicJsonResponse(request, appOrigin, playlist, 200)
  } catch (error) {
    return apiErrorResponse(request, appOrigin, error, "public_api_failed")
  }
}

export async function handleHealthRequest(
  request: Request,
  appOrigin: string,
  db: Queryable
): Promise<Response> {
  if (request.method !== "GET") {
    return methodNotAllowed(request, appOrigin, "GET, OPTIONS")
  }
  try {
    await db.query("SELECT 1 AS ok")
    return jsonResponse(request, appOrigin, { status: "ok" }, 200)
  } catch (error) {
    logAuthEvent("health_check_failed", { code: safeErrorCode(error) })
    return jsonResponse(request, appOrigin, { status: "unavailable" }, 503)
  }
}
