import process from "node:process"
import { Pool } from "pg"
import { validateRuntimeDatabaseUrl } from "./config"
import { logAuthEvent, safeErrorCode } from "./http"

export interface Queryable {
  query<Row = Record<string, unknown>>(
    text: string,
    values?: unknown[]
  ): Promise<{ rows: Row[]; rowCount: number | null }>
}

let pool: Pool | null = null
let poolConnectionString: string | null = null

function getPoolInstance(env: NodeJS.ProcessEnv = process.env): Pool {
  const connectionString = validateRuntimeDatabaseUrl(env.DATABASE_URL_RUNTIME)

  if (!pool || poolConnectionString !== connectionString) {
    const created = new Pool({
      connectionString,
      max: 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    })
    created.on("error", (error) => {
      logAuthEvent("db_pool_error", { code: safeErrorCode(error) })
    })
    pool = created
    poolConnectionString = connectionString
  }

  return pool
}

/**
 * Lazily creates one long-lived pg pool per function isolate. Connects only
 * through DATABASE_URL_RUNTIME (the app_app_runtime role), never DATABASE_URL.
 */
export function getPool(env: NodeJS.ProcessEnv = process.env): Queryable {
  return getPoolInstance(env) as unknown as Queryable
}

export interface TransactionClient extends Queryable {
  release?(): void
}

export interface Connectable {
  connect(): Promise<TransactionClient>
}

export interface TransactionOptions {
  env?: NodeJS.ProcessEnv
  connectable?: Connectable
}

/**
 * Runs `work` on a dedicated client inside BEGIN/COMMIT, rolling back on any
 * error and always releasing the client. Errors are re-thrown without logging
 * values or query parameters.
 */
export async function withTransaction<T>(
  work: (tx: Queryable) => Promise<T>,
  options: TransactionOptions = {}
): Promise<T> {
  const source =
    options.connectable ??
    (getPoolInstance(options.env) as unknown as Connectable)
  const client = await source.connect()
  let began = false

  try {
    await client.query("BEGIN")
    began = true
    const result = await work(client)
    await client.query("COMMIT")
    return result
  } catch (error) {
    if (began) {
      try {
        await client.query("ROLLBACK")
      } catch (rollbackError) {
        logAuthEvent("db_rollback_failed", {
          code: safeErrorCode(rollbackError),
        })
      }
    }
    throw error
  } finally {
    try {
      client.release?.()
    } catch {
      // Releasing a client must never mask the transaction's real outcome.
    }
  }
}
