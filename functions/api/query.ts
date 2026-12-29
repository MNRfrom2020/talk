import { ApiError } from "./http"
import { isUuid } from "./validation"

export interface Pagination {
  limit: number
  offset: number
  paginated: boolean
}

function parseInteger(raw: string, label: string): number {
  if (!/^\d+$/.test(raw)) {
    throw new ApiError(400, "invalid_query")
  }
  const value = Number(raw)
  if (!Number.isSafeInteger(value)) {
    throw new ApiError(400, "invalid_query")
  }
  void label
  return value
}

export function parsePagination(
  url: URL,
  defaultLimit: number,
  maxLimit: number
): Pagination {
  const params = url.searchParams
  const paginated =
    params.has("page") || params.has("limit") || params.has("offset")

  let limit = defaultLimit
  const limitRaw = params.get("limit")
  if (limitRaw !== null) {
    const parsed = parseInteger(limitRaw, "limit")
    if (parsed < 1 || parsed > maxLimit) {
      throw new ApiError(400, "invalid_query")
    }
    limit = parsed
  }

  let offset = 0
  const offsetRaw = params.get("offset")
  if (offsetRaw !== null) {
    offset = parseInteger(offsetRaw, "offset")
  } else {
    const pageRaw = params.get("page")
    if (pageRaw !== null) {
      const page = parseInteger(pageRaw, "page")
      if (page < 1) throw new ApiError(400, "invalid_query")
      offset = (page - 1) * limit
      if (!Number.isSafeInteger(offset) || offset < 0) {
        throw new ApiError(400, "invalid_query")
      }
    }
  }

  return { limit, offset, paginated }
}

export function parseSearch(url: URL, names = ["search", "q"]): string | null {
  for (const name of names) {
    const raw = url.searchParams.get(name)
    if (raw === null) continue
    const trimmed = raw.trim()
    if (trimmed.length > 200) {
      throw new ApiError(400, "invalid_query")
    }
    if (trimmed) return trimmed.normalize("NFC").replace(/\s+/g, " ")
  }
  return null
}

export function parseSort(url: URL, columns: Record<string, string>): string {
  const raw = (
    url.searchParams.get("sort_by") ??
    url.searchParams.get("sort") ??
    "created_at"
  ).trim()
  const column = columns[raw]
  if (!column) throw new ApiError(400, "invalid_query")

  const rawOrder = (url.searchParams.get("order") ?? "desc")
    .trim()
    .toLowerCase()
  if (rawOrder !== "asc" && rawOrder !== "desc") {
    throw new ApiError(400, "invalid_query")
  }

  return `${column} ${rawOrder.toUpperCase()}`
}

export function parseOptionalUuidParam(url: URL, name: string): string | null {
  const raw = url.searchParams.get(name)
  if (raw === null) return null
  const value = raw.trim()
  if (!value) throw new ApiError(400, "invalid_query")
  if (!isUuid(value)) throw new ApiError(400, "invalid_query")
  return value
}

export function parseStringParam(
  url: URL,
  name: string,
  maxLength = 500
): string | null {
  const raw = url.searchParams.get(name)
  if (raw === null) return null
  const value = raw.trim()
  if (!value) return null
  if (value.length > maxLength) throw new ApiError(400, "invalid_query")
  return value
}

export function parseUuidCsvParam(url: URL, name: string): string[] | null {
  const raw = url.searchParams.get(name)
  if (raw === null) return null
  const entries = raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
  if (entries.length > 500) throw new ApiError(400, "invalid_query")
  for (const entry of entries) {
    if (!isUuid(entry)) throw new ApiError(400, "invalid_query")
  }
  return entries
}

export function resultCount(
  rows: Record<string, unknown>[],
  fallback: number
): number {
  const raw = rows[0]?.count
  if (typeof raw === "number" && Number.isFinite(raw)) return raw
  if (typeof raw === "string" && raw.trim() !== "") {
    const parsed = Number(raw)
    if (Number.isFinite(parsed)) return parsed
  }
  return fallback
}
