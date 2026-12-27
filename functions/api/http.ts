import { ConfigError } from "../auth/config"
import {
  AuthError,
  jsonResponse,
  logAuthEvent,
  safeErrorCode,
} from "../auth/http"

export { jsonResponse, methodNotAllowed } from "../auth/http"

export const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"])
export const MAX_JSON_BODY_BYTES = 1_000_000

export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string) {
    super(code)
    this.name = "ApiError"
    this.status = status
    this.code = code
  }
}

function errorCode(error: unknown): string | null {
  if (!error || typeof error !== "object") return null
  const code = (error as { code?: unknown }).code
  return typeof code === "string" ? code : null
}

function mapDatabaseError(
  error: unknown
): { status: number; code: string } | null {
  switch (errorCode(error)) {
    case "23505":
      return { status: 409, code: "conflict" }
    case "23503":
      return { status: 400, code: "invalid_reference" }
    case "23502":
    case "23514":
      return { status: 400, code: "invalid_request" }
    case "22P02":
      return { status: 400, code: "invalid_input" }
    default:
      return null
  }
}

export function apiErrorResponse(
  request: Request,
  appOrigin: string,
  error: unknown,
  event = "api_request_failed"
): Response {
  if (error instanceof ConfigError) {
    logAuthEvent("api_config_error", { code: error.code })
    return jsonResponse(
      request,
      appOrigin,
      { error: "server_configuration_error" },
      500
    )
  }
  if (error instanceof ApiError) {
    return jsonResponse(request, appOrigin, { error: error.code }, error.status)
  }
  if (error instanceof AuthError) {
    return jsonResponse(request, appOrigin, { error: error.code }, error.status)
  }

  const databaseError = mapDatabaseError(error)
  if (databaseError) {
    logAuthEvent(event, { code: errorCode(error) ?? "database" })
    return jsonResponse(
      request,
      appOrigin,
      { error: databaseError.code },
      databaseError.status
    )
  }

  logAuthEvent(event, { code: safeErrorCode(error) })
  return jsonResponse(request, appOrigin, { error: "internal_error" }, 500)
}

export async function readJsonBody(
  request: Request,
  maxBytes = MAX_JSON_BODY_BYTES
): Promise<unknown> {
  const declaredLength = request.headers.get("content-length")
  if (declaredLength !== null) {
    const parsedLength = Number(declaredLength)
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      throw new ApiError(413, "payload_too_large")
    }
  }

  let text: string
  try {
    text = await request.text()
  } catch {
    throw new ApiError(400, "invalid_json")
  }
  if (text.length > maxBytes) throw new ApiError(413, "payload_too_large")
  if (!text.trim()) throw new ApiError(400, "invalid_json")

  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new ApiError(400, "invalid_json")
  }
}

export function decodePathSegments(pathname: string): string[] {
  return pathname
    .split("/")
    .filter(Boolean)
    .map((segment) => {
      try {
        return decodeURIComponent(segment)
      } catch {
        throw new ApiError(400, "invalid_path")
      }
    })
}
