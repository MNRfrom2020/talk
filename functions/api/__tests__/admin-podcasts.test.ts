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
  PAST,
  PLATFORM_A,
  PLATFORM_FUTURE,
  PODCAST_A,
  createCatalogueState,
} from "./helpers/fixtures"

const NEW_PODCAST_ID = "99999999-9999-4999-8999-999999999991"
const REQUEST_ID = "88888888-8888-4888-8888-888888888881"
const DELETE_REQUEST_ID = "88888888-8888-4888-8888-888888888882"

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

const validCreateBody = {
  id: NEW_PODCAST_ID,
  title: "New Episode",
  artist_uuids: [ARTIST_A],
  category_uuids: [CATEGORY_A],
  platform_ids: [PLATFORM_A],
  cover_art: "https://cdn.example.test/new-cover.jpg",
  audio_url: "https://cdn.example.test/new-audio.mp3",
  audio_sources: ["https://cdn.example.test/new-audio.mp3"],
  cover_art_sources: ["https://cdn.example.test/new-cover.jpg"],
  duration: 300,
  created_at: PAST,
}

test("admin podcast create/delete run in transactions and write audit rows", async () => {
  const db = new FakeDatabase({
    session: ADMIN_SESSION,
    state: createCatalogueState(),
  })

  const createStart = db.log.length
  const created = await handleAdminRequest(
    makeRequest("POST", "/api/admin/podcasts", {
      body: validCreateBody,
      requestId: REQUEST_ID,
    }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(created.status, 201)
  const createdBody = (await created.json()) as {
    id: string
    title: string
    artist: string[]
    artist_uuids: string[]
    categories: string[]
    category_uuids: string[]
    platforms: string[]
    platform_ids: string[]
    duration: number
  }
  assert.equal(createdBody.id, NEW_PODCAST_ID)
  assert.equal(createdBody.title, "New Episode")
  assert.deepEqual(createdBody.artist, ["Artist A"])
  assert.deepEqual(createdBody.artist_uuids, [ARTIST_A])
  assert.deepEqual(createdBody.categories, ["Category A"])
  assert.deepEqual(createdBody.category_uuids, [CATEGORY_A])
  assert.deepEqual(createdBody.platforms, ["Platform A"])
  assert.deepEqual(createdBody.platform_ids, [PLATFORM_A])
  assert.equal(createdBody.duration, 300)

  const stored = db.state.podcasts.find(
    (podcast) => podcast.id === NEW_PODCAST_ID
  )
  assert.ok(stored)
  assert.equal(stored.title, "New Episode")
  assert.deepEqual(
    db.state.podcastArtists.filter(
      (link) => link.podcast_id === NEW_PODCAST_ID
    ),
    [{ podcast_id: NEW_PODCAST_ID, artist_uuid: ARTIST_A }]
  )
  assert.deepEqual(
    db.state.podcastCategories.filter(
      (link) => link.podcast_id === NEW_PODCAST_ID
    ),
    [{ podcast_id: NEW_PODCAST_ID, category_uuid: CATEGORY_A }]
  )
  assert.deepEqual(
    db.state.podcastPlatforms.filter(
      (link) => link.podcast_id === NEW_PODCAST_ID
    ),
    [{ podcast_id: NEW_PODCAST_ID, platform_id: PLATFORM_A }]
  )

  assert.equal(db.state.auditLog.length, 1)
  const createAudit = db.state.auditLog[0]
  assert.equal(createAudit.actor_user_id, ADMIN_USER_ID)
  assert.equal(createAudit.action, "create")
  assert.equal(createAudit.target_table, "podcasts")
  assert.equal(createAudit.target_id, NEW_PODCAST_ID)
  assert.equal(createAudit.before_summary, null)
  assert.equal(
    (createAudit.after_summary as { title: string }).title,
    "New Episode"
  )
  assert.equal(createAudit.request_id, REQUEST_ID)

  const createLog = db.log.slice(createStart)
  assert.equal(createLog[0].sql.includes("FROM app_sessions s"), true)
  assert.equal(createLog[0].inTransaction, false)
  assert.equal(createLog[1].sql, "BEGIN")
  assert.equal(createLog[createLog.length - 1].sql, "COMMIT")
  assert.ok(
    createLog.some(
      (entry) =>
        entry.inTransaction &&
        entry.sql.startsWith("INSERT INTO admin_audit_log")
    )
  )
  assert.ok(
    createLog.every((entry, index) => index === 0 || entry.inTransaction)
  )
  assert.equal(db.stats.connects, 1)
  assert.equal(db.stats.begins, 1)
  assert.equal(db.stats.commits, 1)
  assert.equal(db.stats.rollbacks, 0)
  assert.equal(db.stats.releases, 1)

  const deleteStart = db.log.length
  const deleted = await handleAdminRequest(
    makeRequest("DELETE", `/api/admin/podcasts/${NEW_PODCAST_ID}`, {
      requestId: DELETE_REQUEST_ID,
    }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(deleted.status, 200)
  assert.deepEqual(await deleted.json(), {
    success: true,
    id: NEW_PODCAST_ID,
  })
  assert.equal(
    db.state.podcasts.some((podcast) => podcast.id === NEW_PODCAST_ID),
    false
  )
  assert.equal(
    db.state.podcastArtists.some((link) => link.podcast_id === NEW_PODCAST_ID),
    false
  )
  assert.equal(
    db.state.podcastCategories.some(
      (link) => link.podcast_id === NEW_PODCAST_ID
    ),
    false
  )
  assert.equal(
    db.state.podcastPlatforms.some(
      (link) => link.podcast_id === NEW_PODCAST_ID
    ),
    false
  )
  assert.equal(db.state.auditLog.length, 2)
  const deleteAudit = db.state.auditLog[1]
  assert.equal(deleteAudit.action, "delete")
  assert.equal(deleteAudit.target_table, "podcasts")
  assert.equal(deleteAudit.target_id, NEW_PODCAST_ID)
  assert.equal(
    (deleteAudit.before_summary as { title: string }).title,
    "New Episode"
  )
  assert.equal(deleteAudit.after_summary, null)
  assert.equal(deleteAudit.request_id, DELETE_REQUEST_ID)
  const deleteLog = db.log.slice(deleteStart)
  assert.equal(deleteLog[1].sql, "BEGIN")
  assert.equal(deleteLog[deleteLog.length - 1].sql, "COMMIT")
  assert.equal(db.stats.commits, 2)
  assert.equal(db.stats.rollbacks, 0)
  assert.equal(db.stats.releases, 2)
})

test("admin rejects invalid URL schemes before opening a transaction", async () => {
  const db = new FakeDatabase({
    session: ADMIN_SESSION,
    state: createCatalogueState(),
  })
  const before = cloneState(db.state)

  for (const patch of [
    { audio_url: "javascript:alert(1)" },
    { cover_art: "http://cdn.example.test/cover.jpg" },
    { audio_sources: ["javascript:alert(1)"] },
    { cover_art_sources: ["http://cdn.example.test/cover.jpg"] },
    {
      audio_sources: [
        "https://cdn.example.test/a.mp3https://cdn.example.test/b.mp3",
      ],
    },
  ]) {
    const response = await handleAdminRequest(
      makeRequest("POST", "/api/admin/podcasts", {
        body: { ...validCreateBody, ...patch },
      }),
      ORIGIN,
      db,
      { env: {} }
    )
    assert.equal(response.status, 400)
    assert.deepEqual(await response.json(), { error: "invalid_request" })
  }

  assert.equal(db.stats.connects, 0)
  assert.equal(db.stats.begins, 0)
  assert.deepEqual(db.state, before)
})

test("admin podcast create and update normalize mirror lists and filter primary URLs", async () => {
  const db = new FakeDatabase({
    session: ADMIN_SESSION,
    state: createCatalogueState(),
  })

  const primaryAudio = "https://cdn.example.test/new-audio.mp3"
  const primaryCover = "https://cdn.example.test/new-cover.jpg"
  const created = await handleAdminRequest(
    makeRequest("POST", "/api/admin/podcasts", {
      body: {
        ...validCreateBody,
        audio_url: primaryAudio,
        cover_art: primaryCover,
        audio_sources: [
          "  https://cdn.example.test/mirror-1.mp3  ",
          "",
          "https://cdn.example.test/mirror-1.mp3",
          ` ${primaryAudio} `,
          "https://cdn.example.test/mirror-2.mp3",
        ],
        cover_art_sources: [
          "",
          " https://cdn.example.test/mirror-1.jpg ",
          "https://cdn.example.test/mirror-1.jpg",
          primaryCover,
        ],
      },
      requestId: REQUEST_ID,
    }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(created.status, 201)
  const createdBody = (await created.json()) as {
    audioSources: string[]
    coverArtSources: string[]
  }
  assert.deepEqual(createdBody.audioSources, [
    "https://cdn.example.test/mirror-1.mp3",
    "https://cdn.example.test/mirror-2.mp3",
  ])
  assert.deepEqual(createdBody.coverArtSources, [
    "https://cdn.example.test/mirror-1.jpg",
  ])

  const stored = db.state.podcasts.find(
    (podcast) => podcast.id === NEW_PODCAST_ID
  )
  assert.ok(stored)
  assert.deepEqual(stored.audio_sources, [
    "https://cdn.example.test/mirror-1.mp3",
    "https://cdn.example.test/mirror-2.mp3",
  ])
  assert.deepEqual(stored.cover_art_sources, [
    "https://cdn.example.test/mirror-1.jpg",
  ])

  const updated = await handleAdminRequest(
    makeRequest("PATCH", `/api/admin/podcasts/${PODCAST_A}`, {
      body: {
        audio_sources: [
          "  https://cdn.example.test/mirror-1.mp3  ",
          "",
          "https://cdn.example.test/mirror-1.mp3",
          " https://cdn.example.test/audio.mp3 ",
          "https://cdn.example.test/mirror-2.mp3",
        ],
        cover_art_sources: [
          "https://cdn.example.test/mirror-1.jpg",
          "https://cdn.example.test/mirror-1.jpg",
          "https://cdn.example.test/cover.jpg",
        ],
      },
      requestId: REQUEST_ID,
    }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(updated.status, 200)
  const updatedBody = (await updated.json()) as {
    audioSources: string[]
    coverArtSources: string[]
  }
  assert.deepEqual(updatedBody.audioSources, [
    "https://cdn.example.test/mirror-1.mp3",
    "https://cdn.example.test/mirror-2.mp3",
  ])
  assert.deepEqual(updatedBody.coverArtSources, [
    "https://cdn.example.test/mirror-1.jpg",
  ])
  const podcast = db.state.podcasts.find((item) => item.id === PODCAST_A)
  assert.deepEqual(podcast?.audio_sources, updatedBody.audioSources)
  assert.deepEqual(podcast?.cover_art_sources, updatedBody.coverArtSources)

  const primaryChanged = await handleAdminRequest(
    makeRequest("PATCH", `/api/admin/podcasts/${PODCAST_A}`, {
      body: { audio_url: "https://cdn.example.test/mirror-2.mp3" },
      requestId: REQUEST_ID,
    }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(primaryChanged.status, 200)
  const primaryChangedBody = (await primaryChanged.json()) as {
    audioSources: string[]
  }
  assert.deepEqual(primaryChangedBody.audioSources, [
    "https://cdn.example.test/mirror-1.mp3",
  ])
})

test("admin podcast update replaces relations atomically and writes before/after audit", async () => {
  const db = new FakeDatabase({
    session: ADMIN_SESSION,
    state: createCatalogueState(),
  })

  const response = await handleAdminRequest(
    makeRequest("PUT", `/api/admin/podcasts/${PODCAST_A}`, {
      body: {
        title: "Updated A",
        artist_uuids: [ARTIST_FUTURE],
        category_uuids: [CATEGORY_FUTURE],
        platform_ids: [PLATFORM_FUTURE],
      },
      requestId: REQUEST_ID,
    }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(response.status, 200)
  const body = (await response.json()) as {
    id: string
    title: string
    artist_uuids: string[]
    category_uuids: string[]
    platform_ids: string[]
  }
  assert.equal(body.title, "Updated A")
  assert.deepEqual(body.artist_uuids, [ARTIST_FUTURE])
  assert.deepEqual(body.category_uuids, [CATEGORY_FUTURE])
  assert.deepEqual(body.platform_ids, [PLATFORM_FUTURE])

  const podcast = db.state.podcasts.find((item) => item.id === PODCAST_A)
  assert.equal(podcast?.title, "Updated A")
  assert.deepEqual(
    db.state.podcastArtists
      .filter((link) => link.podcast_id === PODCAST_A)
      .map((link) => link.artist_uuid),
    [ARTIST_FUTURE]
  )
  assert.deepEqual(
    db.state.podcastCategories
      .filter((link) => link.podcast_id === PODCAST_A)
      .map((link) => link.category_uuid),
    [CATEGORY_FUTURE]
  )
  assert.deepEqual(
    db.state.podcastPlatforms
      .filter((link) => link.podcast_id === PODCAST_A)
      .map((link) => link.platform_id),
    [PLATFORM_FUTURE]
  )

  assert.equal(db.state.auditLog.length, 1)
  const audit = db.state.auditLog[0]
  assert.equal(audit.action, "update")
  assert.equal(audit.target_table, "podcasts")
  assert.equal(audit.target_id, PODCAST_A)
  assert.equal((audit.before_summary as { title: string }).title, "Episode A")
  assert.equal((audit.after_summary as { title: string }).title, "Updated A")
  assert.equal(audit.request_id, REQUEST_ID)

  assert.equal(db.stats.connects, 1)
  assert.equal(db.stats.commits, 1)
  assert.equal(db.stats.rollbacks, 0)
  assert.equal(db.stats.releases, 1)
  const txLog = db.log.filter((entry) => entry.inTransaction)
  assert.equal(txLog[0].sql, "BEGIN")
  assert.equal(txLog[txLog.length - 1].sql, "COMMIT")
  assert.ok(
    txLog.some((entry) => entry.sql.startsWith("DELETE FROM podcast_artists"))
  )
  assert.ok(
    txLog.some((entry) => entry.sql.startsWith("INSERT INTO podcast_artists"))
  )
  assert.ok(
    txLog.some((entry) =>
      entry.sql.startsWith("DELETE FROM podcast_categories")
    )
  )
  assert.ok(
    txLog.some((entry) =>
      entry.sql.startsWith("INSERT INTO podcast_categories")
    )
  )
  assert.ok(
    txLog.some((entry) =>
      entry.sql.startsWith("DELETE FROM podcast_platforms")
    )
  )
  assert.ok(
    txLog.some((entry) =>
      entry.sql.startsWith("INSERT INTO podcast_platforms")
    )
  )
})

test("admin podcast update accepts platform-only relation changes", async () => {
  const db = new FakeDatabase({
    session: ADMIN_SESSION,
    state: createCatalogueState(),
  })

  const response = await handleAdminRequest(
    makeRequest("PATCH", `/api/admin/podcasts/${PODCAST_A}`, {
      body: { platform_ids: [PLATFORM_FUTURE] },
      requestId: REQUEST_ID,
    }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(response.status, 200)
  const body = (await response.json()) as {
    platform_ids: string[]
  }
  assert.deepEqual(body.platform_ids, [PLATFORM_FUTURE])
  assert.deepEqual(
    db.state.podcastPlatforms
      .filter((link) => link.podcast_id === PODCAST_A)
      .map((link) => link.platform_id),
    [PLATFORM_FUTURE]
  )
  assert.equal(db.state.auditLog.length, 1)
  assert.equal(db.state.auditLog[0].action, "update")
})

test("admin podcast update rolls back parent and relation changes on error", async () => {
  const initial = createCatalogueState()
  const baseline = cloneState(initial)
  const db = new FakeDatabase({
    session: ADMIN_SESSION,
    state: initial,
    hooks: {
      failWhen: (sql) => sql.startsWith("INSERT INTO podcast_categories"),
    },
  })

  const response = await handleAdminRequest(
    makeRequest("PUT", `/api/admin/podcasts/${PODCAST_A}`, {
      body: {
        title: "Must Roll Back",
        artist_uuids: [ARTIST_FUTURE],
        category_uuids: [CATEGORY_A],
        platform_ids: [PLATFORM_FUTURE],
      },
    }),
    ORIGIN,
    db,
    { env: {} }
  )
  assert.equal(response.status, 500)
  assert.deepEqual(await response.json(), { error: "internal_error" })

  assert.deepEqual(db.state, baseline)
  assert.equal(db.state.auditLog.length, 0)
  assert.equal(db.stats.connects, 1)
  assert.equal(db.stats.begins, 1)
  assert.equal(db.stats.commits, 0)
  assert.equal(db.stats.rollbacks, 1)
  assert.equal(db.stats.releases, 1)
  assert.ok(db.log.some((entry) => entry.sql === "ROLLBACK"))
  assert.equal(
    db.log.some((entry) => entry.sql === "COMMIT"),
    false
  )
  const rollbackIndex = db.log.findIndex((entry) => entry.sql === "ROLLBACK")
  const failedInsertIndex = db.log.findIndex((entry) =>
    entry.sql.startsWith("INSERT INTO podcast_categories")
  )
  assert.ok(failedInsertIndex >= 0)
  assert.ok(rollbackIndex > failedInsertIndex)
})
