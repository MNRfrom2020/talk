import process from "node:process"

export const DEFAULT_MNR_ID_URL = "https://id.mnr.bd"
export const REQUIRED_RUNTIME_ROLE = "app_app_runtime"

/**
 * Configuration errors intentionally carry only a stable code. Values from
 * process.env (connection strings, client secrets, URLs) are never included.
 */
export class ConfigError extends Error {
  readonly code: string

  constructor(code: string) {
    super(code)
    this.name = "ConfigError"
    this.code = code
  }
}

export interface AuthConfig {
  databaseUrlRuntime: string
  mnrIdUrl: string
  /** Canonical issuer stored in app_users.issuer alongside the MNR subject. */
  mnrIssuer: string
  mnrClientId: string
  mnrClientSecret: string
  mnrRedirectUri: string
  appOrigin: string
}

function requireString(
  env: NodeJS.ProcessEnv,
  name: string,
  code: string
): string {
  const raw = env[name]
  if (typeof raw !== "string" || raw.trim() === "") {
    throw new ConfigError(code)
  }
  return raw
}

export interface RoleDatabaseUrlCodes {
  missing: string
  invalid: string
  role: string
}

/**
 * Validates a Postgres URL for a least-privilege runtime role. Values are
 * never logged or returned in errors; ConfigError carries a stable code only.
 */
export function validateRoleDatabaseUrl(
  raw: string | undefined,
  requiredRole: string,
  codes: RoleDatabaseUrlCodes
): string {
  const value = typeof raw === "string" ? raw.trim() : ""
  if (!value) throw new ConfigError(codes.missing)

  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    throw new ConfigError(codes.invalid)
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new ConfigError(codes.invalid)
  }
  if (!parsed.hostname || parsed.hash) {
    throw new ConfigError(codes.invalid)
  }

  let username: string
  try {
    username = decodeURIComponent(parsed.username)
  } catch {
    throw new ConfigError(codes.invalid)
  }

  // libpq-style query overrides could otherwise replace the URL user.
  const queryUsers = parsed.searchParams.getAll("user")
  if (
    username !== requiredRole ||
    queryUsers.some((user) => user !== requiredRole)
  ) {
    throw new ConfigError(codes.role)
  }

  return value
}

/**
 * The runtime connection must use the least-privilege role. This is a guard
 * against accidentally deploying an owner connection string: it never logs
 * or returns the value.
 */
export function validateRuntimeDatabaseUrl(raw: string | undefined): string {
  return validateRoleDatabaseUrl(raw, REQUIRED_RUNTIME_ROLE, {
    missing: "DATABASE_URL_RUNTIME_MISSING",
    invalid: "DATABASE_URL_RUNTIME_INVALID",
    role: "DATABASE_URL_RUNTIME_ROLE",
  })
}

function normalizeMnrIdUrl(raw: string | undefined): {
  baseUrl: string
  issuer: string
} {
  const value = (raw ?? "").trim() || DEFAULT_MNR_ID_URL

  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    throw new ConfigError("MNR_ID_URL_INVALID")
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new ConfigError("MNR_ID_URL_INVALID")
  }
  if (
    !parsed.hostname ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    throw new ConfigError("MNR_ID_URL_INVALID")
  }

  const path = parsed.pathname.replace(/\/+$/, "")
  return {
    baseUrl: `${parsed.origin}${path}`,
    issuer: parsed.origin,
  }
}

function parseAbsoluteHttpUrl(
  raw: string | undefined,
  missingCode: string,
  invalidCode: string
): URL {
  const value = typeof raw === "string" ? raw.trim() : ""
  if (!value) throw new ConfigError(missingCode)
  if (/\s/.test(value)) throw new ConfigError(invalidCode)

  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    throw new ConfigError(invalidCode)
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new ConfigError(invalidCode)
  }
  if (!parsed.hostname || parsed.username || parsed.password || parsed.hash) {
    throw new ConfigError(invalidCode)
  }

  return parsed
}

function parseAppOrigin(raw: string | undefined): string {
  const parsed = parseAbsoluteHttpUrl(
    raw,
    "APP_ORIGIN_MISSING",
    "APP_ORIGIN_INVALID"
  )
  if (parsed.search || (parsed.pathname !== "/" && parsed.pathname !== "")) {
    throw new ConfigError("APP_ORIGIN_INVALID")
  }
  return parsed.origin
}

function parseRedirectUri(raw: string | undefined): string {
  parseAbsoluteHttpUrl(
    raw,
    "MNR_REDIRECT_URI_MISSING",
    "MNR_REDIRECT_URI_INVALID"
  )
  // Keep the configured value verbatim so it matches the URI registered with
  // MNR ID and the one used in both authorize and token requests.
  return (raw ?? "").trim()
}

export function loadAppOrigin(env: NodeJS.ProcessEnv = process.env): string {
  return parseAppOrigin(env.APP_ORIGIN)
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AuthConfig {
  const databaseUrlRuntime = validateRuntimeDatabaseUrl(
    env.DATABASE_URL_RUNTIME
  )
  const { baseUrl: mnrIdUrl, issuer: mnrIssuer } = normalizeMnrIdUrl(
    env.MNR_ID_URL
  )

  const clientId = requireString(
    env,
    "MNR_CLIENT_ID",
    "MNR_CLIENT_ID_MISSING"
  ).trim()
  if (clientId.length > 1024 || /[\r\n]/.test(clientId)) {
    throw new ConfigError("MNR_CLIENT_ID_INVALID")
  }

  // Preserve the secret verbatim; only reject empty values. Never log it.
  const clientSecret = requireString(
    env,
    "MNR_CLIENT_SECRET",
    "MNR_CLIENT_SECRET_MISSING"
  )

  return {
    databaseUrlRuntime,
    mnrIdUrl,
    mnrIssuer,
    mnrClientId: clientId,
    mnrClientSecret: clientSecret,
    mnrRedirectUri: parseRedirectUri(env.MNR_REDIRECT_URI),
    appOrigin: parseAppOrigin(env.APP_ORIGIN),
  }
}
