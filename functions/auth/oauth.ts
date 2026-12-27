import process from "node:process"
import type { AuthConfig } from "./config"
import {
  getLoginCookieName,
  getSessionCookieName,
  isSecureLoginCookie,
  LOGIN_COOKIE_MAX_AGE_SECONDS,
  parseCookieHeader,
  serializeClearedLoginCookie,
  serializeLoginCookie,
  serializeSessionCookie,
} from "./cookies"
import {
  createPkcePair,
  randomToken,
  randomUuid,
  sha256,
  timingSafeEqualString,
} from "./crypto"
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
const MAX_LOGIN_COOKIE_LENGTH = 4096
const MAX_PROVIDER_ERROR_BODY_LENGTH = 8192

export const AUTH_CODE_PATTERN = /^[0-9a-f]{64}$/
export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const PKCE_VERIFIER_PATTERN = /^[A-Za-z0-9._~-]{43,128}$/
const PROVIDER_ERROR_CODE_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/

type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit
) => Promise<Response>

export interface MnrProfile {
  subject: string
  email: string
  displayName: string
  avatarUrl: string | null
}

interface LoginCookiePayload {
  state: string
  code_verifier: string
  return_to: string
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

function parseHttpsAvatarUrl(value: unknown): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > 2048) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== "https:" || !parsed.hostname) return null
  } catch {
    return null
  }
  return trimmed
}

/**
 * Reads only the strictly validated, non-sensitive profile fields from the MNR
 * token response. `access_token` and `expired_at` are never read, persisted,
 * logged, or returned. MNR role claims are ignored; admin authority comes from
 * admin_memberships in Postgres.
 */
export function extractProfile(payload: unknown): MnrProfile | null {
  if (!isRecord(payload)) return null
  const user = payload.user
  if (!isRecord(user)) return null

  if (typeof user.id !== "string" || !UUID_PATTERN.test(user.id)) return null
  if (typeof user.email !== "string") return null
  const email = user.email.trim()
  if (!email || email.length > 320) return null
  if (typeof user.name !== "string") return null
  const name = user.name.trim().slice(0, 512)

  return {
    subject: user.id,
    email,
    displayName: name || email,
    avatarUrl: parseHttpsAvatarUrl(user.avatar),
  }
}

function encodeLoginCookie(payload: LoginCookiePayload): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url")
}

function decodeLoginCookie(raw: string | null): LoginCookiePayload | null {
  if (!raw || raw.length > MAX_LOGIN_COOKIE_LENGTH) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"))
  } catch {
    return null
  }
  if (!isRecord(parsed)) return null
  const { state, code_verifier: codeVerifier, return_to: returnTo } = parsed
  if (
    typeof state !== "string" ||
    state.length === 0 ||
    state.length > MAX_STATE_LENGTH
  ) {
    return null
  }
  if (
    typeof codeVerifier !== "string" ||
    !PKCE_VERIFIER_PATTERN.test(codeVerifier)
  ) {
    return null
  }
  if (
    typeof returnTo !== "string" ||
    returnTo.length === 0 ||
    returnTo.length > 2048
  ) {
    return null
  }
  return { state, code_verifier: codeVerifier, return_to: returnTo }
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

  const form = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    client_id: config.mnrClientId,
    client_secret: config.mnrClientSecret,
    redirect_uri: config.mnrRedirectUri,
    code_verifier: codeVerifier,
  })

  let payload: unknown
  try {
    let response: Response
    try {
      response = await fetchImpl(`${config.mnrIdUrl}/api/oauth/token`, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: form.toString(),
        redirect: "error",
        signal: controller.signal,
      })
    } catch {
      logAuthEvent("mnr_token_exchange_failed", { reason: "network" })
      return null
    }

    if (!response.ok) {
      // Only a whitelisted error code from a bounded JSON body is logged.
      // The raw body, code, verifier, secret, and access_token never are.
      let errorCode: string | null = null
      try {
        const text = await response.text()
        if (text.length <= MAX_PROVIDER_ERROR_BODY_LENGTH) {
          const parsed: unknown = JSON.parse(text)
          if (
            isRecord(parsed) &&
            typeof parsed.error === "string" &&
            PROVIDER_ERROR_CODE_PATTERN.test(parsed.error)
          ) {
            errorCode = parsed.error
          }
        }
      } catch {
        // The error body is discarded and never logged.
      }
      logAuthEvent("mnr_token_exchange_failed", {
        status: response.status,
        error: errorCode,
      })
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

const ERROR_MESSAGES: Record<string, { title: string; message: string }> = {
  invalid_callback: {
    title: "Sign-in failed",
    message: "The sign-in response was not valid.",
  },
  invalid_state: {
    title: "Sign-in expired",
    message: "Your sign-in session expired or was not recognized.",
  },
  access_denied: {
    title: "Sign-in cancelled",
    message: "Sign-in was cancelled. You can try again.",
  },
  token_exchange_failed: {
    title: "Sign-in failed",
    message: "Sign-in with MNR ID could not be completed.",
  },
  account_disabled: {
    title: "Account disabled",
    message: "This account is disabled.",
  },
  oauth_error: {
    title: "Sign-in failed",
    message: "Sign-in could not be completed.",
  },
}

function errorPageResponse(
  code: string,
  status: number,
  extraHeaders?: HeadersInit
): Response {
  const entry = ERROR_MESSAGES[code] ?? ERROR_MESSAGES.oauth_error
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${entry.title}</title>
<style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif;background:#f5f5f5;color:#1a1a1a}
main{max-width:22rem;margin:1rem;padding:1.5rem;text-align:center;background:#fff;border:1px solid #ddd;border-radius:8px}
h1{font-size:1.25rem;margin:0 0 .75rem}
p{margin:0 0 1rem;color:#444}
a{display:inline-block;padding:.5rem 1rem;border-radius:6px;background:#1a1a1a;color:#fff;text-decoration:none}
</style>
</head>
<body>
<main>
<h1>${entry.title}</h1>
<p>${entry.message}</p>
<a href="/api/auth/mnr/start">Try again</a>
</main>
</body>
</html>`
  const headers = new Headers(extraHeaders)
  headers.set("Content-Type", "text/html; charset=utf-8")
  headers.set("Cache-Control", "no-store")
  headers.set("X-Content-Type-Options", "nosniff")
  headers.set("Referrer-Policy", "no-referrer")
  return new Response(html, { status, headers })
}

export async function handleStart(
  request: Request,
  config: AuthConfig,
  env: NodeJS.ProcessEnv = process.env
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

  const cookieName = getLoginCookieName(config.appOrigin, env)
  const secure = isSecureLoginCookie(config.appOrigin, env)
  const loginCookie = serializeLoginCookie(
    cookieName,
    encodeLoginCookie({
      state,
      code_verifier: verifier,
      return_to: returnTo,
    }),
    secure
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
    302,
    { "Set-Cookie": loginCookie }
  )
}

export async function handleCallback(
  request: Request,
  config: AuthConfig,
  db: Queryable,
  fetchImpl: FetchLike = fetch,
  env: NodeJS.ProcessEnv = process.env
): Promise<Response> {
  const url = new URL(request.url)

  // Always read and immediately clear the login transaction cookie, whatever
  // the outcome of this callback. The cookie binds state, PKCE verifier, and
  // return_to to this browser, so a state from another browser is rejected.
  const cookies = parseCookieHeader(request.headers.get("cookie"))
  const loginCookieName = getLoginCookieName(config.appOrigin, env)
  const loginCookieSecure = isSecureLoginCookie(config.appOrigin, env)
  const loginCookie = decodeLoginCookie(cookies.get(loginCookieName) ?? null)
  const clearLoginCookie = serializeClearedLoginCookie(
    loginCookieName,
    loginCookieSecure
  )
  const withClear = (extra?: HeadersInit): Headers => {
    const headers = new Headers(extra)
    headers.append("Set-Cookie", clearLoginCookie)
    return headers
  }
  const fail = (code: string, status: number): Response =>
    errorPageResponse(code, status, withClear())

  const state = url.searchParams.get("state")
  const cookieState = loginCookie?.state ?? null
  if (
    !cookieState ||
    !state ||
    state.length > MAX_STATE_LENGTH ||
    !timingSafeEqualString(cookieState, state)
  ) {
    logAuthEvent("oauth_state_rejected")
    return fail("invalid_state", 400)
  }

  const errorParam = url.searchParams.get("error")
  const errorDescription = url.searchParams.get("error_description")
  if (
    (errorParam !== null && errorParam.trim() !== "") ||
    (errorDescription !== null && errorDescription.trim() !== "")
  ) {
    // Only a normalized code selects the generic page; the provider's
    // error_description is never reflected or logged.
    const code =
      errorParam && errorParam.trim() === "access_denied"
        ? "access_denied"
        : "oauth_error"
    logAuthEvent("oauth_provider_error", { error: sanitizeErrorCode(code) })
    return fail(code, 400)
  }

  const code = url.searchParams.get("code")
  if (
    !code ||
    code.length > MAX_AUTH_CODE_LENGTH ||
    !AUTH_CODE_PATTERN.test(code)
  ) {
    logAuthEvent("oauth_invalid_callback")
    return fail("invalid_callback", 400)
  }

  if (!loginCookie) {
    logAuthEvent("oauth_state_rejected")
    return fail("invalid_state", 400)
  }

  const profile = await exchangeAuthorizationCode(
    config,
    code,
    loginCookie.code_verifier,
    fetchImpl
  )
  if (!profile) {
    return fail("token_exchange_failed", 502)
  }

  // Upsert keyed by (issuer, subject). status is deliberately NOT updated on
  // conflict: a disabled account stays disabled and cannot be reactivated by
  // signing in again.
  const upserted = await db.query<UserRow>(
    `
      INSERT INTO app_users
        (id, issuer, subject, email, display_name, avatar_url, status, created_at, updated_at)
      VALUES ($1, $2, $3, $4, $5, $6, 'active', now(), now())
      ON CONFLICT (issuer, subject) DO UPDATE
      SET email = EXCLUDED.email,
          display_name = EXCLUDED.display_name,
          avatar_url = EXCLUDED.avatar_url,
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
    ]
  )
  const user = upserted.rows[0]
  if (!user || user.status !== "active") {
    return fail("account_disabled", 403)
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

  const cookieName = getSessionCookieName(env)
  const setCookie = serializeSessionCookie(cookieName, sessionToken, ttlSeconds)

  const returnTo =
    normalizeReturnTo(loginCookie.return_to, config.appOrigin) ?? "/"
  const destination = new URL(returnTo, config.appOrigin)
  if (destination.origin !== config.appOrigin) {
    destination.href = new URL("/", config.appOrigin).toString()
  }

  const headers = new Headers()
  headers.append("Set-Cookie", setCookie)
  headers.append("Set-Cookie", clearLoginCookie)

  return redirectResponse(
    request,
    config.appOrigin,
    destination.toString(),
    302,
    headers
  )
}

export { LOGIN_COOKIE_MAX_AGE_SECONDS }
