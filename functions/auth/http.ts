export class AuthError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string) {
    super(code)
    this.name = "AuthError"
    this.status = status
    this.code = code
  }
}

const MAX_RETURN_TO_LENGTH = 2048

function hasControlChars(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

function appendVary(headers: Headers, value: string): void {
  const current = headers.get("Vary")
  if (!current) {
    headers.set("Vary", value)
    return
  }
  const entries = current.split(",").map((entry) => entry.trim().toLowerCase())
  if (!entries.includes(value.toLowerCase())) {
    headers.set("Vary", `${current}, ${value}`)
  }
}

/**
 * Adds credentialed CORS headers only for the exact configured frontend
 * origin. No wildcard is ever emitted.
 */
export function applyCorsHeaders(
  headers: Headers,
  request: Request,
  appOrigin: string
): void {
  appendVary(headers, "Origin")
  const origin = request.headers.get("origin")
  if (origin && origin === appOrigin) {
    headers.set("Access-Control-Allow-Origin", appOrigin)
    headers.set("Access-Control-Allow-Credentials", "true")
  }
}

export function jsonResponse(
  request: Request,
  appOrigin: string | null,
  body: unknown,
  status = 200,
  extraHeaders?: HeadersInit
): Response {
  const headers = new Headers(extraHeaders)
  headers.set("Content-Type", "application/json; charset=utf-8")
  if (!headers.has("Cache-Control")) headers.set("Cache-Control", "no-store")
  headers.set("X-Content-Type-Options", "nosniff")
  appendVary(headers, "Origin")
  if (appOrigin) applyCorsHeaders(headers, request, appOrigin)

  return new Response(JSON.stringify(body), { status, headers })
}

export function redirectResponse(
  request: Request,
  appOrigin: string,
  location: string,
  status = 302,
  extraHeaders?: HeadersInit
): Response {
  const headers = new Headers(extraHeaders)
  headers.set("Location", location)
  headers.set("Cache-Control", "no-store")
  headers.set("X-Content-Type-Options", "nosniff")
  headers.set("Referrer-Policy", "no-referrer")
  applyCorsHeaders(headers, request, appOrigin)

  return new Response(null, { status, headers })
}

export function noContentResponse(
  request: Request,
  appOrigin: string,
  extraHeaders?: HeadersInit
): Response {
  const headers = new Headers(extraHeaders)
  headers.set("Cache-Control", "no-store")
  headers.set("X-Content-Type-Options", "nosniff")
  applyCorsHeaders(headers, request, appOrigin)

  return new Response(null, { status: 204, headers })
}

export function preflightResponse(
  request: Request,
  appOrigin: string | null
): Response {
  const headers = new Headers()
  headers.set("Cache-Control", "no-store")
  headers.set(
    "Access-Control-Allow-Methods",
    "GET, POST, PUT, PATCH, DELETE, OPTIONS"
  )
  headers.set("Access-Control-Allow-Headers", "Content-Type, X-Request-Id")
  headers.set("Access-Control-Max-Age", "600")
  appendVary(headers, "Origin")
  if (appOrigin) applyCorsHeaders(headers, request, appOrigin)

  return new Response(null, { status: 204, headers })
}

export function methodNotAllowed(
  request: Request,
  appOrigin: string,
  allow: string
): Response {
  return jsonResponse(
    request,
    appOrigin,
    { error: "method_not_allowed" },
    405,
    { Allow: allow }
  )
}

/**
 * Accepts only an origin-relative path. External URLs, protocol-relative
 * URLs, backslashes, control characters, and encoded path tricks are rejected.
 * An absent or empty value means the home page "/".
 */
export function normalizeReturnTo(
  raw: string | null,
  appOrigin: string
): string | null {
  if (raw === null || raw === "") return "/"
  if (typeof raw !== "string") return null
  if (raw.length > MAX_RETURN_TO_LENGTH) return null
  if (
    !raw.startsWith("/") ||
    raw.startsWith("//") ||
    raw.startsWith("/\\") ||
    raw.includes("\\") ||
    hasControlChars(raw)
  ) {
    return null
  }

  // Inspect a few decoding layers so encoded slash/backslash/control tricks
  // cannot turn a relative path into another origin downstream.
  let decoded = raw
  for (let i = 0; i < 3; i += 1) {
    let next: string
    try {
      next = decodeURIComponent(decoded)
    } catch {
      break
    }
    if (next === decoded) break
    decoded = next
    if (
      decoded.startsWith("//") ||
      decoded.includes("\\") ||
      hasControlChars(decoded)
    ) {
      return null
    }
  }

  let parsed: URL
  try {
    parsed = new URL(raw, appOrigin)
  } catch {
    return null
  }
  if (parsed.origin !== appOrigin) return null

  const normalized = `${parsed.pathname}${parsed.search}${parsed.hash}`
  if (
    !normalized.startsWith("/") ||
    normalized.startsWith("//") ||
    normalized.includes("\\") ||
    hasControlChars(normalized)
  ) {
    return null
  }
  return normalized
}

/** Maps provider error codes to a conservative URL-safe value. */
export function sanitizeErrorCode(raw: string | null): string {
  if (!raw) return "oauth_error"
  const trimmed = raw.trim()
  if (/^[A-Za-z0-9._-]{1,64}$/.test(trimmed)) return trimmed
  return "oauth_error"
}

/** Extracts only a non-sensitive diagnostic code for logs. */
export function safeErrorCode(error: unknown): string {
  if (error && typeof error === "object") {
    const code = (error as { code?: unknown }).code
    if (typeof code === "string" && /^[A-Za-z0-9_.-]{1,32}$/.test(code)) {
      return code
    }
    const name = (error as { name?: unknown }).name
    if (
      typeof name === "string" &&
      /^(TypeError|RangeError|SyntaxError|Error|AbortError)$/.test(name)
    ) {
      return name
    }
  }
  return "unknown"
}

/**
 * PII-free structured logging helper. Event names, safe codes, HTTP statuses,
 * and booleans only: never tokens, cookies, emails, state/code, or verifiers.
 */
export function logAuthEvent(
  event: string,
  details?: Record<string, string | number | boolean | null>
): void {
  const safeEvent = /^[A-Za-z0-9_.-]{1,64}$/.test(event) ? event : "auth_event"
  if (!details) {
    console.error(`[auth] ${safeEvent}`)
    return
  }

  const safeDetails: Record<string, string | number | boolean | null> = {}
  for (const [key, value] of Object.entries(details)) {
    if (!/^[A-Za-z0-9_]{1,32}$/.test(key)) continue
    if (typeof value === "number" && Number.isFinite(value)) {
      safeDetails[key] = value
    } else if (typeof value === "boolean" || value === null) {
      safeDetails[key] = value
    } else if (
      typeof value === "string" &&
      /^[A-Za-z0-9_.-]{1,64}$/.test(value)
    ) {
      safeDetails[key] = value
    }
  }
  console.error(`[auth] ${safeEvent}`, JSON.stringify(safeDetails))
}
