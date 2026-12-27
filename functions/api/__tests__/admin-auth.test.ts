import assert from "node:assert/strict"
import { test } from "node:test"
import { handleAdminRequest } from "../admin"
import {
  loadAdminApiConfig,
  loadPublicApiConfig,
  validatePublicReaderDatabaseUrl,
} from "../config"
import { PODCAST_SELECT_COLUMNS } from "../sql"
import { FakeDatabase } from "./helpers/fake-db"
import {
  ADMIN_SESSION,
  ARTIST_A,
  NON_ADMIN_SESSION,
  ORIGIN,
  PODCAST_A,
  PODCAST_FUTURE,
  createCatalogueState,
} from "./helpers/fixtures"

interface RequestOptions {
  cookie?: string | null
  origin?: string | null
  body?: unknown
}

function makeRequest(
  method: string,
  path: string,
  options: RequestOptions = {}
): Request {
  const headers = new Headers()
  const cookie = options.cookie === undefined ? "session=token" : options.cookie
  if (cookie !== null) headers.set("cookie", cookie)
  if (options.origin !== undefined && options.origin !== null) {
    headers.set("origin", options.origin)
  }
  let body: string | undefined
  if (options.body !== undefined) {
    headers.set("content-type", "application/json")
    body = JSON.stringify(options.body)
  }
  return new Request(`${ORIGIN}${path}`, { method, headers, body })
}

test("admin routes return 401 for missing or unknown sessions", async () => {
  const db = new FakeDatabase({
    session: ADMIN_SESSION,
    state: createCatalogueState(),
  })

  const missing = await handleAdminRequest(
    makeRequest("GET", "/api/admin/podcasts", { cookie: null }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(missing.status, 401)
  assert.deepEqual(await missing.json(), { error: "unauthorized" })
  assert.equal(db.log.length, 0)

  const unknownDb = new FakeDatabase({
    session: null,
    state: createCatalogueState(),
  })
  const unknown = await handleAdminRequest(
    makeRequest("GET", "/api/admin/podcasts"),
    ORIGIN,
    unknownDb,
    { env: {} }
  )
  assert.equal(unknown.status, 401)
  assert.deepEqual(await unknown.json(), { error: "unauthorized" })
  assert.ok(
    unknownDb.log.some((entry) => entry.sql.includes("FROM app_sessions s"))
  )
})

test("admin routes return 403 for signed-in users without an active admin membership", async () => {
  const db = new FakeDatabase({
    session: NON_ADMIN_SESSION,
    state: createCatalogueState(),
  })
  const response = await handleAdminRequest(
    makeRequest("POST", "/api/admin/artists", {
      origin: ORIGIN,
      body: { name: "Blocked" },
    }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(response.status, 403)
  assert.deepEqual(await response.json(), { error: "forbidden" })
  assert.equal(db.stats.connects, 0)
  assert.equal(db.state.artists.length, 2)
  assert.equal(db.state.auditLog.length, 0)
})

test("admin mutations require an exact Origin match for every mutating method", async () => {
  const scenarios: Array<{
    method: string
    path: string
    body?: unknown
  }> = [
    { method: "POST", path: "/api/admin/artists", body: { name: "Blocked" } },
    {
      method: "PUT",
      path: `/api/admin/artists/${ARTIST_A}`,
      body: { name: "Blocked" },
    },
    {
      method: "PATCH",
      path: `/api/admin/artists/${ARTIST_A}`,
      body: { name: "Blocked" },
    },
    { method: "DELETE", path: `/api/admin/artists/${ARTIST_A}` },
  ]

  for (const scenario of scenarios) {
    for (const origin of [
      undefined,
      null,
      "https://evil.example.test",
      `${ORIGIN}/`,
      "http://app.example.test",
    ]) {
      const db = new FakeDatabase({
        session: ADMIN_SESSION,
        state: createCatalogueState(),
      })
      const response = await handleAdminRequest(
        makeRequest(scenario.method, scenario.path, {
          origin,
          body: scenario.body,
        }),
        ORIGIN,
        db,
        { env: {} }
      )
      assert.equal(
        response.status,
        403,
        `${scenario.method} with origin ${String(origin)} should be rejected`
      )
      assert.deepEqual(await response.json(), {
        error: "origin_not_allowed",
      })
      assert.equal(db.stats.connects, 0)
      assert.equal(db.state.auditLog.length, 0)
    }
  }
})

test("admin reads succeed without Origin and include future-dated podcasts", async () => {
  const db = new FakeDatabase({
    session: ADMIN_SESSION,
    state: createCatalogueState(),
  })
  const start = db.log.length
  const response = await handleAdminRequest(
    makeRequest("GET", "/api/admin/podcasts", { origin: null }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(response.status, 200)
  const body = (await response.json()) as Array<{
    id: string
    artist: string[]
    categories: string[]
  }>
  assert.ok(body.some((podcast) => podcast.id === PODCAST_FUTURE))
  assert.ok(body.some((podcast) => podcast.id === PODCAST_A))
  const future = body.find((podcast) => podcast.id === PODCAST_FUTURE)
  assert.ok(future)
  assert.ok(future.artist.length > 0)

  const listSql = db.log.slice(start).map((entry) => entry.sql)
  assert.ok(listSql.some((sql) => sql.includes("FROM podcasts p")))
  for (const sql of listSql) {
    if (sql.includes("FROM podcasts p")) {
      assert.ok(!sql.includes("created_at <= now()"))
    }
  }
  assert.ok(!PODCAST_SELECT_COLUMNS.includes("created_at <= now()"))

  const detail = await handleAdminRequest(
    makeRequest("GET", `/api/admin/podcasts/${PODCAST_FUTURE}`, {
      origin: null,
    }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(detail.status, 200)
  const detailBody = (await detail.json()) as { id: string }
  assert.equal(detailBody.id, PODCAST_FUTURE)
})

test("public reader and admin config validate their database roles", () => {
  assert.equal(
    validatePublicReaderDatabaseUrl(
      "postgres://app_public_reader:secret@db.example.test/app"
    ),
    "postgres://app_public_reader:secret@db.example.test/app"
  )
  assert.throws(
    () =>
      validatePublicReaderDatabaseUrl(
        "postgres://app_app_runtime:secret@db.example.test/app"
      ),
    /DATABASE_URL_PUBLIC_READER_ROLE/
  )
  assert.throws(
    () => validatePublicReaderDatabaseUrl(undefined),
    /DATABASE_URL_PUBLIC_READER_MISSING/
  )
  assert.throws(
    () =>
      validatePublicReaderDatabaseUrl(
        "postgres://app_public_reader@db.example.test/app?user=app_app_runtime"
      ),
    /DATABASE_URL_PUBLIC_READER_ROLE/
  )

  const env = {
    DATABASE_URL_PUBLIC_READER:
      "postgres://app_public_reader:secret@db.example.test/app",
    DATABASE_URL_RUNTIME:
      "postgres://app_app_runtime:secret@db.example.test/app",
    APP_ORIGIN: ORIGIN,
  }
  assert.equal(loadPublicApiConfig(env).appOrigin, ORIGIN)
  assert.equal(loadAdminApiConfig(env).appOrigin, ORIGIN)
  assert.throws(
    () =>
      loadAdminApiConfig({
        ...env,
        DATABASE_URL_RUNTIME:
          "postgres://app_public_reader:secret@db.example.test/app",
      }),
    /DATABASE_URL_RUNTIME_ROLE/
  )
})
