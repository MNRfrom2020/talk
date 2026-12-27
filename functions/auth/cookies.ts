import process from "node:process"

export const SESSION_COOKIE_NAME = "session"
export const PRODUCTION_SESSION_COOKIE_NAME = "__Host-session"

const MAX_COOKIE_HEADER_LENGTH = 16_384

export function getSessionCookieName(
  env: NodeJS.ProcessEnv = process.env
): string {
  return env.NODE_ENV === "production"
    ? PRODUCTION_SESSION_COOKIE_NAME
    : SESSION_COOKIE_NAME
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
