import assert from "node:assert/strict"
import { test } from "node:test"
import { handleAdminRequest } from "../admin"
import { createCatalogueState } from "./helpers/fixtures"
import {
  ADMIN_SESSION,
  NON_ADMIN_SESSION,
  ORIGIN,
} from "./helpers/fixtures"
import { FakeDatabase } from "./helpers/fake-db"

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

function withAuditLog(
  count: number,
  state = createCatalogueState()
): FakeDatabase {
  const db = new FakeDatabase({ session: ADMIN_SESSION, state })
  for (let index = 0; index < count; index++) {
    db.state.auditLog.push({
      id: index + 1,
      actor_user_id: "11111111-1111-4111-8111-111111111111",
      created_at: new Date(Date.parse("2020-01-01T00:00:00Z") + index * 1000)
        .toISOString(),
      action: index === 0 ? "delete" : "update",
      target_table: index === 0 ? "playlists" : "podcasts",
      target_id: `target-${index}`,
      before_summary: index === 0 ? null : { id: index },
      after_summary: { id: index, title: `Entry ${index}` },
      request_id: `req-${index}`,
    })
  }
  return db
}

test("GET /api/admin/audit-logs lists newest first with actor names and pagination", async () => {
  const db = withAuditLog(4)
  const response = await handleAdminRequest(
    makeRequest("GET", "/api/admin/audit-logs?page=1&limit=2", { origin: null }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(response.status, 200)
  const body = (await response.json()) as {
    items: Array<Record<string, unknown>>
    total: number
    page: number
    limit: number
  }
  assert.equal(body.total, 4)
  assert.equal(body.page, 1)
  assert.equal(body.limit, 2)
  assert.equal(body.items.length, 2)
  // Newest first: created_at is absent in the fixture, so id DESC is used.
  assert.deepEqual(
    body.items.map((item) => Number(item.id)),
    [4, 3]
  )
  assert.equal(body.items[0]?.actor_name, "Admin")
  assert.equal(body.items[0]?.actor_email, "admin@example.test")
  // JSON summaries come back as objects, not strings.
  assert.equal(typeof body.items[0]?.after_summary, "object")
  assert.equal(body.items[0]?.after_summary?.id, 3)
  assert.ok(!body.items.some((item) => typeof item.after_summary === "string"))
})

test("GET /api/admin/audit-logs supports target_table, action and search filters", async () => {
  const db = withAuditLog(3)
  const byTable = await handleAdminRequest(
    makeRequest("GET", "/api/admin/audit-logs?target_table=podcasts", {
      origin: null,
    }),
    ORIGIN,
    db,
    { env: {} }
  )
  const tableBody = (await byTable.json()) as { total: number }
  assert.equal(tableBody.total, 2)

  const byAction = await handleAdminRequest(
    makeRequest("GET", "/api/admin/audit-logs?action=delete", { origin: null }),
    ORIGIN,
    db,
    { env: {} }
  )
  const actionBody = (await byAction.json()) as { total: number }
  assert.equal(actionBody.total, 1)

  const bySearch = await handleAdminRequest(
    makeRequest("GET", "/api/admin/audit-logs?search=target-1", { origin: null }),
    ORIGIN,
    db,
    { env: {} }
  )
  const searchBody = (await bySearch.json()) as {
    items: Array<Record<string, unknown>>
    total: number
  }
  assert.equal(searchBody.total, 1)
  assert.equal(searchBody.items[0]?.target_id, "target-1")

  const badFilter = await handleAdminRequest(
    makeRequest("GET", "/api/admin/audit-logs?page=0", { origin: null }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(badFilter.status, 400)
  assert.deepEqual(await badFilter.json(), { error: "invalid_query" })
})

test("GET /api/admin/audit-logs returns an empty page when nothing matches", async () => {
  const db = withAuditLog(2)
  const response = await handleAdminRequest(
    makeRequest("GET", "/api/admin/audit-logs?search=nothing-matches", {
      origin: null,
    }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(response.status, 200)
  const body = (await response.json()) as {
    items: unknown[]
    total: number
  }
  assert.deepEqual(body.items, [])
  assert.equal(body.total, 0)
})

test("GET /api/admin/audit-logs requires admin access", async () => {
  const db = withAuditLog(1)
  const anonymous = await handleAdminRequest(
    makeRequest("GET", "/api/admin/audit-logs", { cookie: null }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(anonymous.status, 401)
  assert.deepEqual(await anonymous.json(), { error: "unauthorized" })

  const member = new FakeDatabase({
    session: NON_ADMIN_SESSION,
    state: createCatalogueState(),
  })
  const forbidden = await handleAdminRequest(
    makeRequest("GET", "/api/admin/audit-logs", { cookie: "session=token" }),
    ORIGIN,
    member,
    { env: {} }
  )
  assert.equal(forbidden.status, 403)
  assert.deepEqual(await forbidden.json(), { error: "forbidden" })
})

test("DELETE /api/admin/audit-logs/:id deletes one row for super_admin and writes no audit entry", async () => {
  const db = withAuditLog(3)
  const beforeCount = db.state.auditLog.length
  const response = await handleAdminRequest(
    makeRequest("DELETE", "/api/admin/audit-logs/2", { origin: ORIGIN }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { deletedCount: 1, id: "2" })
  assert.equal(db.state.auditLog.length, beforeCount - 1)
  assert.ok(
    !db.state.auditLog.some(
      (entry) => entry.target_table === "admin_audit_log"
    ),
    "deleting an audit log must not create a new audit entry"
  )
})

test("DELETE /api/admin/audit-logs/:id rejects non-integer ids and non-super-admins", async () => {
  const db = withAuditLog(2)
  for (const id of ["0", "-1", "1.5", "abc", "99999999999999999999"]) {
    const response = await handleAdminRequest(
      makeRequest("DELETE", `/api/admin/audit-logs/${id}`, { origin: ORIGIN }),
      ORIGIN,
      db,
      { env: {} }
    )
    assert.equal(response.status, 400, `id ${id} should be rejected`)
  }

  const member = new FakeDatabase({
    session: NON_ADMIN_SESSION,
    state: createCatalogueState(),
  })
  const forbidden = await handleAdminRequest(
    makeRequest("DELETE", "/api/admin/audit-logs/1", { origin: ORIGIN }),
    ORIGIN,
    member,
    { env: {} }
  )
  assert.equal(forbidden.status, 403)
  assert.deepEqual(await forbidden.json(), { error: "forbidden" })

  const missing = await handleAdminRequest(
    makeRequest("DELETE", "/api/admin/audit-logs/999999", { origin: ORIGIN }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(missing.status, 404)
})

test("POST /api/admin/audit-logs/bulk-delete deletes a validated batch", async () => {
  const db = withAuditLog(6)
  const response = await handleAdminRequest(
    makeRequest(
      "POST",
      "/api/admin/audit-logs/bulk-delete",
      {
        origin: ORIGIN,
        body: { ids: ["1", "3", "5", "3"] },
      }
    ),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { deletedCount: 3 })
  assert.equal(db.state.auditLog.length, 3)

  const tooMany = await handleAdminRequest(
    makeRequest(
      "POST",
      "/api/admin/audit-logs/bulk-delete",
      {
        origin: ORIGIN,
        body: { ids: Array.from({ length: 501 }, (_, index) => String(index + 1)) },
      }
    ),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(tooMany.status, 400)

  const invalid = await handleAdminRequest(
    makeRequest(
      "POST",
      "/api/admin/audit-logs/bulk-delete",
      { origin: ORIGIN, body: { ids: ["1", "0", "x"] } }
    ),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(invalid.status, 400)

  const empty = await handleAdminRequest(
    makeRequest("POST", "/api/admin/audit-logs/bulk-delete", {
      origin: ORIGIN,
      body: { ids: [] },
    }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(empty.status, 400)
})

test("DELETE /api/admin/audit-logs requires { confirm: true } and deletes everything", async () => {
  const db = withAuditLog(4)
  const missingConfirm = await handleAdminRequest(
    makeRequest("DELETE", "/api/admin/audit-logs", {
      origin: ORIGIN,
      body: {},
    }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(missingConfirm.status, 400)
  assert.equal(db.state.auditLog.length, 4)

  const wrongConfirm = await handleAdminRequest(
    makeRequest("DELETE", "/api/admin/audit-logs", {
      origin: ORIGIN,
      body: { confirm: false },
    }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(wrongConfirm.status, 400)
  assert.equal(db.state.auditLog.length, 4)

  const response = await handleAdminRequest(
    makeRequest("DELETE", "/api/admin/audit-logs", {
      origin: ORIGIN,
      body: { confirm: true },
    }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { deletedCount: 4 })
  assert.equal(db.state.auditLog.length, 0)
})

test("DELETE /api/admin/audit-logs bulk and all need super_admin", async () => {
  const member = new FakeDatabase({
    session: NON_ADMIN_SESSION,
    state: createCatalogueState(),
  })
  const bulk = await handleAdminRequest(
    makeRequest("POST", "/api/admin/audit-logs/bulk-delete", {
      origin: ORIGIN,
      body: { ids: ["1"] },
    }),
    ORIGIN,
    member,
    { env: {} }
  )
  assert.equal(bulk.status, 403)
  assert.deepEqual(await bulk.json(), { error: "forbidden" })

  const all = await handleAdminRequest(
    makeRequest("DELETE", "/api/admin/audit-logs", {
      origin: ORIGIN,
      body: { confirm: true },
    }),
    ORIGIN,
    member,
    { env: {} }
  )
  assert.equal(all.status, 403)
  assert.deepEqual(await all.json(), { error: "forbidden" })
})

test("DELETE /api/admin/audit-logs rejects a missing or invalid Origin", async () => {
  const db = withAuditLog(2)
  for (const origin of [null, "https://evil.example.test"]) {
    const response = await handleAdminRequest(
      makeRequest("DELETE", "/api/admin/audit-logs/bulk-delete", {
        origin,
        body: { ids: ["1"] },
      }),
      ORIGIN,
      db,
      { env: {} }
    )
    assert.equal(response.status, 403)
    assert.deepEqual(await response.json(), { error: "origin_not_allowed" })
  }
  assert.equal(db.state.auditLog.length, 2)
})

test("a runtime role without DELETE returns a clean error", async () => {
  const db = withAuditLog(2)
  db.hooks.failWhen = (sql) => sql.startsWith("DELETE FROM admin_audit_log") && sql.includes("WHERE id = $1")
  const response = await handleAdminRequest(
    makeRequest("DELETE", "/api/admin/audit-logs/1", { origin: ORIGIN }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(response.status, 500)
  assert.deepEqual(await response.json(), { error: "delete_not_permitted" })
})
