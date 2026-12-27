import process from "node:process"
import {
  ConfigError,
  loadAppOrigin,
  validateRoleDatabaseUrl,
  validateRuntimeDatabaseUrl,
} from "../auth/config"

export const REQUIRED_PUBLIC_READER_ROLE = "app_public_reader"

export function validatePublicReaderDatabaseUrl(
  raw: string | undefined
): string {
  return validateRoleDatabaseUrl(raw, REQUIRED_PUBLIC_READER_ROLE, {
    missing: "DATABASE_URL_PUBLIC_READER_MISSING",
    invalid: "DATABASE_URL_PUBLIC_READER_INVALID",
    role: "DATABASE_URL_PUBLIC_READER_ROLE",
  })
}

export interface PublicApiConfig {
  databaseUrlPublicReader: string
  appOrigin: string
}

export function loadPublicApiConfig(
  env: NodeJS.ProcessEnv = process.env
): PublicApiConfig {
  return {
    databaseUrlPublicReader: validatePublicReaderDatabaseUrl(
      env.DATABASE_URL_PUBLIC_READER
    ),
    // Only the configured frontend origin is ever allowed for CORS.
    appOrigin: loadAppOrigin(env),
  }
}

export interface AdminApiConfig {
  databaseUrlRuntime: string
  appOrigin: string
}

export function loadAdminApiConfig(
  env: NodeJS.ProcessEnv = process.env
): AdminApiConfig {
  return {
    databaseUrlRuntime: validateRuntimeDatabaseUrl(env.DATABASE_URL_RUNTIME),
    appOrigin: loadAppOrigin(env),
  }
}

export { ConfigError }
