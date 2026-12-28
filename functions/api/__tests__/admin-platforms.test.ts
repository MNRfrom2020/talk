import assert from "node:assert/strict"
import { test } from "node:test"
import { handleAdminRequest } from "../admin"
import { FakeDatabase } from "./helpers/fake-db"
import {
  ADMIN_SESSION,
  ADMIN_USER_ID,
  NON_ADMIN_SESSION,
  ORIGIN,
  PLATFORM_A,
  PLATFORM_FUTURE,
  createCatalogueState,
} from "./helpers/fixtures"

const REQUEST_1 = "cccccccc-cccc-4ccc-8ccc-ccccccccccc1"
const REQUEST_2 = "cccccccc-cccc-4ccc-8ccc-ccccccccccc2"
const REQUEST_3 = "cccccccc-cccc-4ccc-8ccc-ccccccccccc3"

interface RequestOptions {
  body?: unknown
  requestId?: string
  origin?: string | null
}

function makeRequest(
  method: string,
  path: string,
  options: RequestOptions = {}
): Request {
  const headers = new Headers({ cookie: "session=token" })
  if (options.origin === undefined) {
    headers.set("origin", ORIGIN)
  } else if (options.origin !== null) {
    headers.set("origin", options.origin)
  }
  if (options.requestId) headers.set("x-request-id", options.requestId)
  let body: string | undefined
  if (options.body !== undefined) {
    headers.set("content-type", "application/json")
    body = JSON.stringify(options.body)
  }
  return new Request(`${ORIGIN}${path}`, { method, headers, body })
}

test("admin platform CRUD works transactionally with audit rows", async () => {
  const db = new FakeDatabase({
    session: ADMIN_SESSION,
    state: createCatalogueState(),
  })

  const list = await handleAdminRequest(
    makeRequest("GET", "/api/admin/platforms"),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(list.status, 200)
  const listBody = (await list.json()) as Array<{
    uuid: string
    name: string
    podcast_count?: number
  }>
  assert.equal(listBody.length, 2)
  assert.ok(listBody.some((item) => item.uuid === PLATFORM_FUTURE))
  assert.equal(
    listBody.some((item) => item.podcast_count !== undefined),
    false
  )

  const detail = await handleAdminRequest(
    makeRequest("GET", `/api/admin/platforms/${PLATFORM_A}`),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(detail.status, 200)
  const detailBody = (await detail.json()) as {
    uuid: string
    name: string
    description: string
    image_url: string | null
  }
  assert.equal(detailBody.uuid, PLATFORM_A)
  assert.equal(detailBody.name, "Platform A")
  assert.equal(detailBody.description, "Platform A description")
  assert.equal(detailBody.image_url, "https://cdn.example.test/image.jpg")

  const created = await handleAdminRequest(
    makeRequest("POST", "/api/admin/platforms", {
      body: {
        name: "New Platform",
        description: "Created description",
        image_url: "https://cdn.example.test/new-platform.jpg",
      },
      requestId: REQUEST_1,
    }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(created.status, 201)
  const createdBody = (await created.json()) as {
    uuid: string
    name: string
    description: string
    image_url: string | null
    created_at: string
  }
  assert.ok(createdBody.uuid)
  assert.equal(createdBody.name, "New Platform")
  assert.equal(createdBody.description, "Created description")
  assert.equal(
    createdBody.image_url,
    "https://cdn.example.test/new-platform.jpg"
  )
  assert.ok(createdBody.created_at)
  assert.equal(db.state.platforms.length, 3)
  assert.ok(
    db.state.platforms.some(
      (record) => record.uuid === createdBody.uuid
    )
  )

  const updated = await handleAdminRequest(
    makeRequest("PATCH", `/api/admin/platforms/${PLATFORM_A}`, {
      body: {
        name: "Updated Platform",
        description: null,
        image_url: null,
      },
      requestId: REQUEST_2,
    }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(updated.status, 200)
  const updatedBody = (await updated.json()) as {
    uuid: string
    name: string
    description: string
    image_url: string | null
  }
  assert.equal(updatedBody.uuid, PLATFORM_A)
  assert.equal(updatedBody.name, "Updated Platform")
  assert.equal(updatedBody.description, "")
  assert.equal(updatedBody.image_url, null)
  const storedUpdated = db.state.platforms.find(
    (record) => record.uuid === PLATFORM_A
  )
  assert.equal(storedUpdated?.name, "Updated Platform")
  assert.equal(storedUpdated?.description, "")
  assert.equal(storedUpdated?.image_url, null)

  const deleted = await handleAdminRequest(
    makeRequest("DELETE", `/api/admin/platforms/${PLATFORM_A}`, {
      requestId: REQUEST_3,
    }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(deleted.status, 200)
  assert.deepEqual(await deleted.json(), {
    success: true,
    id: PLATFORM_A,
  })
  assert.equal(
    db.state.platforms.some((record) => record.uuid === PLATFORM_A),
    false
  )

  assert.equal(db.state.auditLog.length, 3)
  const createAudit = db.state.auditLog[0]
  assert.equal(createAudit.actor_user_id, ADMIN_USER_ID)
  assert.equal(createAudit.action, "create")
  assert.equal(createAudit.target_table, "platforms")
  assert.equal(createAudit.target_id, createdBody.uuid)
  assert.equal(createAudit.before_summary, null)
  assert.equal(
    (createAudit.after_summary as { name: string }).name,
    "New Platform"
  )
  assert.equal(createAudit.request_id, REQUEST_1)

  const updateAudit = db.state.auditLog[1]
  assert.equal(updateAudit.action, "update")
  assert.equal(updateAudit.target_table, "platforms")
  assert.equal(updateAudit.target_id, PLATFORM_A)
  assert.equal(
    (updateAudit.before_summary as { name: string }).name,
    "Platform A"
  )
  assert.equal(
    (updateAudit.after_summary as { name: string }).name,
    "Updated Platform"
  )
  assert.equal(updateAudit.request_id, REQUEST_2)

  const deleteAudit = db.state.auditLog[2]
  assert.equal(deleteAudit.action, "delete")
  assert.equal(deleteAudit.target_table, "platforms")
  assert.equal(deleteAudit.target_id, PLATFORM_A)
  assert.equal(
    (deleteAudit.before_summary as { name: string }).name,
    "Updated Platform"
  )
  assert.equal(deleteAudit.after_summary, null)
  assert.equal(deleteAudit.request_id, REQUEST_3)

  assert.equal(
    db.log.some((entry) => entry.sql.startsWith("DELETE FROM podcast_")),
    false
  )
  assert.equal(db.stats.connects, 3)
  assert.equal(db.stats.begins, 3)
  assert.equal(db.stats.commits, 3)
  assert.equal(db.stats.rollbacks, 0)
  assert.equal(db.stats.releases, 3)
  assert.ok(
    db.log
      .filter((entry) => entry.inTransaction)
      .some((entry) => entry.sql.startsWith("INSERT INTO admin_audit_log"))
  )
})

test("admin platform routes require an admin session and exact Origin", async () => {
  const nonAdmin = new FakeDatabase({
    session: NON_ADMIN_SESSION,
    state: createCatalogueState(),
  })
  const forbidden = await handleAdminRequest(
    makeRequest("GET", "/api/admin/platforms"),
    ORIGIN,
    nonAdmin,
    { env: {} }
  )
  assert.equal(forbidden.status, 403)
  assert.deepEqual(await forbidden.json(), { error: "forbidden" })

  const wrongOrigin = new FakeDatabase({
    session: ADMIN_SESSION,
    state: createCatalogueState(),
  })
  const rejected = await handleAdminRequest(
    makeRequest("POST", "/api/admin/platforms", {
      body: { name: "Blocked" },
      origin: "https://evil.example.test",
    }),
    ORIGIN,
    wrongOrigin,
    { env: {} }
  )
  assert.equal(rejected.status, 403)
  assert.deepEqual(await rejected.json(), { error: "origin_not_allowed" })
  assert.equal(wrongOrigin.stats.connects, 0)
  assert.equal(wrongOrigin.state.platforms.length, 2)
  assert.equal(wrongOrigin.state.auditLog.length, 0)
})
