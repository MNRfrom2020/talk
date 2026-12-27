import process from "node:process"
import { Pool } from "pg"
import type { Queryable } from "../auth/db"
import { logAuthEvent, safeErrorCode } from "../auth/http"
import { validatePublicReaderDatabaseUrl } from "./config"

let publicPool: Pool | null = null
let publicPoolConnectionString: string | null = null

/**
 * Lazily creates one long-lived pg pool per isolate using the read-only
 * DATABASE_URL_PUBLIC_READER connection (role app_public_reader). Public API
 * handlers never use the runtime/admin pool or DATABASE_URL.
 */
export function getPublicPool(env: NodeJS.ProcessEnv = process.env): Queryable {
  const connectionString = validatePublicReaderDatabaseUrl(
    env.DATABASE_URL_PUBLIC_READER
  )

  if (!publicPool || publicPoolConnectionString !== connectionString) {
    const created = new Pool({
      connectionString,
      max: 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    })
    created.on("error", (error) => {
      logAuthEvent("public_db_pool_error", { code: safeErrorCode(error) })
    })
    publicPool = created
    publicPoolConnectionString = connectionString
  }

  return publicPool as unknown as Queryable
}
