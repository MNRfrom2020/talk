import { randomUUID } from "node:crypto"
import type { z } from "zod"
import type { Connectable, Queryable } from "../auth/db"
import { withTransaction } from "../auth/db"
import { logAuthEvent, safeErrorCode } from "../auth/http"
import { type AdminSession, requireAdminSession } from "../auth/session"
import {
  ApiError,
  MUTATING_METHODS,
  apiErrorResponse,
  decodePathSegments,
  jsonResponse,
  methodNotAllowed,
  readJsonBody,
} from "./http"
import {
  type AdminPlaylist,
  type AdminPlaylistItemRow,
  type AdminPodcast,
  type AdminTaxonomy,
  mapAdminPlaylist,
  mapAdminPodcast,
  mapAdminTaxonomy,
} from "./mappers"
import {
  type Pagination,
  parsePagination,
  parseSearch,
  parseSort,
  resultCount,
} from "./query"
import { PODCAST_SELECT_COLUMNS } from "./sql"
import {
  UUID_PATTERN,
  createArtistSchema,
  createCategorySchema,
  createPlaylistSchema,
  createPodcastSchema,
  isUuid,
  parseOptionalDateToIso,
  reorderPlaylistSchema,
  updateArtistSchema,
  updateCategorySchema,
  updatePlaylistSchema,
  updatePodcastSchema,
} from "./validation"

type Row = Record<string, unknown>

export const ADMIN_DEFAULT_LIMIT = 1000
export const ADMIN_MAX_LIMIT = 2000

export interface AdminRequestOptions {
  env?: NodeJS.ProcessEnv
  transaction?: <T>(work: (tx: Queryable) => Promise<T>) => Promise<T>
}

type AdminResource = "podcasts" | "playlists" | "artists" | "categories"

interface AdminListResult<T> {
  items: T[]
  count: number
  paginated: boolean
}

interface QueryResultLike {
  rows: unknown[]
  rowCount: number | null
}

function affectedCount(result: QueryResultLike): number {
  return typeof result.rowCount === "number"
    ? result.rowCount
    : result.rows.length
}

function expectAffected(result: QueryResultLike, expected: number): void {
  if (affectedCount(result) !== expected) {
    throw new ApiError(500, "write_failed")
  }
}

function parseBody<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input)
  if (!parsed.success) throw new ApiError(400, "invalid_request")
  return parsed.data
}

function addParam(values: unknown[], value: unknown): string {
  values.push(value)
  return `$${values.length}`
}

function normalizeOptionalText(
  value: string | null | undefined
): string | null {
  if (value === null || value === undefined) return null
  const trimmed = value.trim()
  return trimmed ? trimmed : null
}

function requestIdFor(request: Request): string {
  const raw = request.headers.get("x-request-id")
  if (raw && UUID_PATTERN.test(raw)) return raw
  return randomUUID()
}

function sortedDirection(orderBy: string): "ASC" | "DESC" {
  return orderBy.endsWith(" ASC") ? "ASC" : "DESC"
}

function listResponse<T>(
  request: Request,
  appOrigin: string,
  key: string,
  result: AdminListResult<T>
): Response {
  if (result.paginated) {
    return jsonResponse(
      request,
      appOrigin,
      { [key]: result.items, count: result.count },
      200
    )
  }
  return jsonResponse(request, appOrigin, result.items, 200)
}

function buildTransactionRunner(
  db: Queryable,
  options: AdminRequestOptions
): <T>(work: (tx: Queryable) => Promise<T>) => Promise<T> {
  if (options.transaction) return options.transaction

  if (typeof (db as { connect?: unknown }).connect === "function") {
    return <T>(work: (tx: Queryable) => Promise<T>) =>
      withTransaction(work, {
        env: options.env,
        connectable: db as unknown as Connectable,
      })
  }

  return async <T>(work: (tx: Queryable) => Promise<T>): Promise<T> => {
    let began = false
    try {
      await db.query("BEGIN")
      began = true
      const result = await work(db)
      await db.query("COMMIT")
      return result
    } catch (error) {
      if (began) {
        try {
          await db.query("ROLLBACK")
        } catch (rollbackError) {
          logAuthEvent("db_rollback_failed", {
            code: safeErrorCode(rollbackError),
          })
        }
      }
      throw error
    }
  }
}

interface AdminListQuery {
  pagination: Pagination
  search: string | null
  orderBy: string
}

function parseAdminList(
  url: URL,
  sortColumns: Record<string, string>
): AdminListQuery {
  return {
    pagination: parsePagination(url, ADMIN_DEFAULT_LIMIT, ADMIN_MAX_LIMIT),
    search: parseSearch(url),
    orderBy: parseSort(url, sortColumns),
  }
}

/* -------------------------------------------------------------------------- */
/*                                  Audit log                                 */
/* -------------------------------------------------------------------------- */

async function appendAuditLog(
  tx: Queryable,
  admin: AdminSession,
  action: string,
  targetTable: AdminResource,
  targetId: string,
  beforeSummary: unknown | null,
  afterSummary: unknown | null,
  requestId: string
): Promise<void> {
  const result = await tx.query<Row>(
    `
      INSERT INTO admin_audit_log
        (actor_user_id, action, target_table, target_id,
         before_summary, after_summary, request_id)
      VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7)
    `,
    [
      admin.id,
      action,
      targetTable,
      targetId,
      beforeSummary === null ? null : JSON.stringify(beforeSummary),
      afterSummary === null ? null : JSON.stringify(afterSummary),
      requestId,
    ]
  )
  expectAffected(result, 1)
}

/* -------------------------------------------------------------------------- */
/*                              Podcast queries                               */
/* -------------------------------------------------------------------------- */

function mapPodcastList(rows: Row[]): AdminPodcast[] {
  return rows.map(mapAdminPodcast)
}

async function selectAdminPodcastById(
  db: Queryable,
  id: string
): Promise<AdminPodcast | null> {
  const result = await db.query<Row>(
    `
      SELECT ${PODCAST_SELECT_COLUMNS}
      FROM podcasts p
      WHERE p.id = $1::uuid
      LIMIT 1
    `,
    [id]
  )
  const row = result.rows[0]
  return row ? mapAdminPodcast(row) : null
}

async function listAdminPodcasts(
  db: Queryable,
  url: URL
): Promise<AdminListResult<AdminPodcast>> {
  const query = parseAdminList(url, {
    created_at: "p.created_at",
    title: "p.title",
    duration: "p.duration",
  })
  const whereValues: unknown[] = []
  const clauses: string[] = []

  if (query.search !== null) {
    const pattern = addParam(whereValues, `%${query.search}%`)
    clauses.push(`(
      p.title ILIKE ${pattern}
      OR EXISTS (
        SELECT 1
        FROM podcast_artists pa_search
        JOIN artists a_search ON a_search.uuid = pa_search.artist_uuid
        WHERE pa_search.podcast_id = p.id
          AND a_search.name ILIKE ${pattern}
      )
      OR EXISTS (
        SELECT 1
        FROM podcast_categories pc_search
        JOIN categories c_search ON c_search.uuid = pc_search.category_uuid
        WHERE pc_search.podcast_id = p.id
          AND c_search.name ILIKE ${pattern}
      )
    )`)
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : ""
  const listValues = [...whereValues]
  const limitParam = addParam(listValues, query.pagination.limit)
  const offsetParam = addParam(listValues, query.pagination.offset)
  const direction = sortedDirection(query.orderBy)
  const result = await db.query<Row>(
    `
      SELECT ${PODCAST_SELECT_COLUMNS}
      FROM podcasts p
      ${whereSql}
      ORDER BY ${query.orderBy}, p.id ${direction}
      LIMIT ${limitParam} OFFSET ${offsetParam}
    `,
    listValues
  )
  const items = mapPodcastList(result.rows)
  let count = items.length
  if (query.pagination.paginated) {
    const countResult = await db.query<Row>(
      `
        SELECT count(*)::int AS count
        FROM podcasts p
        ${whereSql}
      `,
      whereValues
    )
    count = resultCount(countResult.rows, items.length)
  }
  return { items, count, paginated: query.pagination.paginated }
}

async function insertPodcastArtistLinks(
  tx: Queryable,
  podcastId: string,
  artistUuids: string[]
): Promise<void> {
  const result = await tx.query<Row>(
    `
      INSERT INTO podcast_artists (podcast_id, artist_uuid)
      SELECT $1::uuid, t.artist_uuid
      FROM unnest($2::uuid[]) AS t(artist_uuid)
      RETURNING podcast_id
    `,
    [podcastId, artistUuids]
  )
  expectAffected(result, artistUuids.length)
}

async function insertPodcastCategoryLinks(
  tx: Queryable,
  podcastId: string,
  categoryUuids: string[]
): Promise<void> {
  const result = await tx.query<Row>(
    `
      INSERT INTO podcast_categories (podcast_id, category_uuid)
      SELECT $1::uuid, t.category_uuid
      FROM unnest($2::uuid[]) AS t(category_uuid)
      RETURNING podcast_id
    `,
    [podcastId, categoryUuids]
  )
  expectAffected(result, categoryUuids.length)
}

type CreatePodcastInput = z.infer<typeof createPodcastSchema>
type UpdatePodcastInput = z.infer<typeof updatePodcastSchema>

async function createPodcastInTransaction(
  tx: Queryable,
  admin: AdminSession,
  data: CreatePodcastInput,
  requestId: string
): Promise<AdminPodcast> {
  const id = data.id ?? randomUUID()
  const createdAt =
    parseOptionalDateToIso(data.created_at) ?? new Date().toISOString()
  const insertResult = await tx.query<Row>(
    `
      INSERT INTO podcasts
        (id, title, cover_art, cover_art_hint, audio_url,
         audio_sources, cover_art_sources, duration, created_at)
      VALUES
        ($1::uuid, $2, $3, $4, $5,
         $6::text[], $7::text[], $8, $9::timestamptz)
      RETURNING id::text AS id
    `,
    [
      id,
      data.title,
      data.cover_art,
      normalizeOptionalText(data.cover_art_hint),
      data.audio_url,
      data.audio_sources ?? [],
      data.cover_art_sources ?? [],
      data.duration ?? null,
      createdAt,
    ]
  )
  expectAffected(insertResult, 1)

  await insertPodcastArtistLinks(tx, id, data.artist_uuids)
  await insertPodcastCategoryLinks(tx, id, data.category_uuids)

  const created = await selectAdminPodcastById(tx, id)
  if (!created) throw new ApiError(500, "write_failed")

  await appendAuditLog(
    tx,
    admin,
    "create",
    "podcasts",
    id,
    null,
    created,
    requestId
  )
  return created
}

function buildPodcastAssignments(
  data: UpdatePodcastInput,
  values: unknown[]
): string[] {
  const assignments: string[] = []
  const add = (column: string, value: unknown, cast = "") => {
    const param = addParam(values, value)
    assignments.push(`${column} = ${param}${cast}`)
  }

  if (data.title !== undefined) add("title", data.title)
  if (data.cover_art !== undefined) add("cover_art", data.cover_art)
  if (data.cover_art_hint !== undefined) {
    add("cover_art_hint", normalizeOptionalText(data.cover_art_hint))
  }
  if (data.audio_url !== undefined) add("audio_url", data.audio_url)
  if (data.audio_sources !== undefined) {
    add("audio_sources", data.audio_sources, "::text[]")
  }
  if (data.cover_art_sources !== undefined) {
    add("cover_art_sources", data.cover_art_sources, "::text[]")
  }
  if (data.duration !== undefined) add("duration", data.duration ?? null)
  if (data.created_at !== undefined) {
    const createdAt = parseOptionalDateToIso(data.created_at)
    if (createdAt !== null) add("created_at", createdAt, "::timestamptz")
  }
  return assignments
}

async function updatePodcastInTransaction(
  tx: Queryable,
  admin: AdminSession,
  id: string,
  data: UpdatePodcastInput,
  requestId: string
): Promise<AdminPodcast> {
  const values: unknown[] = []
  const assignments = buildPodcastAssignments(data, values)
  const hasFieldUpdates = assignments.length > 0
  const hasRelationUpdates =
    data.artist_uuids !== undefined || data.category_uuids !== undefined

  if (!hasFieldUpdates && !hasRelationUpdates) {
    throw new ApiError(400, "invalid_request")
  }

  const before = await selectAdminPodcastById(tx, id)
  if (!before) throw new ApiError(404, "not_found")

  if (hasFieldUpdates) {
    const idParam = addParam(values, id)
    const updateResult = await tx.query<Row>(
      `
        UPDATE podcasts
        SET ${assignments.join(", ")}
        WHERE id = ${idParam}::uuid
        RETURNING id::text AS id
      `,
      values
    )
    expectAffected(updateResult, 1)
  }

  if (data.artist_uuids !== undefined) {
    await tx.query("DELETE FROM podcast_artists WHERE podcast_id = $1::uuid", [
      id,
    ])
    if (data.artist_uuids.length > 0) {
      await insertPodcastArtistLinks(tx, id, data.artist_uuids)
    }
  }

  if (data.category_uuids !== undefined) {
    await tx.query(
      "DELETE FROM podcast_categories WHERE podcast_id = $1::uuid",
      [id]
    )
    if (data.category_uuids.length > 0) {
      await insertPodcastCategoryLinks(tx, id, data.category_uuids)
    }
  }

  const after = await selectAdminPodcastById(tx, id)
  if (!after) throw new ApiError(500, "write_failed")

  await appendAuditLog(
    tx,
    admin,
    "update",
    "podcasts",
    id,
    before,
    after,
    requestId
  )
  return after
}

async function deletePodcastInTransaction(
  tx: Queryable,
  admin: AdminSession,
  id: string,
  requestId: string
): Promise<{ success: true; id: string }> {
  const before = await selectAdminPodcastById(tx, id)
  if (!before) throw new ApiError(404, "not_found")

  await tx.query(
    "DELETE FROM admin_playlist_items WHERE podcast_id = $1::uuid",
    [id]
  )
  await tx.query("DELETE FROM podcast_artists WHERE podcast_id = $1::uuid", [
    id,
  ])
  await tx.query("DELETE FROM podcast_categories WHERE podcast_id = $1::uuid", [
    id,
  ])
  const deleteResult = await tx.query<Row>(
    "DELETE FROM podcasts WHERE id = $1::uuid RETURNING id::text AS id",
    [id]
  )
  expectAffected(deleteResult, 1)

  await appendAuditLog(
    tx,
    admin,
    "delete",
    "podcasts",
    id,
    before,
    null,
    requestId
  )
  return { success: true, id }
}

/* -------------------------------------------------------------------------- */
/*                              Playlist queries                              */
/* -------------------------------------------------------------------------- */

async function loadAdminPlaylistItems(
  db: Queryable,
  playlistId: string
): Promise<AdminPlaylistItemRow[]> {
  const result = await db.query<Row>(
    `
      SELECT podcast_id::text AS podcast_id, sort_order
      FROM admin_playlist_items
      WHERE playlist_id = $1::uuid
      ORDER BY sort_order ASC, id ASC
    `,
    [playlistId]
  )
  return result.rows as AdminPlaylistItemRow[]
}

async function selectAdminPlaylistById(
  db: Queryable,
  id: string
): Promise<AdminPlaylist | null> {
  const rowResult = await db.query<Row>(
    `
      SELECT
        id::text AS id,
        name,
        description,
        cover_art,
        created_at
      FROM playlists
      WHERE id = $1::uuid
      LIMIT 1
    `,
    [id]
  )
  const row = rowResult.rows[0]
  if (!row) return null
  const items = await loadAdminPlaylistItems(db, id)
  return mapAdminPlaylist(row, items)
}

async function listAdminPlaylists(
  db: Queryable,
  url: URL
): Promise<AdminListResult<AdminPlaylist>> {
  const query = parseAdminList(url, {
    created_at: "pl.created_at",
    name: "pl.name",
  })
  const whereValues: unknown[] = []
  const clauses: string[] = []
  if (query.search !== null) {
    const pattern = addParam(whereValues, `%${query.search}%`)
    clauses.push(
      `(pl.name ILIKE ${pattern} OR pl.description ILIKE ${pattern})`
    )
  }
  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : ""
  const listValues = [...whereValues]
  const limitParam = addParam(listValues, query.pagination.limit)
  const offsetParam = addParam(listValues, query.pagination.offset)
  const direction = sortedDirection(query.orderBy)

  const rowsResult = await db.query<Row>(
    `
      SELECT
        pl.id::text AS id,
        pl.name,
        pl.description,
        pl.cover_art,
        pl.created_at
      FROM playlists pl
      ${whereSql}
      ORDER BY ${query.orderBy}, pl.id ${direction}
      LIMIT ${limitParam} OFFSET ${offsetParam}
    `,
    listValues
  )
  const rows = rowsResult.rows
  const itemsByPlaylist = new Map<string, AdminPlaylistItemRow[]>()
  const playlistIds = rows
    .map((row) => (typeof row.id === "string" ? row.id : String(row.id ?? "")))
    .filter(Boolean)

  if (playlistIds.length > 0) {
    const itemsResult = await db.query<Row>(
      `
        SELECT
          api.playlist_id::text AS relation_uuid,
          api.playlist_id::text AS playlist_id,
          api.podcast_id::text AS podcast_id,
          api.sort_order
        FROM admin_playlist_items api
        WHERE api.playlist_id = ANY($1::uuid[])
        ORDER BY api.playlist_id ASC, api.sort_order ASC, api.id ASC
      `,
      [playlistIds]
    )
    for (const item of itemsResult.rows) {
      const key = String(item.relation_uuid ?? item.playlist_id ?? "")
      if (!key) continue
      const list = itemsByPlaylist.get(key)
      const entry: AdminPlaylistItemRow = {
        podcast_id: item.podcast_id,
        sort_order: item.sort_order,
      }
      if (list) {
        list.push(entry)
      } else {
        itemsByPlaylist.set(key, [entry])
      }
    }
  }

  const items = rows.map((row) =>
    mapAdminPlaylist(row, itemsByPlaylist.get(String(row.id ?? "")) ?? [])
  )
  let count = items.length
  if (query.pagination.paginated) {
    const countResult = await db.query<Row>(
      `
        SELECT count(*)::int AS count
        FROM playlists pl
        ${whereSql}
      `,
      whereValues
    )
    count = resultCount(countResult.rows, items.length)
  }
  return { items, count, paginated: query.pagination.paginated }
}

async function insertAdminPlaylistItems(
  tx: Queryable,
  playlistId: string,
  podcastIds: string[]
): Promise<void> {
  if (podcastIds.length === 0) return
  const values: unknown[] = []
  const tuples = podcastIds.map((podcastId, index) => {
    const idParam = addParam(values, randomUUID())
    const playlistParam = addParam(values, playlistId)
    const podcastParam = addParam(values, podcastId)
    const orderParam = addParam(values, index + 1)
    return `(${idParam}::uuid, ${playlistParam}::uuid, ${podcastParam}::uuid, ${orderParam})`
  })
  const result = await tx.query<Row>(
    `
      INSERT INTO admin_playlist_items
        (id, playlist_id, podcast_id, sort_order)
      VALUES ${tuples.join(", ")}
      RETURNING id
    `,
    values
  )
  expectAffected(result, podcastIds.length)
}

async function replaceAdminPlaylistItems(
  tx: Queryable,
  playlistId: string,
  podcastIds: string[]
): Promise<void> {
  await tx.query(
    "DELETE FROM admin_playlist_items WHERE playlist_id = $1::uuid",
    [playlistId]
  )
  await insertAdminPlaylistItems(tx, playlistId, podcastIds)
}

type CreatePlaylistInput = z.infer<typeof createPlaylistSchema>
type UpdatePlaylistInput = z.infer<typeof updatePlaylistSchema>
type ReorderPlaylistInput = z.infer<typeof reorderPlaylistSchema>

async function createPlaylistInTransaction(
  tx: Queryable,
  admin: AdminSession,
  data: CreatePlaylistInput,
  requestId: string
): Promise<AdminPlaylist> {
  const id = data.id ?? randomUUID()
  const createdAt =
    parseOptionalDateToIso(data.created_at) ?? new Date().toISOString()
  const insertResult = await tx.query<Row>(
    `
      INSERT INTO playlists
        (id, name, description, cover_art, created_at)
      VALUES ($1::uuid, $2, $3, $4, $5::timestamptz)
      RETURNING id::text AS id
    `,
    [
      id,
      data.name,
      data.description ?? "",
      data.cover_art ? data.cover_art : null,
      createdAt,
    ]
  )
  expectAffected(insertResult, 1)

  if (data.podcast_ids !== undefined) {
    await insertAdminPlaylistItems(tx, id, data.podcast_ids)
  }

  const created = await selectAdminPlaylistById(tx, id)
  if (!created) throw new ApiError(500, "write_failed")
  await appendAuditLog(
    tx,
    admin,
    "create",
    "playlists",
    id,
    null,
    created,
    requestId
  )
  return created
}

function buildPlaylistAssignments(
  data: UpdatePlaylistInput,
  values: unknown[]
): string[] {
  const assignments: string[] = []
  const add = (column: string, value: unknown, cast = "") => {
    const param = addParam(values, value)
    assignments.push(`${column} = ${param}${cast}`)
  }

  if (data.name !== undefined) add("name", data.name)
  if (data.description !== undefined) {
    add("description", data.description ?? "")
  }
  if (data.cover_art !== undefined) {
    add("cover_art", data.cover_art ? data.cover_art : null)
  }
  if (data.created_at !== undefined) {
    const createdAt = parseOptionalDateToIso(data.created_at)
    if (createdAt !== null) add("created_at", createdAt, "::timestamptz")
  }
  return assignments
}

async function updatePlaylistInTransaction(
  tx: Queryable,
  admin: AdminSession,
  id: string,
  data: UpdatePlaylistInput,
  requestId: string
): Promise<AdminPlaylist> {
  const values: unknown[] = []
  const assignments = buildPlaylistAssignments(data, values)
  const hasFieldUpdates = assignments.length > 0
  const hasItemUpdates = data.podcast_ids !== undefined
  if (!hasFieldUpdates && !hasItemUpdates) {
    throw new ApiError(400, "invalid_request")
  }

  const before = await selectAdminPlaylistById(tx, id)
  if (!before) throw new ApiError(404, "not_found")

  if (hasFieldUpdates) {
    const idParam = addParam(values, id)
    const updateResult = await tx.query<Row>(
      `
        UPDATE playlists
        SET ${assignments.join(", ")}
        WHERE id = ${idParam}::uuid
        RETURNING id::text AS id
      `,
      values
    )
    expectAffected(updateResult, 1)
  }

  if (hasItemUpdates && data.podcast_ids !== undefined) {
    await replaceAdminPlaylistItems(tx, id, data.podcast_ids)
  }

  const after = await selectAdminPlaylistById(tx, id)
  if (!after) throw new ApiError(500, "write_failed")
  await appendAuditLog(
    tx,
    admin,
    "update",
    "playlists",
    id,
    before,
    after,
    requestId
  )
  return after
}

async function reorderPlaylistInTransaction(
  tx: Queryable,
  admin: AdminSession,
  id: string,
  data: ReorderPlaylistInput,
  requestId: string
): Promise<AdminPlaylist> {
  const podcastIds = data.podcast_ids ?? data.podcastIds
  if (podcastIds === undefined) throw new ApiError(400, "invalid_request")

  const before = await selectAdminPlaylistById(tx, id)
  if (!before) throw new ApiError(404, "not_found")

  await replaceAdminPlaylistItems(tx, id, podcastIds)

  const after: AdminPlaylist = {
    ...before,
    podcast_ids: [...podcastIds],
  }
  await appendAuditLog(
    tx,
    admin,
    "reorder",
    "playlists",
    id,
    before,
    after,
    requestId
  )
  return after
}

async function deletePlaylistInTransaction(
  tx: Queryable,
  admin: AdminSession,
  id: string,
  requestId: string
): Promise<{ success: true; id: string }> {
  const before = await selectAdminPlaylistById(tx, id)
  if (!before) throw new ApiError(404, "not_found")

  await tx.query(
    "DELETE FROM admin_playlist_items WHERE playlist_id = $1::uuid",
    [id]
  )
  const deleteResult = await tx.query<Row>(
    "DELETE FROM playlists WHERE id = $1::uuid RETURNING id::text AS id",
    [id]
  )
  expectAffected(deleteResult, 1)

  await appendAuditLog(
    tx,
    admin,
    "delete",
    "playlists",
    id,
    before,
    null,
    requestId
  )
  return { success: true, id }
}

/* -------------------------------------------------------------------------- */
/*                         Artist / Category queries                          */
/* -------------------------------------------------------------------------- */

interface TaxonomyTableConfig {
  resource: "artists" | "categories"
  table: "artists" | "categories"
  joinTable: "podcast_artists" | "podcast_categories"
  joinColumn: "artist_uuid" | "category_uuid"
}

const TAXONOMY: Record<"artists" | "categories", TaxonomyTableConfig> = {
  artists: {
    resource: "artists",
    table: "artists",
    joinTable: "podcast_artists",
    joinColumn: "artist_uuid",
  },
  categories: {
    resource: "categories",
    table: "categories",
    joinTable: "podcast_categories",
    joinColumn: "category_uuid",
  },
}

function taxonomySelectSql(config: TaxonomyTableConfig): string {
  return `
    SELECT
      t.uuid::text AS uuid,
      t.name,
      t.description,
      t.image_url,
      t.created_at,
      (
        SELECT count(*)::int
        FROM ${config.joinTable} jt
        WHERE jt.${config.joinColumn} = t.uuid
      ) AS podcast_count
    FROM ${config.table} t
  `
}

async function selectAdminTaxonomyById(
  db: Queryable,
  resource: "artists" | "categories",
  uuid: string
): Promise<AdminTaxonomy | null> {
  const config = TAXONOMY[resource]
  const result = await db.query<Row>(
    `
      ${taxonomySelectSql(config)}
      WHERE t.uuid = $1::uuid
      LIMIT 1
    `,
    [uuid]
  )
  const row = result.rows[0]
  return row ? mapAdminTaxonomy(row) : null
}

async function listAdminTaxonomies(
  db: Queryable,
  resource: "artists" | "categories",
  url: URL
): Promise<AdminListResult<AdminTaxonomy>> {
  const config = TAXONOMY[resource]
  const query = parseAdminList(url, {
    created_at: "t.created_at",
    name: "t.name",
  })
  const whereValues: unknown[] = []
  const clauses: string[] = []
  if (query.search !== null) {
    const pattern = addParam(whereValues, `%${query.search}%`)
    clauses.push(`(t.name ILIKE ${pattern} OR t.description ILIKE ${pattern})`)
  }
  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : ""
  const listValues = [...whereValues]
  const limitParam = addParam(listValues, query.pagination.limit)
  const offsetParam = addParam(listValues, query.pagination.offset)
  const direction = sortedDirection(query.orderBy)

  const result = await db.query<Row>(
    `
      ${taxonomySelectSql(config)}
      ${whereSql}
      ORDER BY ${query.orderBy}, t.uuid ${direction}
      LIMIT ${limitParam} OFFSET ${offsetParam}
    `,
    listValues
  )
  const items = result.rows.map(mapAdminTaxonomy)
  let count = items.length
  if (query.pagination.paginated) {
    const countResult = await db.query<Row>(
      `
        SELECT count(*)::int AS count
        FROM ${config.table} t
        ${whereSql}
      `,
      whereValues
    )
    count = resultCount(countResult.rows, items.length)
  }
  return { items, count, paginated: query.pagination.paginated }
}

type CreateArtistInput = z.infer<typeof createArtistSchema>
type UpdateArtistInput = z.infer<typeof updateArtistSchema>
type CreateCategoryInput = z.infer<typeof createCategorySchema>
type UpdateCategoryInput = z.infer<typeof updateCategorySchema>

async function createTaxonomyInTransaction(
  tx: Queryable,
  admin: AdminSession,
  resource: "artists" | "categories",
  data: CreateArtistInput | CreateCategoryInput,
  requestId: string
): Promise<AdminTaxonomy> {
  const config = TAXONOMY[resource]
  const uuid = data.uuid ?? randomUUID()
  const createdAt =
    parseOptionalDateToIso(data.created_at) ?? new Date().toISOString()
  const insertResult = await tx.query<Row>(
    `
      INSERT INTO ${config.table}
        (uuid, name, description, image_url, created_at)
      VALUES ($1::uuid, $2, $3, $4, $5::timestamptz)
      RETURNING uuid::text AS uuid
    `,
    [
      uuid,
      data.name,
      data.description ?? "",
      data.image_url ? data.image_url : null,
      createdAt,
    ]
  )
  expectAffected(insertResult, 1)

  const created = await selectAdminTaxonomyById(tx, resource, uuid)
  if (!created) throw new ApiError(500, "write_failed")
  await appendAuditLog(
    tx,
    admin,
    "create",
    resource,
    uuid,
    null,
    created,
    requestId
  )
  return created
}

function buildTaxonomyAssignments(
  data: UpdateArtistInput | UpdateCategoryInput,
  values: unknown[]
): string[] {
  const assignments: string[] = []
  const add = (column: string, value: unknown, cast = "") => {
    const param = addParam(values, value)
    assignments.push(`${column} = ${param}${cast}`)
  }

  if (data.name !== undefined) add("name", data.name)
  if (data.description !== undefined) {
    add("description", data.description ?? "")
  }
  if (data.image_url !== undefined) {
    add("image_url", data.image_url ? data.image_url : null)
  }
  if (data.created_at !== undefined) {
    const createdAt = parseOptionalDateToIso(data.created_at)
    if (createdAt !== null) add("created_at", createdAt, "::timestamptz")
  }
  return assignments
}

async function updateTaxonomyInTransaction(
  tx: Queryable,
  admin: AdminSession,
  resource: "artists" | "categories",
  uuid: string,
  data: UpdateArtistInput | UpdateCategoryInput,
  requestId: string
): Promise<AdminTaxonomy> {
  const config = TAXONOMY[resource]
  const values: unknown[] = []
  const assignments = buildTaxonomyAssignments(data, values)
  if (assignments.length === 0) throw new ApiError(400, "invalid_request")

  const before = await selectAdminTaxonomyById(tx, resource, uuid)
  if (!before) throw new ApiError(404, "not_found")

  const idParam = addParam(values, uuid)
  const updateResult = await tx.query<Row>(
    `
      UPDATE ${config.table}
      SET ${assignments.join(", ")}
      WHERE uuid = ${idParam}::uuid
      RETURNING uuid::text AS uuid
    `,
    values
  )
  expectAffected(updateResult, 1)

  const after = await selectAdminTaxonomyById(tx, resource, uuid)
  if (!after) throw new ApiError(500, "write_failed")
  await appendAuditLog(
    tx,
    admin,
    "update",
    resource,
    uuid,
    before,
    after,
    requestId
  )
  return after
}

async function deleteTaxonomyInTransaction(
  tx: Queryable,
  admin: AdminSession,
  resource: "artists" | "categories",
  uuid: string,
  requestId: string
): Promise<{ success: true; id: string }> {
  const config = TAXONOMY[resource]
  const before = await selectAdminTaxonomyById(tx, resource, uuid)
  if (!before) throw new ApiError(404, "not_found")

  await tx.query(
    `DELETE FROM ${config.joinTable} WHERE ${config.joinColumn} = $1::uuid`,
    [uuid]
  )
  const deleteResult = await tx.query<Row>(
    `
      DELETE FROM ${config.table}
      WHERE uuid = $1::uuid
      RETURNING uuid::text AS uuid
    `,
    [uuid]
  )
  expectAffected(deleteResult, 1)

  await appendAuditLog(
    tx,
    admin,
    "delete",
    resource,
    uuid,
    before,
    null,
    requestId
  )
  return { success: true, id: uuid }
}

/* -------------------------------------------------------------------------- */
/*                                  Routing                                   */
/* -------------------------------------------------------------------------- */

interface AdminPath {
  resource: AdminResource
  id: string | null
  action: "collection" | "item" | "reorder"
}

function parseAdminPath(segments: string[]): AdminPath {
  const resource = segments[2]
  if (
    resource !== "podcasts" &&
    resource !== "playlists" &&
    resource !== "artists" &&
    resource !== "categories"
  ) {
    throw new ApiError(404, "not_found")
  }

  if (segments.length === 3) {
    return { resource, id: null, action: "collection" }
  }
  if (segments.length === 4) {
    const id = segments[3]
    if (!isUuid(id)) throw new ApiError(400, "invalid_id")
    return { resource, id, action: "item" }
  }
  if (
    segments.length === 5 &&
    resource === "playlists" &&
    segments[4] === "reorder"
  ) {
    const id = segments[3]
    if (!isUuid(id)) throw new ApiError(400, "invalid_id")
    return { resource, id, action: "reorder" }
  }
  throw new ApiError(404, "not_found")
}

async function routeAdminCollection(
  request: Request,
  appOrigin: string,
  url: URL,
  resource: AdminResource,
  db: Queryable,
  admin: AdminSession,
  runTransaction: <T>(work: (tx: Queryable) => Promise<T>) => Promise<T>
): Promise<Response> {
  if (request.method === "GET") {
    if (resource === "podcasts") {
      return listResponse(
        request,
        appOrigin,
        "podcasts",
        await listAdminPodcasts(db, url)
      )
    }
    if (resource === "playlists") {
      return listResponse(
        request,
        appOrigin,
        "playlists",
        await listAdminPlaylists(db, url)
      )
    }
    return listResponse(
      request,
      appOrigin,
      resource,
      await listAdminTaxonomies(db, resource, url)
    )
  }

  if (request.method !== "POST") {
    return methodNotAllowed(request, appOrigin, "GET, POST, OPTIONS")
  }

  const body = await readJsonBody(request)
  const requestId = requestIdFor(request)

  if (resource === "podcasts") {
    const data = parseBody(createPodcastSchema, body)
    const created = await runTransaction((tx) =>
      createPodcastInTransaction(tx, admin, data, requestId)
    )
    return jsonResponse(request, appOrigin, created, 201)
  }
  if (resource === "playlists") {
    const data = parseBody(createPlaylistSchema, body)
    const created = await runTransaction((tx) =>
      createPlaylistInTransaction(tx, admin, data, requestId)
    )
    return jsonResponse(request, appOrigin, created, 201)
  }
  const data = parseBody(
    resource === "artists" ? createArtistSchema : createCategorySchema,
    body
  )
  const created = await runTransaction((tx) =>
    createTaxonomyInTransaction(tx, admin, resource, data, requestId)
  )
  return jsonResponse(request, appOrigin, created, 201)
}

async function routeAdminItem(
  request: Request,
  appOrigin: string,
  resource: AdminResource,
  id: string,
  db: Queryable,
  admin: AdminSession,
  runTransaction: <T>(work: (tx: Queryable) => Promise<T>) => Promise<T>
): Promise<Response> {
  if (request.method === "GET") {
    if (resource === "podcasts") {
      const podcast = await selectAdminPodcastById(db, id)
      if (!podcast) throw new ApiError(404, "not_found")
      return jsonResponse(request, appOrigin, podcast, 200)
    }
    if (resource === "playlists") {
      const playlist = await selectAdminPlaylistById(db, id)
      if (!playlist) throw new ApiError(404, "not_found")
      return jsonResponse(request, appOrigin, playlist, 200)
    }
    const taxonomy = await selectAdminTaxonomyById(db, resource, id)
    if (!taxonomy) throw new ApiError(404, "not_found")
    return jsonResponse(request, appOrigin, taxonomy, 200)
  }

  if (request.method === "DELETE") {
    const requestId = requestIdFor(request)
    if (resource === "podcasts") {
      const result = await runTransaction((tx) =>
        deletePodcastInTransaction(tx, admin, id, requestId)
      )
      return jsonResponse(request, appOrigin, result, 200)
    }
    if (resource === "playlists") {
      const result = await runTransaction((tx) =>
        deletePlaylistInTransaction(tx, admin, id, requestId)
      )
      return jsonResponse(request, appOrigin, result, 200)
    }
    const result = await runTransaction((tx) =>
      deleteTaxonomyInTransaction(tx, admin, resource, id, requestId)
    )
    return jsonResponse(request, appOrigin, result, 200)
  }

  if (request.method === "PUT" || request.method === "PATCH") {
    const body = await readJsonBody(request)
    const requestId = requestIdFor(request)
    if (resource === "podcasts") {
      const data = parseBody(updatePodcastSchema, body)
      const updated = await runTransaction((tx) =>
        updatePodcastInTransaction(tx, admin, id, data, requestId)
      )
      return jsonResponse(request, appOrigin, updated, 200)
    }
    if (resource === "playlists") {
      const data = parseBody(updatePlaylistSchema, body)
      const updated = await runTransaction((tx) =>
        updatePlaylistInTransaction(tx, admin, id, data, requestId)
      )
      return jsonResponse(request, appOrigin, updated, 200)
    }
    const data = parseBody(
      resource === "artists" ? updateArtistSchema : updateCategorySchema,
      body
    )
    const updated = await runTransaction((tx) =>
      updateTaxonomyInTransaction(tx, admin, resource, id, data, requestId)
    )
    return jsonResponse(request, appOrigin, updated, 200)
  }

  return methodNotAllowed(
    request,
    appOrigin,
    "GET, PUT, PATCH, DELETE, OPTIONS"
  )
}

async function routePlaylistReorder(
  request: Request,
  appOrigin: string,
  id: string,
  admin: AdminSession,
  runTransaction: <T>(work: (tx: Queryable) => Promise<T>) => Promise<T>
): Promise<Response> {
  if (request.method !== "PUT" && request.method !== "PATCH") {
    return methodNotAllowed(request, appOrigin, "PUT, PATCH, OPTIONS")
  }
  const body = await readJsonBody(request)
  const data = parseBody(reorderPlaylistSchema, body)
  const requestId = requestIdFor(request)
  const playlist = await runTransaction((tx) =>
    reorderPlaylistInTransaction(tx, admin, id, data, requestId)
  )
  return jsonResponse(request, appOrigin, playlist, 200)
}

export async function handleAdminRequest(
  request: Request,
  appOrigin: string,
  db: Queryable,
  options: AdminRequestOptions = {}
): Promise<Response> {
  try {
    const admin = await requireAdminSession(request, {
      db,
      env: options.env,
    })

    if (
      MUTATING_METHODS.has(request.method) &&
      request.headers.get("origin") !== appOrigin
    ) {
      throw new ApiError(403, "origin_not_allowed")
    }

    const url = new URL(request.url)
    const segments = decodePathSegments(url.pathname)
    if (segments[0] !== "api" || segments[1] !== "admin") {
      throw new ApiError(404, "not_found")
    }
    const path = parseAdminPath(segments)
    const runTransaction = buildTransactionRunner(db, options)

    if (path.action === "reorder" && path.id !== null) {
      return await routePlaylistReorder(
        request,
        appOrigin,
        path.id,
        admin,
        runTransaction
      )
    }

    if (path.action === "collection") {
      return await routeAdminCollection(
        request,
        appOrigin,
        url,
        path.resource,
        db,
        admin,
        runTransaction
      )
    }

    if (path.id === null) throw new ApiError(404, "not_found")
    return await routeAdminItem(
      request,
      appOrigin,
      path.resource,
      path.id,
      db,
      admin,
      runTransaction
    )
  } catch (error) {
    return apiErrorResponse(request, appOrigin, error, "admin_api_failed")
  }
}
