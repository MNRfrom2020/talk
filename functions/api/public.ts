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
    const pattern = addParam(values, `%${search}%`)
    clauses.push(`(
      p.title ILIKE ${pattern}
      OR EXISTS (
        SELECT 1
        FROM podcast_artists pa_search
        JOIN artists a_search ON a_search.uuid = pa_search.artist_uuid
        WHERE pa_search.podcast_id = p.id
          AND a_search.created_at <= now()
          AND a_search.name ILIKE ${pattern}
      )
      OR EXISTS (
        SELECT 1
        FROM podcast_categories pc_search
        JOIN categories c_search ON c_search.uuid = pc_search.category_uuid
        WHERE pc_search.podcast_id = p.id
          AND c_search.created_at <= now()
          AND c_search.name ILIKE ${pattern}
      )
      OR EXISTS (
        SELECT 1
        FROM podcast_platforms pp_search
        JOIN platforms pf_search ON pf_search.uuid = pp_search.platform_id
        WHERE pp_search.podcast_id = p.id
          AND pf_search.created_at <= now()
          AND pf_search.name ILIKE ${pattern}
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

  const listValues = [...whereValues]
  const limitParam = addParam(listValues, pagination.limit)
  const offsetParam = addParam(listValues, pagination.offset)
  const orderDirection = orderBy.endsWith(" ASC") ? "ASC" : "DESC"

  const result = await db.query<Row>(
    `
      SELECT ${PODCAST_SELECT_COLUMNS}
      FROM podcasts p
      WHERE ${whereSql}
      ORDER BY ${orderBy}, p.id ${orderDirection}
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

  const items = rows.map((row) =>
    mapPublicTaxonomy(row, podcastsByArtist.get(String(row.uuid ?? "")) ?? [])
  )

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
  return mapPublicTaxonomy(row, podcastResult.rows.map(mapPublicPodcast))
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

  const items = rows.map((row) =>
    mapPublicTaxonomy(row, podcastsByPlatform.get(String(row.uuid ?? "")) ?? [])
  )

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
  return mapPublicTaxonomy(row, podcastResult.rows.map(mapPublicPodcast))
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


function validatePublicPath(segments: string[]): {
  resource: "podcasts" | "artists" | "categories" | "platforms" | "playlists"
  id: string | null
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
  if (segments.length === 3) return { resource, id: null }
  if (segments.length === 4) {
    const id = segments[3]
    if (!isUuid(id)) throw new ApiError(400, "invalid_id")
    return { resource, id }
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
    const { resource, id } = validatePublicPath(segments)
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
