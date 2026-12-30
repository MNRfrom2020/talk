import type { Queryable } from "../auth/db"
import { handleAdminRequest } from "../api/admin"
import { loadAdminApiConfig, loadPublicApiConfig } from "../api/config"
import { getPublicPool } from "../api/db"
import { isUuid } from "../api/validation"
import { getPublicPodcast, handleHealthRequest, handlePublicRequest } from "../api/public"
import { ConfigError, loadAppOrigin, loadConfig } from "./config"
import { getPool } from "./db"
import {
  AuthError,
  jsonResponse,
  logAuthEvent,
  methodNotAllowed,
  preflightResponse,
  safeErrorCode,
} from "./http"
import { handleCallback, handleStart } from "./oauth"
import { handleLogout, handleMe } from "./session"

export { AuthError } from "./http"
export { requireAdminSession } from "./session"
export type { AdminSession, SessionUser } from "./session"
export { handleCallback, handleStart } from "./oauth"
export { handleLogout, handleMe } from "./session"
export { handleAdminRequest } from "../api/admin"
export { handleHealthRequest, handlePublicRequest } from "../api/public"

function isPathFamily(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(`${base}/`)
}

function htmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;")
}

function ogFallbackHtml(appOrigin: string): string {
  const title = htmlEscape(appOrigin || "")
  return `<!doctype html><html><head><meta charset="utf-8"><meta property="og:type" content="website"><meta property="og:title" content="${title}"><meta property="og:description" content=""><meta property="og:image" content=""><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${title}"><meta name="twitter:description" content=""><meta name="twitter:image" content=""></head><body></body></html>`
}

function ogPodcastHtml(podcast: {
  id: string
  title: string
  cover_art: string
  artist: string[]
  platforms: string[]
  language?: string | null
}, appOrigin: string): string {
  const title = htmlEscape(podcast.title)
  const artistPart = htmlEscape(podcast.artist.join(", "))
  const platformPart = htmlEscape(podcast.platforms.join(", "))
  const languagePart = podcast.language ? ` • ${htmlEscape(podcast.language)}` : ""
  const description = htmlEscape(`${artistPart}${platformPart.length > 0 ? " • " : ""}${platformPart}${languagePart}`)
  const image = podcast.cover_art || ""
  const url = `${appOrigin}/podcasts/${htmlEscape(podcast.id)}`
  return `<!doctype html><html><head><meta charset="utf-8"><meta property="og:type" content="music.song"><meta property="og:title" content="${title}"><meta property="og:description" content="${description}"><meta property="og:image" content="${htmlEscape(image)}"><meta property="og:url" content="${url}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${title}"><meta name="twitter:description" content="${description}"><meta name="twitter:image" content="${htmlEscape(image)}"></head><body></body></html>`
}

async function handleOgPodcast(
  request: Request,
  appOrigin: string,
  db: Queryable
): Promise<Response> {
  const url = new URL(request.url)
  const id = url.searchParams.get("id")

  if (!id || !isUuid(id)) {
    return new Response(ogFallbackHtml(appOrigin), {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, s-maxage=3600, stale-while-revalidate=86400",
      },
    })
  }

  try {
    const podcast = await getPublicPodcast(db, id)
    if (!podcast) {
      return new Response(ogFallbackHtml(appOrigin), {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "public, s-maxage=3600, stale-while-revalidate=86400",
        },
      })
    }

    const html = ogPodcastHtml(
      {
        id: podcast.id,
        title: podcast.title,
        cover_art: podcast.cover_art,
        artist: podcast.artist,
        platforms: podcast.platforms,
        language: podcast.language,
      },
      appOrigin
    )

    return new Response(html, {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, s-maxage=3600, stale-while-revalidate=86400",
      },
    })
  } catch {
    return new Response(ogFallbackHtml(appOrigin), {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, s-maxage=3600, stale-while-revalidate=86400",
      },
    })
  }
}

async function route(request: Request): Promise<Response> {
  let pathname: string
  try {
    pathname = new URL(request.url).pathname
  } catch {
    return jsonResponse(request, null, { error: "bad_request" }, 400)
  }

  let appOrigin: string | null = null

  try {
    if (request.method === "OPTIONS") {
      try {
        appOrigin = loadAppOrigin()
      } catch (error) {
        if (error instanceof ConfigError) {
          logAuthEvent("auth_config_error", { code: error.code })
        }
      }
      return preflightResponse(request, appOrigin)
    }

    // Public catalogue reads use only the read-only reader pool.
    if (isPathFamily(pathname, "/api/public")) {
      const config = loadPublicApiConfig()
      appOrigin = config.appOrigin
      return await handlePublicRequest(
        request,
        config.appOrigin,
        getPublicPool()
      )
    }

    // OG meta preview for podcast sharing (served to crawlers only).
    if (pathname === "/api/og-podcast" || pathname === "/api/og-podcast/") {
      const config = loadPublicApiConfig()
      appOrigin = config.appOrigin
      return await handleOgPodcast(request, config.appOrigin, getPublicPool())
    }

    // Every admin route authenticates against the runtime role/database.
    if (isPathFamily(pathname, "/api/admin")) {
      const config = loadAdminApiConfig()
      appOrigin = config.appOrigin
      return await handleAdminRequest(request, config.appOrigin, getPool())
    }

    if (pathname === "/api/health" || pathname === "/api/health/") {
      const config = loadAdminApiConfig()
      appOrigin = config.appOrigin
      return await handleHealthRequest(request, config.appOrigin, getPool())
    }

    const isAuthRoute =
      pathname === "/api/auth/mnr/start" ||
      pathname === "/api/auth/mnr/callback" ||
      pathname === "/api/me" ||
      pathname === "/api/auth/logout"

    if (!isAuthRoute) {
      try {
        appOrigin = loadAppOrigin()
      } catch (error) {
        if (error instanceof ConfigError) {
          logAuthEvent("auth_config_error", { code: error.code })
        }
      }
      return jsonResponse(request, appOrigin, { error: "not_found" }, 404)
    }

    const config = loadConfig()
    appOrigin = config.appOrigin

    switch (pathname) {
      case "/api/auth/mnr/start":
        if (request.method !== "GET") {
          return methodNotAllowed(request, appOrigin, "GET, OPTIONS")
        }
        return await handleStart(request, config)

      case "/api/auth/mnr/callback":
        if (request.method !== "GET") {
          return methodNotAllowed(request, appOrigin, "GET, OPTIONS")
        }
        return await handleCallback(request, config, getPool())

      case "/api/me":
        if (request.method !== "GET") {
          return methodNotAllowed(request, appOrigin, "GET, OPTIONS")
        }
        return await handleMe(request, appOrigin, getPool())

      case "/api/auth/logout":
        if (request.method !== "POST") {
          return methodNotAllowed(request, appOrigin, "POST, OPTIONS")
        }
        return await handleLogout(request, appOrigin, getPool())

      default:
        return jsonResponse(request, appOrigin, { error: "not_found" }, 404)
    }
  } catch (error) {
    if (error instanceof ConfigError) {
      logAuthEvent("auth_config_error", { code: error.code })
      return jsonResponse(
        request,
        appOrigin,
        { error: "server_configuration_error" },
        500
      )
    }
    if (error instanceof AuthError) {
      return jsonResponse(
        request,
        appOrigin,
        { error: error.code },
        error.status
      )
    }
    logAuthEvent("auth_request_failed", { code: safeErrorCode(error) })
    return jsonResponse(request, appOrigin, { error: "internal_error" }, 500)
  }
}

const handler = {
  fetch(request: Request): Promise<Response> {
    return route(request)
  },
}

export default handler
export { route as handleRequest, route as routeRequest }
