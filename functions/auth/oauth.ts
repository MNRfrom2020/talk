import type { AuthConfig } from "./config"
import { getSessionCookieName, serializeSessionCookie } from "./cookies"
import { createPkcePair, randomToken, randomUuid, sha256 } from "./crypto"
import type { Queryable } from "./db"
import {
  jsonResponse,
  logAuthEvent,
  normalizeReturnTo,
  redirectResponse,
  sanitizeErrorCode,
} from "./http"
import {
  ADMIN_SESSION_TTL_SECONDS,
  NORMAL_SESSION_TTL_SECONDS,
} from "./session"

const TOKEN_EXCHANGE_TIMEOUT_MS = 10_000
const MAX_AUTH_CODE_LENGTH = 8192
const MAX_STATE_LENGTH = 4096

type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit
) => Promise<Response>

interface MnrProfile {
  subject: string
  email: string | null
  displayName: string
  avatarUrl: string | null
  expiredAt: string | null
}

interface ConsumedTransactionRow {
  code_verifier: string | null
  return_to: string | null
}

interface UserRow {
  id: string
  status: string | null
}

interface AdminRoleRow {
  role: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function readOptionalString(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (!trimmed) return null
  return trimmed.length > maxLength ? trimmed.slice(0, maxLength) : trimmed
}

function parseExpiredAt(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    const milliseconds =
      Math.abs(value) < 1_000_000_000_000 ? value * 1000 : value
    const date = new Date(milliseconds)
    return Number.isNaN(date.getTime()) ? null : date.toISOString()
  }
  if (typeof value !== "string") return null

  const trimmed = value.trim()
  if (!trimmed || trimmed.length > 64) return null
  const date = new Date(trimmed)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

/**
 * Reads only the non-sensitive profile fields from the MNR token response.
 * access_token is intentionally never read, persisted, logged, or returned.
 * MNR's role/expired_at claims are metadata only; admin authority comes from
 * admin_memberships in Postgres.
 */
function extractProfile(payload: unknown): MnrProfile | null {
  if (!isRecord(payload)) return null
  const user = payload.user
  if (!isRecord(user)) return null

  const rawId = user.id
  if (typeof rawId !== "string" && typeof rawId !== "number") return null
  const subject = String(rawId)
  if (!subject.trim() || subject.length > 512) return null

  const email = readOptionalString(user.email, 320)
  const name = readOptionalString(user.name, 512)
  const avatarUrl = readOptionalString(user.avatar, 2048)

  return {
    subject,
    email,
    // Keep the profile displayable even if MNR omits the optional name.
    displayName: name ?? email ?? subject,
    avatarUrl,
    expiredAt: parseExpiredAt(user.expired_at),
  }
}

async function exchangeAuthorizationCode(
  config: AuthConfig,
  code: string,
  codeVerifier: string,
  fetchImpl: FetchLike
): Promise<MnrProfile | null> {
  const controller = new AbortController()
  const timeout = setTimeout(
    () => controller.abort(),
    TOKEN_EXCHANGE_TIMEOUT_MS
  )

  let payload: unknown
  try {
    let response: Response
    try {
      response = await fetchImpl(`${config.mnrIdUrl}/api/oauth/token`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          grant_type: "authorization_code",
          code,
          client_id: config.mnrClientId,
          client_secret: config.mnrClientSecret,
          redirect_uri: config.mnrRedirectUri,
          code_verifier: codeVerifier,
        }),
        redirect: "error",
        signal: controller.signal,
      })
    } catch {
      logAuthEvent("mnr_token_exchange_failed", { reason: "network" })
      return null
    }

    if (!response.ok) {
      logAuthEvent("mnr_token_exchange_failed", { status: response.status })
      try {
        await response.body?.cancel()
      } catch {
        // The error body is intentionally discarded and never logged.
      }
      return null
    }

    try {
      payload = await response.json()
    } catch {
      logAuthEvent("mnr_token_exchange_failed", { reason: "invalid_json" })
      return null
    }
  } finally {
    clearTimeout(timeout)
  }

  const profile = extractProfile(payload)
  if (!profile) {
    logAuthEvent("mnr_token_exchange_failed", { reason: "invalid_profile" })
    return null
  }
  return profile
}

function loginErrorRedirect(
  request: Request,
  config: AuthConfig,
  rawError: string | null
): Response {
  const errorCode = sanitizeErrorCode(rawError)
  const loginUrl = new URL("/login", config.appOrigin)
  loginUrl.searchParams.set("error", errorCode)
  return redirectResponse(request, config.appOrigin, loginUrl.toString(), 302)
}

export async function handleStart(
  request: Request,
  config: AuthConfig,
  db: Queryable
): Promise<Response> {
  const url = new URL(request.url)
  const returnTo = normalizeReturnTo(
    url.searchParams.get("return_to"),
    config.appOrigin
  )
  if (returnTo === null) {
    return jsonResponse(
      request,
      config.appOrigin,
      { error: "invalid_return_to" },
      400
    )
  }

  const state = randomToken()
  const { verifier, challenge } = createPkcePair()
  const stateHash = sha256(state)

  await db.query(
    `
      INSERT INTO oauth_transactions
        (state_hash, code_verifier, return_to, created_at, expires_at)
      VALUES ($1, $2, $3, now(), now() + interval '10 minutes')
    `,
    [stateHash, verifier, returnTo]
  )

  const authorizeUrl = new URL(`${config.mnrIdUrl}/auth/authorize`)
  authorizeUrl.searchParams.set("response_type", "code")
  authorizeUrl.searchParams.set("client_id", config.mnrClientId)
  authorizeUrl.searchParams.set("redirect_uri", config.mnrRedirectUri)
  authorizeUrl.searchParams.set("state", state)
  authorizeUrl.searchParams.set("code_challenge", challenge)
  authorizeUrl.searchParams.set("code_challenge_method", "S256")

  return redirectResponse(
    request,
    config.appOrigin,
    authorizeUrl.toString(),
    302
  )
}

export async function handleCallback(
  request: Request,
  config: AuthConfig,
  db: Queryable,
  fetchImpl: FetchLike = fetch
): Promise<Response> {
  const url = new URL(request.url)
  const errorParam = url.searchParams.get("error")
  const errorDescription = url.searchParams.get("error_description")

  if (
    (errorParam !== null && errorParam.trim() !== "") ||
    (errorDescription !== null && errorDescription.trim() !== "")
  ) {
    // Only the normalized error code reaches the redirect URL. The provider's
    // error_description is never reflected or logged.
    const code = sanitizeErrorCode(
      errorParam && errorParam.trim() !== "" ? errorParam : "oauth_error"
    )
    logAuthEvent("oauth_provider_error", { error: code })
    return loginErrorRedirect(request, config, code)
  }

  const code = url.searchParams.get("code")
  const state = url.searchParams.get("state")
  if (
    !code ||
    !state ||
    code.length > MAX_AUTH_CODE_LENGTH ||
    state.length > MAX_STATE_LENGTH
  ) {
    return jsonResponse(
      request,
      config.appOrigin,
      { error: "invalid_callback" },
      400
    )
  }

  // Atomically consume the one-time state row. Missing, expired, and replayed
  // states all yield no row and are rejected with 400.
  const stateHash = sha256(state)
  const consumed = await db.query<ConsumedTransactionRow>(
    `
      UPDATE oauth_transactions
      SET consumed_at = now()
      WHERE state_hash = $1
        AND consumed_at IS NULL
        AND expires_at > now()
      RETURNING code_verifier, return_to
    `,
    [stateHash]
  )
  const transaction = consumed.rows[0]
  if (!transaction) {
    logAuthEvent("oauth_state_rejected")
    return jsonResponse(
      request,
      config.appOrigin,
      { error: "invalid_state" },
      400
    )
  }

  if (
    typeof transaction.code_verifier !== "string" ||
    transaction.code_verifier.length === 0
  ) {
    return jsonResponse(
      request,
      config.appOrigin,
      { error: "token_exchange_failed" },
      502
    )
  }

  const profile = await exchangeAuthorizationCode(
    config,
    code,
    transaction.code_verifier,
    fetchImpl
  )
  if (!profile) {
    return jsonResponse(
      request,
      config.appOrigin,
      { error: "token_exchange_failed" },
      502
    )
  }

  // Upsert keyed by (issuer, subject). status is deliberately NOT updated on
  // conflict: a disabled account stays disabled and cannot be reactivated by
  // signing in again.
  const upserted = await db.query<UserRow>(
    `
      INSERT INTO app_users
        (id, issuer, subject, email, display_name, avatar_url, status, mnr_expired_at, created_at, updated_at)
      VALUES ($1, $2, $3, $4, $5, $6, 'active', $7::timestamptz, now(), now())
      ON CONFLICT (issuer, subject) DO UPDATE
      SET email = EXCLUDED.email,
          display_name = EXCLUDED.display_name,
          avatar_url = EXCLUDED.avatar_url,
          mnr_expired_at = EXCLUDED.mnr_expired_at,
          updated_at = now()
      RETURNING id::text AS id, status
    `,
    [
      randomUuid(),
      config.mnrIssuer,
      profile.subject,
      profile.email,
      profile.displayName,
      profile.avatarUrl,
      profile.expiredAt,
    ]
  )
  const user = upserted.rows[0]
  if (!user || user.status !== "active") {
    return jsonResponse(
      request,
      config.appOrigin,
      { error: "account_disabled" },
      403
    )
  }

  // Admin status is determined only from Postgres memberships (never from MNR
  // role claims). Active admins receive a shorter 24-hour session TTL.
  const membership = await db.query<AdminRoleRow>(
    `
      SELECT role
      FROM admin_memberships
      WHERE user_id = $1
        AND active = true
        AND revoked_at IS NULL
        AND (expires_at IS NULL OR expires_at > now())
        AND role IN ('super_admin', 'editor')
      ORDER BY
        CASE WHEN role = 'super_admin' THEN 0 ELSE 1 END,
        created_at ASC
      LIMIT 1
    `,
    [user.id]
  )
  const isAdmin = membership.rows.length > 0
  const ttlSeconds = isAdmin
    ? ADMIN_SESSION_TTL_SECONDS
    : NORMAL_SESSION_TTL_SECONDS

  const sessionToken = randomToken()
  const sessionHash = sha256(sessionToken)
  await db.query(
    `
      INSERT INTO app_sessions
        (token_hash, user_id, created_at, last_seen_at, expires_at)
      VALUES ($1, $2, now(), now(), now() + ($3::int * interval '1 second'))
    `,
    [sessionHash, user.id, ttlSeconds]
  )

  const cookieName = getSessionCookieName()
  const setCookie = serializeSessionCookie(cookieName, sessionToken, ttlSeconds)

  const returnTo =
    normalizeReturnTo(transaction.return_to, config.appOrigin) ?? "/"
  const destination = new URL(returnTo, config.appOrigin)
  if (destination.origin !== config.appOrigin) {
    destination.href = new URL("/", config.appOrigin).toString()
  }

  return redirectResponse(
    request,
    config.appOrigin,
    destination.toString(),
    302,
    {
      "Set-Cookie": setCookie,
    }
  )
}
