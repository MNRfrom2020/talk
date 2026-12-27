import assert from "node:assert/strict"
import { test } from "node:test"
import { handleAdminRequest } from "../admin"
import { FakeDatabase, cloneState } from "./helpers/fake-db"
import {
  ADMIN_SESSION,
  ADMIN_USER_ID,
  ARTIST_A,
  ARTIST_FUTURE,
  CATEGORY_A,
  CATEGORY_FUTURE,
  ORIGIN,
  PLAYLIST_A,
  PLAYLIST_FUTURE,
  PODCAST_A,
  PODCAST_B,
  PODCAST_FUTURE,
  createCatalogueState,
} from "./helpers/fixtures"

const NEW_PLAYLIST_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1"
const REQUEST_1 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1"
const REQUEST_2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2"
const REQUEST_3 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3"
const REQUEST_4 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb4"

interface RequestOptions {
  body?: unknown
  requestId?: string
}

function makeRequest(
  method: string,
  path: string,
  options: RequestOptions = {}
): Request {
  const headers = new Headers({
    cookie: "session=token",
    origin: ORIGIN,
  })
  if (options.requestId) headers.set("x-request-id", options.requestId)
  let body: string | undefined
  if (options.body !== undefined) {
    headers.set("content-type", "application/json")
    body = JSON.stringify(options.body)
  }
  return new Request(`${ORIGIN}${path}`, { method, headers, body })
}

async function playlistItemIds(
  db: FakeDatabase,
  playlistId: string
): Promise<string[]> {
  return db.state.playlistItems
    .filter((item) => item.playlist_id === playlistId)
    .sort((left, right) => left.sort_order - right.sort_order)
    .map((item) => item.podcast_id)
}

test("admin playlist create/update/delete replace items and audit each write", async () => {
  const db = new FakeDatabase({
    session: ADMIN_SESSION,
    state: createCatalogueState(),
  })

  const created = await handleAdminRequest(
    makeRequest("POST", "/api/admin/playlists", {
      body: {
        id: NEW_PLAYLIST_ID,
        name: "New Playlist",
        description: "New description",
        cover_art: "https://cdn.example.test/playlist-new.jpg",
        podcast_ids: [PODCAST_B, PODCAST_A],
      },
      requestId: REQUEST_1,
    }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(created.status, 201)
  const createdBody = (await created.json()) as {
    id: string
    name: string
    podcast_ids: string[]
    coverArt: string | null
  }
  assert.equal(createdBody.id, NEW_PLAYLIST_ID)
  assert.equal(createdBody.name, "New Playlist")
  assert.deepEqual(createdBody.podcast_ids, [PODCAST_B, PODCAST_A])
  assert.equal(
    createdBody.coverArt,
    "https://cdn.example.test/playlist-new.jpg"
  )
  assert.ok(
    db.state.playlists.some((playlist) => playlist.id === NEW_PLAYLIST_ID)
  )
  assert.deepEqual(await playlistItemIds(db, NEW_PLAYLIST_ID), [
    PODCAST_B,
    PODCAST_A,
  ])
  const createdItems = db.state.playlistItems
    .filter((item) => item.playlist_id === NEW_PLAYLIST_ID)
    .sort((left, right) => left.sort_order - right.sort_order)
  assert.deepEqual(
    createdItems.map((item) => item.sort_order),
    [1, 2]
  )

  const updated = await handleAdminRequest(
    makeRequest("PUT", `/api/admin/playlists/${PLAYLIST_A}`, {
      body: { name: "Playlist Updated", podcast_ids: [PODCAST_A] },
      requestId: REQUEST_2,
    }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(updated.status, 200)
  const updatedBody = (await updated.json()) as {
    name: string
    podcast_ids: string[]
  }
  assert.equal(updatedBody.name, "Playlist Updated")
  assert.deepEqual(updatedBody.podcast_ids, [PODCAST_A])
  assert.equal(
    db.state.playlists.find((playlist) => playlist.id === PLAYLIST_A)?.name,
    "Playlist Updated"
  )
  assert.deepEqual(await playlistItemIds(db, PLAYLIST_A), [PODCAST_A])

  assert.equal(db.state.auditLog.length, 2)
  const createAudit = db.state.auditLog[0]
  assert.equal(createAudit.actor_user_id, ADMIN_USER_ID)
  assert.equal(createAudit.action, "create")
  assert.equal(createAudit.target_table, "playlists")
  assert.equal(createAudit.target_id, NEW_PLAYLIST_ID)
  assert.equal(createAudit.before_summary, null)
  assert.deepEqual(
    (createAudit.after_summary as { podcast_ids: string[] }).podcast_ids,
    [PODCAST_B, PODCAST_A]
  )
  assert.equal(createAudit.request_id, REQUEST_1)

  const updateAudit = db.state.auditLog[1]
  assert.equal(updateAudit.action, "update")
  assert.equal(updateAudit.target_table, "playlists")
  assert.equal(updateAudit.target_id, PLAYLIST_A)
  assert.deepEqual(
    (updateAudit.before_summary as { podcast_ids: string[] }).podcast_ids,
    [PODCAST_B, PODCAST_A, PODCAST_FUTURE]
  )
  assert.deepEqual(
    (updateAudit.after_summary as { podcast_ids: string[] }).podcast_ids,
    [PODCAST_A]
  )
  assert.equal(updateAudit.request_id, REQUEST_2)
  assert.equal(db.stats.commits, 2)
  assert.equal(db.stats.rollbacks, 0)

  const deleted = await handleAdminRequest(
    makeRequest("DELETE", `/api/admin/playlists/${PLAYLIST_A}`, {
      requestId: REQUEST_3,
    }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(deleted.status, 200)
  assert.deepEqual(await deleted.json(), { success: true, id: PLAYLIST_A })
  assert.equal(
    db.state.playlists.some((playlist) => playlist.id === PLAYLIST_A),
    false
  )
  assert.deepEqual(await playlistItemIds(db, PLAYLIST_A), [])
  assert.equal(db.state.auditLog.length, 3)
  const deleteAudit = db.state.auditLog[2]
  assert.equal(deleteAudit.action, "delete")
  assert.equal(deleteAudit.target_table, "playlists")
  assert.equal(deleteAudit.target_id, PLAYLIST_A)
  assert.deepEqual(
    (deleteAudit.before_summary as { podcast_ids: string[] }).podcast_ids,
    [PODCAST_A]
  )
  assert.equal(deleteAudit.after_summary, null)
  assert.equal(deleteAudit.request_id, REQUEST_3)
  assert.equal(db.stats.commits, 3)
  assert.equal(db.stats.rollbacks, 0)
  assert.equal(db.stats.releases, 3)
})

test("admin playlist reorder atomically replaces ordered items and audits before/after", async () => {
  const db = new FakeDatabase({
    session: ADMIN_SESSION,
    state: createCatalogueState(),
  })

  const response = await handleAdminRequest(
    makeRequest("PUT", `/api/admin/playlists/${PLAYLIST_A}/reorder`, {
      body: { podcast_ids: [PODCAST_A, PODCAST_B] },
      requestId: REQUEST_4,
    }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(response.status, 200)
  const body = (await response.json()) as {
    id: string
    podcast_ids: string[]
  }
  assert.equal(body.id, PLAYLIST_A)
  assert.deepEqual(body.podcast_ids, [PODCAST_A, PODCAST_B])
  assert.deepEqual(await playlistItemIds(db, PLAYLIST_A), [
    PODCAST_A,
    PODCAST_B,
  ])

  assert.equal(db.state.auditLog.length, 1)
  const audit = db.state.auditLog[0]
  assert.equal(audit.actor_user_id, ADMIN_USER_ID)
  assert.equal(audit.action, "reorder")
  assert.equal(audit.target_table, "playlists")
  assert.equal(audit.target_id, PLAYLIST_A)
  assert.deepEqual(
    (audit.before_summary as { podcast_ids: string[] }).podcast_ids,
    [PODCAST_B, PODCAST_A, PODCAST_FUTURE]
  )
  assert.deepEqual(
    (audit.after_summary as { podcast_ids: string[] }).podcast_ids,
    [PODCAST_A, PODCAST_B]
  )
  assert.equal(audit.request_id, REQUEST_4)
  assert.equal(db.stats.connects, 1)
  assert.equal(db.stats.commits, 1)
  assert.equal(db.stats.rollbacks, 0)
  assert.equal(db.stats.releases, 1)

  const readBack = await handleAdminRequest(
    makeRequest("GET", `/api/admin/playlists/${PLAYLIST_A}`),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(readBack.status, 200)
  const readBackBody = (await readBack.json()) as {
    podcast_ids: string[]
  }
  assert.deepEqual(readBackBody.podcast_ids, [PODCAST_A, PODCAST_B])

  const list = await handleAdminRequest(
    makeRequest("GET", "/api/admin/playlists"),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(list.status, 200)
  const listBody = (await list.json()) as Array<{ id: string }>
  assert.ok(listBody.some((playlist) => playlist.id === PLAYLIST_FUTURE))
})

test("admin playlist reorder rolls back when inserted row count mismatches", async () => {
  const initial = createCatalogueState()
  const baseline = cloneState(initial)
  const db = new FakeDatabase({
    session: ADMIN_SESSION,
    state: initial,
    hooks: {
      rowCountWhen: (sql, _values, actual) =>
        sql.startsWith("INSERT INTO admin_playlist_items")
          ? actual - 1
          : actual,
    },
  })

  const response = await handleAdminRequest(
    makeRequest("PUT", `/api/admin/playlists/${PLAYLIST_A}/reorder`, {
      body: { podcast_ids: [PODCAST_A, PODCAST_B] },
      requestId: REQUEST_4,
    }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(response.status, 500)
  assert.deepEqual(await response.json(), { error: "write_failed" })
  assert.deepEqual(db.state, baseline)
  assert.equal(db.state.auditLog.length, 0)
  assert.equal(db.stats.connects, 1)
  assert.equal(db.stats.begins, 1)
  assert.equal(db.stats.commits, 0)
  assert.equal(db.stats.rollbacks, 1)
  assert.equal(db.stats.releases, 1)
  const txLog = db.log.filter((entry) => entry.inTransaction)
  assert.equal(txLog[0].sql, "BEGIN")
  const insertIndex = txLog.findIndex((entry) =>
    entry.sql.startsWith("INSERT INTO admin_playlist_items")
  )
  const rollbackIndex = txLog.findIndex((entry) => entry.sql === "ROLLBACK")
  assert.ok(insertIndex >= 0)
  assert.ok(rollbackIndex > insertIndex)
  assert.equal(
    txLog.some((entry) => entry.sql === "COMMIT"),
    false
  )
  assert.equal(
    txLog.some((entry) => entry.sql.startsWith("INSERT INTO admin_audit_log")),
    false
  )
})

test("admin artist and category CRUD work transactionally with audit rows", async () => {
  const resources = [
    {
      resource: "artists",
      collection: "artists" as const,
      links: "podcastArtists" as const,
      linkKey: "artist_uuid" as const,
      existingId: ARTIST_A,
      futureId: ARTIST_FUTURE,
      existingName: "Artist A",
    },
    {
      resource: "categories",
      collection: "categories" as const,
      links: "podcastCategories" as const,
      linkKey: "category_uuid" as const,
      existingId: CATEGORY_A,
      futureId: CATEGORY_FUTURE,
      existingName: "Category A",
    },
  ]

  for (const config of resources) {
    const db = new FakeDatabase({
      session: ADMIN_SESSION,
      state: createCatalogueState(),
    })

    const list = await handleAdminRequest(
      makeRequest("GET", `/api/admin/${config.resource}`),
      ORIGIN,
      db,
      { env: {} }
    )
    assert.equal(list.status, 200)
    const listBody = (await list.json()) as Array<{ uuid: string }>
    assert.equal(listBody.length, 2)
    assert.ok(listBody.some((item) => item.uuid === config.futureId))

    const detail = await handleAdminRequest(
      makeRequest("GET", `/api/admin/${config.resource}/${config.existingId}`),
      ORIGIN,
      db,
      { env: {} }
    )
    assert.equal(detail.status, 200)
    const detailBody = (await detail.json()) as { uuid: string; name: string }
    assert.equal(detailBody.uuid, config.existingId)
    assert.equal(detailBody.name, config.existingName)

    const created = await handleAdminRequest(
      makeRequest("POST", `/api/admin/${config.resource}`, {
        body: {
          name: `New ${config.resource}`,
          description: "Created description",
          image_url: "https://cdn.example.test/new-image.jpg",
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
    }
    assert.ok(createdBody.uuid)
    assert.equal(createdBody.name, `New ${config.resource}`)
    assert.equal(db.state[config.collection].length, 3)
    assert.ok(
      db.state[config.collection].some(
        (record) => record.uuid === createdBody.uuid
      )
    )

    const updated = await handleAdminRequest(
      makeRequest("PUT", `/api/admin/${config.resource}/${config.existingId}`, {
        body: {
          name: "Updated Name",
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
    assert.equal(updatedBody.uuid, config.existingId)
    assert.equal(updatedBody.name, "Updated Name")
    assert.equal(updatedBody.description, "")
    assert.equal(updatedBody.image_url, null)
    const storedUpdated = db.state[config.collection].find(
      (record) => record.uuid === config.existingId
    )
    assert.equal(storedUpdated?.name, "Updated Name")
    assert.equal(storedUpdated?.description, "")
    assert.equal(storedUpdated?.image_url, null)

    const deleted = await handleAdminRequest(
      makeRequest(
        "DELETE",
        `/api/admin/${config.resource}/${config.existingId}`,
        { requestId: REQUEST_3 }
      ),
      ORIGIN,
      db,
      { env: {} }
    )
    assert.equal(deleted.status, 200)
    assert.deepEqual(await deleted.json(), {
      success: true,
      id: config.existingId,
    })
    assert.equal(
      db.state[config.collection].some(
        (record) => record.uuid === config.existingId
      ),
      false
    )
    assert.equal(
      db.state[config.links].some(
        (link) =>
          (link as unknown as Record<string, unknown>)[config.linkKey] ===
          config.existingId
      ),
      false
    )

    assert.equal(db.state.auditLog.length, 3)
    const createAudit = db.state.auditLog[0]
    assert.equal(createAudit.actor_user_id, ADMIN_USER_ID)
    assert.equal(createAudit.action, "create")
    assert.equal(createAudit.target_table, config.resource)
    assert.equal(createAudit.target_id, createdBody.uuid)
    assert.equal(createAudit.before_summary, null)
    assert.equal(createAudit.request_id, REQUEST_1)

    const updateAudit = db.state.auditLog[1]
    assert.equal(updateAudit.action, "update")
    assert.equal(updateAudit.target_table, config.resource)
    assert.equal(updateAudit.target_id, config.existingId)
    assert.equal(
      (updateAudit.before_summary as { name: string }).name,
      config.existingName
    )
    assert.equal(
      (updateAudit.after_summary as { name: string }).name,
      "Updated Name"
    )
    assert.equal(updateAudit.request_id, REQUEST_2)

    const deleteAudit = db.state.auditLog[2]
    assert.equal(deleteAudit.action, "delete")
    assert.equal(deleteAudit.target_table, config.resource)
    assert.equal(deleteAudit.target_id, config.existingId)
    assert.equal(
      (deleteAudit.before_summary as { name: string }).name,
      "Updated Name"
    )
    assert.equal(deleteAudit.after_summary, null)
    assert.equal(deleteAudit.request_id, REQUEST_3)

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
  }
})
