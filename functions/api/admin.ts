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
  type AdminPlatform,
  type AdminPodcast,
  type AdminTaxonomy,
  mapAdminPlaylist,
  mapAdminPlatform,
  mapAdminPodcast,
  mapAdminTaxonomy,
} from "./mappers"
import {
  type Pagination,
  parsePagination,
  parseSearch,
  parseSort,
  parseStringParam,
  resultCount,
} from "./query"
import { PODCAST_SELECT_COLUMNS } from "./sql"
import {
  UUID_PATTERN,
  bulkDeleteAuditLogsSchema,
  createArtistSchema,
  createCategorySchema,
  createPlatformSchema,
  createPlaylistSchema,
  createPodcastSchema,
  deleteAllAuditLogsSchema,
  isPositiveIntegerId,
  isUuid,
  normalizeMirrorUrlList,
  parseOptionalDateToIso,
  reorderPlaylistSchema,
  updateArtistSchema,
  updateCategorySchema,
  updatePlatformSchema,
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

type AdminResource =
  | "podcasts"
  | "playlists"
  | "artists"
  | "categories"
  | "platforms"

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

function sameStringList(
  left: readonly string[],
  right: readonly string[]
): boolean {
  return (
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  )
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
/*                             Audit log viewer                              */
/* -------------------------------------------------------------------------- */

export const AUDIT_LOG_DEFAULT_LIMIT = 25
export const AUDIT_LOG_MAX_LIMIT = 100

export interface AdminAuditLog {
  id: string
  actor_user_id: string | null
  actor_name: string | null
  actor_email: string | null
  action: string
  target_table: string
  target_id: string
  before_summary: unknown
  after_summary: unknown
  request_id: string | null
  created_at: string
}

function textOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (typeof value === "string") return value
  if (value instanceof Date) return value.toISOString()
  return String(value)
}

function jsonSummary(value: unknown): unknown {
  if (typeof value !== "string") return value ?? null
  try {
    return JSON.parse(value) as unknown
  } catch {
    return value
  }
}

function mapAuditLogRow(row: Row): AdminAuditLog {
  return {
    id: String(row.id ?? ""),
    actor_user_id: textOrNull(row.actor_user_id),
    actor_name: textOrNull(row.actor_name),
    actor_email: textOrNull(row.actor_email),
    action: String(row.action ?? ""),
    target_table: String(row.target_table ?? ""),
    target_id: String(row.target_id ?? ""),
    before_summary: jsonSummary(row.before_summary),
    after_summary: jsonSummary(row.after_summary),
    request_id: textOrNull(row.request_id),
    created_at: textOrNull(row.created_at) ?? "",
  }
}

function requireSuperAdmin(admin: AdminSession): void {
  if (admin.adminRole !== "super_admin") {
    throw new ApiError(403, "forbidden")
  }
}

function isInsufficientPrivilege(error: unknown): boolean {
  if (
    error &&
    typeof error === "object" &&
    (error as { code?: unknown }).code === "42501"
  ) {
    return true
  }
  return error instanceof Error && /permission denied/i.test(error.message)
}

async function runAuditDelete<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    if (isInsufficientPrivilege(error)) {
      throw new ApiError(500, "delete_not_permitted")
    }
    throw error
  }
}

async function listAdminAuditLogs(
  db: Queryable,
  url: URL
): Promise<{
  items: AdminAuditLog[]
  total: number
  page: number
  limit: number
}> {
  const pagination = parsePagination(
    url,
    AUDIT_LOG_DEFAULT_LIMIT,
    AUDIT_LOG_MAX_LIMIT
  )
  const whereValues: unknown[] = []
  const clauses: string[] = []

  const targetTable = parseStringParam(url, "target_table", 100)
  if (targetTable !== null) {
    const param = addParam(whereValues, targetTable)
    clauses.push(`al.target_table = ${param}`)
  }

  const action = parseStringParam(url, "action", 100)
  if (action !== null) {
    const param = addParam(whereValues, action)
    clauses.push(`al.action = ${param}`)
  }

  const search = parseSearch(url)
  if (search !== null) {
    const pattern = addParam(whereValues, `%${search}%`)
    clauses.push(`(al.target_id ILIKE ${pattern} OR al.action ILIKE ${pattern})`)
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : ""
  const listValues = [...whereValues]
  const limitParam = addParam(listValues, pagination.limit)
  const offsetParam = addParam(listValues, pagination.offset)

  const result = await db.query<Row>(
    `
      SELECT
        al.id::text AS id,
        al.actor_user_id::text AS actor_user_id,
        u.display_name AS actor_name,
        u.email AS actor_email,
        al.action,
        al.target_table,
        al.target_id,
        al.before_summary,
        al.after_summary,
        al.request_id,
        al.created_at
      FROM admin_audit_log al
      LEFT JOIN public.app_users u ON u.id = al.actor_user_id
      ${whereSql}
      ORDER BY al.created_at DESC, al.id DESC
      LIMIT ${limitParam} OFFSET ${offsetParam}
    `,
    listValues
  )
  const countResult = await db.query<Row>(
    `
      SELECT count(*)::int AS count
      FROM admin_audit_log al
      ${whereSql}
    `,
    whereValues
  )
  const total = resultCount(countResult.rows, result.rows.length)
  const page = Math.floor(pagination.offset / pagination.limit) + 1
  return {
    items: result.rows.map(mapAuditLogRow),
    total,
    page,
    limit: pagination.limit,
  }
}

async function deleteAdminAuditLog(
  db: Queryable,
  id: string
): Promise<number> {
  return runAuditDelete(async () => {
    const result = await db.query<Row>(
      "DELETE FROM admin_audit_log WHERE id = $1::bigint",
      [id]
    )
    return affectedCount(result)
  })
}

async function deleteAdminAuditLogs(
  db: Queryable,
  ids: string[]
): Promise<number> {
  return runAuditDelete(async () => {
    const result = await db.query<Row>(
      "DELETE FROM admin_audit_log WHERE id = ANY($1::bigint[])",
      [ids]
    )
    return affectedCount(result)
  })
}

async function deleteAllAdminAuditLogs(db: Queryable): Promise<number> {
  return runAuditDelete(async () => {
    const result = await db.query<Row>("DELETE FROM admin_audit_log")
    return affectedCount(result)
  })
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
      OR EXISTS (
        SELECT 1
        FROM podcast_platforms pp_search
        JOIN platforms pf_search ON pf_search.uuid = pp_search.platform_id
        WHERE pp_search.podcast_id = p.id
          AND pf_search.name ILIKE ${pattern}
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

async function insertPodcastPlatformLinks(
  tx: Queryable,
  podcastId: string,
  platformIds: string[]
): Promise<void> {
  const result = await tx.query<Row>(
    `
      INSERT INTO podcast_platforms (podcast_id, platform_id)
      SELECT $1::uuid, t.platform_id
      FROM unnest($2::uuid[]) AS t(platform_id)
      RETURNING podcast_id
    `,
    [podcastId, platformIds]
  )
  expectAffected(result, platformIds.length)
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
        (id, title, cover_art, audio_url,
         audio_sources, cover_art_sources, duration, language, created_at)
      VALUES
        ($1::uuid, $2, $3, $4,
         $5::text[], $6::text[], $7, $8, $9::timestamptz)
      RETURNING id::text AS id
    `,
    [
      id,
      data.title,
      data.cover_art,
      data.audio_url,
      data.audio_sources ?? [],
      data.cover_art_sources ?? [],
      data.duration ?? null,
      data.language ?? null,
      createdAt,
    ]
  )
  expectAffected(insertResult, 1)

  await insertPodcastArtistLinks(tx, id, data.artist_uuids)
  await insertPodcastCategoryLinks(tx, id, data.category_uuids)
  await insertPodcastPlatformLinks(tx, id, data.platform_ids)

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
  if (data.audio_url !== undefined) add("audio_url", data.audio_url)
  if (data.audio_sources !== undefined) {
    add("audio_sources", data.audio_sources, "::text[]")
  }
  if (data.cover_art_sources !== undefined) {
    add("cover_art_sources", data.cover_art_sources, "::text[]")
  }
  if (data.duration !== undefined) add("duration", data.duration ?? null)
  if (data.language !== undefined) add("language", data.language ?? null)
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
  const hasFieldUpdates =
    data.title !== undefined ||
    data.cover_art !== undefined ||
    data.audio_url !== undefined ||
    data.audio_sources !== undefined ||
    data.cover_art_sources !== undefined ||
    data.duration !== undefined ||
    (data.created_at !== undefined &&
      parseOptionalDateToIso(data.created_at) !== null)
  const hasRelationUpdates =
    data.artist_uuids !== undefined ||
    data.category_uuids !== undefined ||
    data.platform_ids !== undefined

  if (!hasFieldUpdates && !hasRelationUpdates) {
    throw new ApiError(400, "invalid_request")
  }

  const before = await selectAdminPodcastById(tx, id)
  if (!before) throw new ApiError(404, "not_found")

  const normalizedData: UpdatePodcastInput = { ...data }
  if (data.audio_sources !== undefined) {
    normalizedData.audio_sources =
      normalizeMirrorUrlList(
        data.audio_sources,
        data.audio_url ?? before.audioUrl
      ) ?? []
  } else if (data.audio_url !== undefined) {
    const cleaned =
      normalizeMirrorUrlList(before.audioSources, data.audio_url) ?? []
    if (!sameStringList(cleaned, before.audioSources)) {
      normalizedData.audio_sources = cleaned
    }
  }
  if (data.cover_art_sources !== undefined) {
    normalizedData.cover_art_sources =
      normalizeMirrorUrlList(
        data.cover_art_sources,
        data.cover_art ?? before.coverArt
      ) ?? []
  } else if (data.cover_art !== undefined) {
    const cleaned =
      normalizeMirrorUrlList(before.coverArtSources, data.cover_art) ?? []
    if (!sameStringList(cleaned, before.coverArtSources)) {
      normalizedData.cover_art_sources = cleaned
    }
  }

  const values: unknown[] = []
  const assignments = buildPodcastAssignments(normalizedData, values)
  const hasNormalizedFieldUpdates = assignments.length > 0

  if (!hasNormalizedFieldUpdates && !hasRelationUpdates) {
    throw new ApiError(400, "invalid_request")
  }

  if (hasNormalizedFieldUpdates) {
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

  if (normalizedData.artist_uuids !== undefined) {
    await tx.query("DELETE FROM podcast_artists WHERE podcast_id = $1::uuid", [
      id,
    ])
    if (normalizedData.artist_uuids.length > 0) {
      await insertPodcastArtistLinks(tx, id, normalizedData.artist_uuids)
    }
  }

  if (normalizedData.category_uuids !== undefined) {
    await tx.query(
      "DELETE FROM podcast_categories WHERE podcast_id = $1::uuid",
      [id]
    )
    if (normalizedData.category_uuids.length > 0) {
      await insertPodcastCategoryLinks(tx, id, normalizedData.category_uuids)
    }
  }

  if (normalizedData.platform_ids !== undefined) {
    await tx.query(
      "DELETE FROM podcast_platforms WHERE podcast_id = $1::uuid",
      [id]
    )
    if (normalizedData.platform_ids.length > 0) {
      await insertPodcastPlatformLinks(tx, id, normalizedData.platform_ids)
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
  await tx.query("DELETE FROM podcast_platforms WHERE podcast_id = $1::uuid", [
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
type CreatePlatformInput = z.infer<typeof createPlatformSchema>
type UpdatePlatformInput = z.infer<typeof updatePlatformSchema>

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
  data: UpdateArtistInput | UpdateCategoryInput | UpdatePlatformInput,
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
/*                              Platform queries                              */
/* -------------------------------------------------------------------------- */

const PLATFORM_SELECT_SQL = `
  SELECT
    t.uuid::text AS uuid,
    t.name,
    t.description,
    t.image_url,
    t.created_at
  FROM platforms t
`

async function selectAdminPlatformById(
  db: Queryable,
  uuid: string
): Promise<AdminPlatform | null> {
  const result = await db.query<Row>(
    `
      ${PLATFORM_SELECT_SQL}
      WHERE t.uuid = $1::uuid
      LIMIT 1
    `,
    [uuid]
  )
  const row = result.rows[0]
  return row ? mapAdminPlatform(row) : null
}

async function listAdminPlatforms(
  db: Queryable,
  url: URL
): Promise<AdminListResult<AdminPlatform>> {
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
      ${PLATFORM_SELECT_SQL}
      ${whereSql}
      ORDER BY ${query.orderBy}, t.uuid ${direction}
      LIMIT ${limitParam} OFFSET ${offsetParam}
    `,
    listValues
  )
  const items = result.rows.map(mapAdminPlatform)
  let count = items.length
  if (query.pagination.paginated) {
    const countResult = await db.query<Row>(
      `
        SELECT count(*)::int AS count
        FROM platforms t
        ${whereSql}
      `,
      whereValues
    )
    count = resultCount(countResult.rows, items.length)
  }
  return { items, count, paginated: query.pagination.paginated }
}

async function createPlatformInTransaction(
  tx: Queryable,
  admin: AdminSession,
  data: CreatePlatformInput,
  requestId: string
): Promise<AdminPlatform> {
  const uuid = data.uuid ?? randomUUID()
  const createdAt =
    parseOptionalDateToIso(data.created_at) ?? new Date().toISOString()
  const insertResult = await tx.query<Row>(
    `
      INSERT INTO platforms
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

  const created = await selectAdminPlatformById(tx, uuid)
  if (!created) throw new ApiError(500, "write_failed")
  await appendAuditLog(
    tx,
    admin,
    "create",
    "platforms",
    uuid,
    null,
    created,
    requestId
  )
  return created
}

async function updatePlatformInTransaction(
  tx: Queryable,
  admin: AdminSession,
  uuid: string,
  data: UpdatePlatformInput,
  requestId: string
): Promise<AdminPlatform> {
  const values: unknown[] = []
  const assignments = buildTaxonomyAssignments(data, values)
  if (assignments.length === 0) throw new ApiError(400, "invalid_request")

  const before = await selectAdminPlatformById(tx, uuid)
  if (!before) throw new ApiError(404, "not_found")

  const idParam = addParam(values, uuid)
  const updateResult = await tx.query<Row>(
    `
      UPDATE platforms
      SET ${assignments.join(", ")}
      WHERE uuid = ${idParam}::uuid
      RETURNING uuid::text AS uuid
    `,
    values
  )
  expectAffected(updateResult, 1)

  const after = await selectAdminPlatformById(tx, uuid)
  if (!after) throw new ApiError(500, "write_failed")
  await appendAuditLog(
    tx,
    admin,
    "update",
    "platforms",
    uuid,
    before,
    after,
    requestId
  )
  return after
}

async function deletePlatformInTransaction(
  tx: Queryable,
  admin: AdminSession,
  uuid: string,
  requestId: string
): Promise<{ success: true; id: string }> {
  const before = await selectAdminPlatformById(tx, uuid)
  if (!before) throw new ApiError(404, "not_found")

  const deleteResult = await tx.query<Row>(
    `
      DELETE FROM platforms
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
    "platforms",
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
    resource !== "categories" &&
    resource !== "platforms"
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
    if (resource === "platforms") {
      return listResponse(
        request,
        appOrigin,
        "platforms",
        await listAdminPlatforms(db, url)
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
  if (resource === "platforms") {
    const data = parseBody(createPlatformSchema, body)
    const created = await runTransaction((tx) =>
      createPlatformInTransaction(tx, admin, data, requestId)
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
    if (resource === "platforms") {
      const platform = await selectAdminPlatformById(db, id)
      if (!platform) throw new ApiError(404, "not_found")
      return jsonResponse(request, appOrigin, platform, 200)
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
    if (resource === "platforms") {
      const result = await runTransaction((tx) =>
        deletePlatformInTransaction(tx, admin, id, requestId)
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
    if (resource === "platforms") {
      const data = parseBody(updatePlatformSchema, body)
      const updated = await runTransaction((tx) =>
        updatePlatformInTransaction(tx, admin, id, data, requestId)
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

async function routeAdminAuditLogs(
  request: Request,
  appOrigin: string,
  url: URL,
  segments: string[],
  db: Queryable,
  admin: AdminSession
): Promise<Response> {
  // GET /api/admin/audit-logs
  if (segments.length === 3) {
    if (request.method === "GET") {
      return jsonResponse(
        request,
        appOrigin,
        await listAdminAuditLogs(db, url),
        200
      )
    }
    if (request.method === "DELETE") {
      requireSuperAdmin(admin)
      const body = await readJsonBody(request)
      parseBody(deleteAllAuditLogsSchema, body)
      // No audit entry is written for deleting audit logs.
      const deletedCount = await deleteAllAdminAuditLogs(db)
      return jsonResponse(request, appOrigin, { deletedCount }, 200)
    }
    return methodNotAllowed(request, appOrigin, "GET, DELETE, OPTIONS")
  }

  // POST /api/admin/audit-logs/bulk-delete
  if (segments.length === 4 && segments[3] === "bulk-delete") {
    if (request.method !== "POST") {
      return methodNotAllowed(request, appOrigin, "POST, OPTIONS")
    }
    requireSuperAdmin(admin)
    const body = await readJsonBody(request)
    const data = parseBody(bulkDeleteAuditLogsSchema, body)
    const ids = [...new Set(data.ids)]
    const deletedCount = await deleteAdminAuditLogs(db, ids)
    return jsonResponse(request, appOrigin, { deletedCount }, 200)
  }

  // DELETE /api/admin/audit-logs/:id
  if (segments.length === 4) {
    if (request.method !== "DELETE") {
      return methodNotAllowed(request, appOrigin, "DELETE, OPTIONS")
    }
    requireSuperAdmin(admin)
    const id = segments[3]
    if (!isPositiveIntegerId(id)) throw new ApiError(400, "invalid_id")
    const deletedCount = await deleteAdminAuditLog(db, id)
    if (deletedCount === 0) throw new ApiError(404, "not_found")
    return jsonResponse(request, appOrigin, { deletedCount, id }, 200)
  }

  throw new ApiError(404, "not_found")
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

    if (segments[2] === "audit-logs") {
      return await routeAdminAuditLogs(
        request,
        appOrigin,
        url,
        segments,
        db,
        admin
      )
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
