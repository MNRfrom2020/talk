import { handleAdminRequest } from "../api/admin"
import { loadAdminApiConfig, loadPublicApiConfig } from "../api/config"
import { getPublicPool } from "../api/db"
import { handleHealthRequest, handlePublicRequest } from "../api/public"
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
        return await handleStart(request, config, getPool())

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
