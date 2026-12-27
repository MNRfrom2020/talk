import process from "node:process"
import {
  getSessionCookieName,
  parseCookieHeader,
  serializeClearedSessionCookie,
} from "./cookies"
import { sha256 } from "./crypto"
import { type Queryable, getPool } from "./db"
import { AuthError, jsonResponse, noContentResponse } from "./http"

export const ALLOWED_ADMIN_ROLES = ["super_admin", "editor"] as const
export type AdminRole = (typeof ALLOWED_ADMIN_ROLES)[number]

export const NORMAL_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60
export const ADMIN_SESSION_TTL_SECONDS = 24 * 60 * 60

const MAX_SESSION_TOKEN_LENGTH = 4096

export interface SessionUser {
  id: string
  email: string | null
  displayName: string | null
  avatarUrl: string | null
  isAdmin: boolean
  adminRole: AdminRole | null
}

export type AdminSession = SessionUser & {
  isAdmin: true
  adminRole: AdminRole
}

interface SessionRow {
  id: string
  email: string | null
  display_name: string | null
  avatar_url: string | null
  admin_role: string | null
}

const SESSION_LOOKUP_SQL = `
  SELECT
    u.id::text AS id,
    u.email,
    u.display_name,
    u.avatar_url,
    m.role AS admin_role
  FROM app_sessions s
  JOIN app_users u ON u.id = s.user_id
  LEFT JOIN LATERAL (
    SELECT am.role
    FROM admin_memberships am
    WHERE am.user_id = u.id
      AND am.active = true
      AND am.revoked_at IS NULL
      AND (am.expires_at IS NULL OR am.expires_at > now())
      AND am.role IN ('super_admin', 'editor')
    ORDER BY
      CASE WHEN am.role = 'super_admin' THEN 0 ELSE 1 END,
      am.created_at ASC
    LIMIT 1
  ) m ON true
  WHERE s.token_hash = $1
    AND s.revoked_at IS NULL
    AND s.expires_at > now()
    AND u.status = 'active'
  LIMIT 1
`

function isAdminRole(value: unknown): value is AdminRole {
  return (
    typeof value === "string" &&
    (ALLOWED_ADMIN_ROLES as readonly string[]).includes(value)
  )
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null
}

export function readSessionToken(
  request: Request,
  env: NodeJS.ProcessEnv = process.env
): string | null {
  const cookies = parseCookieHeader(request.headers.get("cookie"))
  const token = cookies.get(getSessionCookieName(env))
  if (!token || token.length > MAX_SESSION_TOKEN_LENGTH) return null
  return token
}

export interface SessionLookupOptions {
  db?: Queryable
  env?: NodeJS.ProcessEnv
}

/**
 * Hashes the opaque session cookie and joins app_sessions + active app_users
 * + active, unexpired, non-revoked admin_memberships.
 */
export async function getSessionUser(
  request: Request,
  options: SessionLookupOptions = {}
): Promise<SessionUser | null> {
  const env = options.env ?? process.env
  const token = readSessionToken(request, env)
  if (!token) return null

  const db = options.db ?? getPool(env)
  const tokenHash = sha256(token)
  const result = await db.query<SessionRow>(SESSION_LOOKUP_SQL, [tokenHash])
  const row = result.rows[0]
  if (!row) return null

  const adminRole = isAdminRole(row.admin_role) ? row.admin_role : null
  return {
    id: String(row.id),
    email: stringOrNull(row.email),
    displayName: stringOrNull(row.display_name),
    avatarUrl: stringOrNull(row.avatar_url),
    isAdmin: adminRole !== null,
    adminRole,
  }
}

/**
 * Reusable guard for future Admin API functions.
 *
 * Verifies the opaque session cookie against app_sessions, active app_users,
 * and an active admin_memberships row whose expires_at is null or in the
 * future. Never trusts MNR role claims, localStorage, or client input.
 *
 * Throws AuthError(401) when the session is missing/invalid/revoked/expired
 * and AuthError(403) when the user is signed in but is not an active admin.
 */
export async function requireAdminSession(
  request: Request,
  options: SessionLookupOptions = {}
): Promise<AdminSession> {
  const user = await getSessionUser(request, options)
  if (!user) throw new AuthError(401, "unauthorized")
  if (!user.isAdmin || !user.adminRole) {
    throw new AuthError(403, "forbidden")
  }
  return {
    ...user,
    isAdmin: true,
    adminRole: user.adminRole,
  }
}

export async function handleMe(
  request: Request,
  appOrigin: string,
  db: Queryable,
  env: NodeJS.ProcessEnv = process.env
): Promise<Response> {
  const user = await getSessionUser(request, { db, env })
  if (!user) {
    return jsonResponse(request, appOrigin, { error: "unauthorized" }, 401)
  }
  return jsonResponse(request, appOrigin, user, 200)
}

export async function handleLogout(
  request: Request,
  appOrigin: string,
  db: Queryable,
  env: NodeJS.ProcessEnv = process.env
): Promise<Response> {
  // CSRF protection for the state-changing logout endpoint: require the
  // exact configured Origin header. Missing or mismatched Origin is refused
  // before touching any session row.
  if (request.headers.get("origin") !== appOrigin) {
    return jsonResponse(
      request,
      appOrigin,
      { error: "origin_not_allowed" },
      403
    )
  }

  const cookieName = getSessionCookieName(env)
  const token = readSessionToken(request, env)

  if (token) {
    const tokenHash = sha256(token)
    await db.query(
      `
        UPDATE app_sessions
        SET revoked_at = now(), revoked_reason = 'user_logout'
        WHERE token_hash = $1
          AND revoked_at IS NULL
      `,
      [tokenHash]
    )
  }

  return noContentResponse(request, appOrigin, {
    "Set-Cookie": serializeClearedSessionCookie(cookieName),
  })
}
