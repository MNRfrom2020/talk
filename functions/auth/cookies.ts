import process from "node:process"

export const SESSION_COOKIE_NAME = "session"
export const PRODUCTION_SESSION_COOKIE_NAME = "__Host-session"
export const LOGIN_COOKIE_NAME = "mnr_login"
export const PRODUCTION_LOGIN_COOKIE_NAME = "__Host-mnr_login"
export const LOGIN_COOKIE_MAX_AGE_SECONDS = 600

const MAX_COOKIE_HEADER_LENGTH = 16_384

export function getSessionCookieName(
  env: NodeJS.ProcessEnv = process.env
): string {
  return env.NODE_ENV === "production"
    ? PRODUCTION_SESSION_COOKIE_NAME
    : SESSION_COOKIE_NAME
}

/**
 * The login transaction cookie uses the Secure `__Host-` form in production
 * and on any non-localhost origin. On plain `http://localhost` it falls back
 * to a plain name without Secure so local development can complete sign-in.
 */
export function isSecureLoginCookie(
  appOrigin: string,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  if (env.NODE_ENV === "production") return true
  try {
    const url = new URL(appOrigin)
    return !(url.protocol === "http:" && url.hostname === "localhost")
  } catch {
    return true
  }
}

export function getLoginCookieName(
  appOrigin: string,
  env: NodeJS.ProcessEnv = process.env
): string {
  return isSecureLoginCookie(appOrigin, env)
    ? PRODUCTION_LOGIN_COOKIE_NAME
    : LOGIN_COOKIE_NAME
}

export function serializeLoginCookie(
  name: string,
  value: string,
  secure: boolean
): string {
  const securePart = secure ? " Secure;" : ""
  return `${name}=${value}; Path=/; HttpOnly;${securePart} SameSite=Lax; Max-Age=${LOGIN_COOKIE_MAX_AGE_SECONDS}`
}

export function serializeClearedLoginCookie(
  name: string,
  secure: boolean
): string {
  const securePart = secure ? " Secure;" : ""
  return `${name}=; Path=/; HttpOnly;${securePart} SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`
}

export function parseCookieHeader(header: string | null): Map<string, string> {
  const cookies = new Map<string, string>()
  if (!header || header.length > MAX_COOKIE_HEADER_LENGTH) return cookies

  for (const part of header.split(";")) {
    const trimmed = part.trim()
    if (!trimmed) continue

    const separator = trimmed.indexOf("=")
    if (separator <= 0) continue

    const name = trimmed.slice(0, separator).trim()
    if (!name || cookies.has(name)) continue

    let value = trimmed.slice(separator + 1).trim()
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
      value = value.slice(1, -1)
    }
    cookies.set(name, value)
  }

  return cookies
}

export function serializeSessionCookie(
  name: string,
  token: string,
  maxAgeSeconds: number
): string {
  const maxAge = Math.max(0, Math.floor(maxAgeSeconds))
  return `${name}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`
}

export function serializeClearedSessionCookie(name: string): string {
  return `${name}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`
}
