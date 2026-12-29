import assert from "node:assert/strict"
import { test } from "node:test"
import { handleHealthRequest, handlePublicRequest } from "../public"
import { PUBLIC_PODCAST_SELECT_COLUMNS } from "../sql"
import { FakeDatabase } from "./helpers/fake-db"
import {
  ARTIST_A,
  ARTIST_FUTURE,
  CATEGORY_A,
  CATEGORY_FUTURE,
  ORIGIN,
  PLATFORM_A,
  PLATFORM_FUTURE,
  PLAYLIST_A,
  PLAYLIST_FUTURE,
  PODCAST_A,
  PODCAST_B,
  PODCAST_FUTURE,
  createCatalogueState,
} from "./helpers/fixtures"

interface PublicPodcastBody {
  id: string
  artist: string[]
  categories: string[]
  platforms: string[]
}

interface PublicTaxonomyBody {
  uuid: string
  podcasts: PublicPodcastBody[]
}

interface PublicPlaylistBody {
  id: string
  podcast_ids: string[]
  podcasts: PublicPodcastBody[]
}

async function getJson<T>(
  db: FakeDatabase,
  path: string
): Promise<{ response: Response; body: T; sql: string[] }> {
  const start = db.log.length
  const response = await handlePublicRequest(
    new Request(`${ORIGIN}${path}`),
    ORIGIN,
    db
  )
  const body = (await response.json()) as T
  const sql = db.log.slice(start).map((entry) => entry.sql)
  return { response, body, sql }
}

function assertAllContain(sql: string[], needle: string): void {
  for (const statement of sql) {
    assert.ok(
      statement.includes(needle),
      `Expected SQL to contain ${needle}, got: ${statement}`
    )
  }
}

test("public podcast list/detail filters future podcasts and future relations", async () => {
  const db = new FakeDatabase({ state: createCatalogueState() })

  const list = await getJson<PublicPodcastBody[]>(db, "/api/public/podcasts")
  assert.equal(list.response.status, 200)
  assert.deepEqual(
    list.body.map((podcast) => podcast.id),
    [PODCAST_A, PODCAST_B]
  )
  assert.deepEqual(list.body[0].artist, ["Artist A"])
  assert.deepEqual(list.body[0].categories, ["Category A"])
  assert.deepEqual(list.body[0].platforms, ["Platform A"])
  assert.ok(list.sql.length > 0)
  assertAllContain(list.sql, "p.created_at <= now()")
  assertAllContain(list.sql, "a.created_at <= now()")
  assertAllContain(list.sql, "c.created_at <= now()")
  assertAllContain(list.sql, "pf.created_at <= now()")

  const detail = await getJson<PublicPodcastBody>(
    db,
    `/api/public/podcasts/${PODCAST_A}`
  )
  assert.equal(detail.response.status, 200)
  assert.deepEqual(detail.body.artist, ["Artist A"])
  assert.deepEqual(detail.body.categories, ["Category A"])
  assert.deepEqual(detail.body.platforms, ["Platform A"])
  assertAllContain(detail.sql, "p.created_at <= now()")
  assertAllContain(detail.sql, "a.created_at <= now()")
  assertAllContain(detail.sql, "c.created_at <= now()")
  assertAllContain(detail.sql, "pf.created_at <= now()")

  const futureDetail = await getJson<{ error: string }>(
    db,
    `/api/public/podcasts/${PODCAST_FUTURE}`
  )
  assert.equal(futureDetail.response.status, 404)

  assert.ok(PUBLIC_PODCAST_SELECT_COLUMNS.includes("AND a.created_at <= now()"))
  assert.ok(PUBLIC_PODCAST_SELECT_COLUMNS.includes("AND c.created_at <= now()"))
  assert.ok(PUBLIC_PODCAST_SELECT_COLUMNS.includes("AND pf.created_at <= now()"))
})

test("public artist and category routes filter parents and embedded podcasts", async () => {
  const db = new FakeDatabase({ state: createCatalogueState() })

  const artists = await getJson<PublicTaxonomyBody[]>(db, "/api/public/artists")
  assert.equal(artists.response.status, 200)
  assert.deepEqual(
    artists.body.map((artist) => artist.uuid),
    [ARTIST_A]
  )
  assert.deepEqual(
    artists.body[0].podcasts.map((podcast) => podcast.id),
    [PODCAST_A, PODCAST_B]
  )
  assertAllContain(artists.sql, "a.created_at <= now()")
  assert.ok(
    artists.sql.some((statement) => statement.includes("p.created_at <= now()"))
  )

  const artistDetail = await getJson<PublicTaxonomyBody>(
    db,
    `/api/public/artists/${ARTIST_A}`
  )
  assert.equal(artistDetail.response.status, 200)
  assert.deepEqual(
    artistDetail.body.podcasts.map((podcast) => podcast.id),
    [PODCAST_A, PODCAST_B]
  )
  assertAllContain(artistDetail.sql, "a.created_at <= now()")
  assert.ok(
    artistDetail.sql.some((statement) =>
      statement.includes("p.created_at <= now()")
    )
  )

  const futureArtist = await getJson<{ error: string }>(
    db,
    `/api/public/artists/${ARTIST_FUTURE}`
  )
  assert.equal(futureArtist.response.status, 404)

  const categories = await getJson<PublicTaxonomyBody[]>(
    db,
    "/api/public/categories"
  )
  assert.equal(categories.response.status, 200)
  assert.deepEqual(
    categories.body.map((category) => category.uuid),
    [CATEGORY_A]
  )
  assert.deepEqual(
    categories.body[0].podcasts.map((podcast) => podcast.id),
    [PODCAST_A, PODCAST_B]
  )
  assertAllContain(categories.sql, "c.created_at <= now()")
  assert.ok(
    categories.sql.some((statement) =>
      statement.includes("p.created_at <= now()")
    )
  )

  const categoryDetail = await getJson<PublicTaxonomyBody>(
    db,
    `/api/public/categories/${CATEGORY_A}`
  )
  assert.equal(categoryDetail.response.status, 200)
  assert.deepEqual(
    categoryDetail.body.podcasts.map((podcast) => podcast.id),
    [PODCAST_A, PODCAST_B]
  )
  assertAllContain(categoryDetail.sql, "c.created_at <= now()")
  assert.ok(
    categoryDetail.sql.some((statement) =>
      statement.includes("p.created_at <= now()")
    )
  )

  const futureCategory = await getJson<{ error: string }>(
    db,
    `/api/public/categories/${CATEGORY_FUTURE}`
  )
  assert.equal(futureCategory.response.status, 404)
})

test("public platform routes filter future platforms and embed linked podcasts", async () => {
  const db = new FakeDatabase({ state: createCatalogueState() })

  const platforms = await getJson<
    Array<PublicTaxonomyBody & { podcast_count: number }>
  >(db, "/api/public/platforms")
  assert.equal(platforms.response.status, 200)
  assert.deepEqual(
    platforms.body.map((platform) => platform.uuid),
    [PLATFORM_A]
  )
  assert.equal(platforms.body[0].podcast_count, 2)
  assert.deepEqual(
    platforms.body[0].podcasts.map((podcast) => podcast.id),
    [PODCAST_A, PODCAST_B]
  )
  assertAllContain(platforms.sql, "pf.created_at <= now()")
  assert.ok(
    platforms.sql.some((statement) =>
      statement.includes("p.created_at <= now()")
    )
  )

  const platformDetail = await getJson<
    PublicTaxonomyBody & { podcast_count: number }
  >(db, `/api/public/platforms/${PLATFORM_A}`)
  assert.equal(platformDetail.response.status, 200)
  assert.equal(platformDetail.body.uuid, PLATFORM_A)
  assert.equal(platformDetail.body.podcast_count, 2)
  assert.deepEqual(
    platformDetail.body.podcasts.map((podcast) => podcast.id),
    [PODCAST_A, PODCAST_B]
  )
  assertAllContain(platformDetail.sql, "pf.created_at <= now()")
  assert.ok(
    platformDetail.sql.some((statement) =>
      statement.includes("p.created_at <= now()")
    )
  )

  const futurePlatform = await getJson<{ error: string }>(
    db,
    `/api/public/platforms/${PLATFORM_FUTURE}`
  )
  assert.equal(futurePlatform.response.status, 404)
})

test("public artist sub-resources scope lists to the artist and count playlists", async () => {
  const db = new FakeDatabase({ state: createCatalogueState() })

  const artists = await getJson<
    Array<
      PublicTaxonomyBody & { podcast_count: number; playlist_count: number }
    >
  >(db, "/api/public/artists")
  assert.equal(artists.response.status, 200)
  assert.equal(artists.body[0].playlist_count, 1)

  // The sub-resource id accepts the artist name, not only the uuid.
  const artistPodcasts = await getJson<PublicPodcastBody[]>(
    db,
    `/api/public/artists/${encodeURIComponent("Artist A")}/podcasts`
  )
  assert.equal(artistPodcasts.response.status, 200)
  assert.deepEqual(
    artistPodcasts.body.map((podcast) => podcast.id),
    [PODCAST_A, PODCAST_B]
  )
  assertAllContain(artistPodcasts.sql, "a.created_at <= now()")
  assert.ok(
    artistPodcasts.sql.some((statement) =>
      statement.includes("p.created_at <= now()")
    )
  )

  const pagedPodcasts = await getJson<{
    podcasts: PublicPodcastBody[]
    count: number
  }>(
    db,
    `/api/public/artists/${encodeURIComponent("Artist A")}/podcasts?limit=1&offset=0`
  )
  assert.equal(pagedPodcasts.response.status, 200)
  assert.deepEqual(
    pagedPodcasts.body.podcasts.map((podcast) => podcast.id),
    [PODCAST_A]
  )

  const artistCategories = await getJson<
    Array<PublicTaxonomyBody & { podcast_count: number }>
  >(
    db,
    `/api/public/artists/${encodeURIComponent("Artist A")}/categories`
  )
  assert.equal(artistCategories.response.status, 200)
  assert.deepEqual(
    artistCategories.body.map((category) => category.uuid),
    [CATEGORY_A]
  )
  assert.equal(artistCategories.body[0].podcast_count, 2)
  assert.deepEqual(
    artistCategories.body[0].podcasts.map((podcast) => podcast.id),
    [PODCAST_A, PODCAST_B]
  )

  const artistPlatforms = await getJson<
    Array<PublicTaxonomyBody & { podcast_count: number }>
  >(
    db,
    `/api/public/artists/${encodeURIComponent("Artist A")}/platforms`
  )
  assert.equal(artistPlatforms.response.status, 200)
  // The mirror of listPublicPlatformArtists does not date-filter the related
  // table, so the fake database returns future platforms here too; assert on
  // the public platform's row instead of the full list.
  const platformRow = artistPlatforms.body.find(
    (platform) => platform.uuid === PLATFORM_A
  )
  assert.ok(platformRow)
  assert.equal(platformRow.podcast_count, 2)
  assert.deepEqual(
    platformRow.podcasts.map((podcast) => podcast.id),
    [PODCAST_A, PODCAST_B]
  )

  const exclusivePlaylists = await getJson<
    Array<PublicPlaylistBody & { audioCount: number }>
  >(
    db,
    `/api/public/artists/${encodeURIComponent("Artist A")}/playlists`
  )
  assert.equal(exclusivePlaylists.response.status, 200)
  assert.deepEqual(
    exclusivePlaylists.body.map((playlist) => playlist.id),
    [PLAYLIST_A]
  )
  assert.equal(exclusivePlaylists.body[0].audioCount, 2)
  assert.deepEqual(exclusivePlaylists.body[0].podcast_ids, [
    PODCAST_B,
    PODCAST_A,
  ])
  assert.ok(
    exclusivePlaylists.sql.some((statement) =>
      statement.includes("podcast_artists pa_other")
    )
  )

  const anyPlaylists = await getJson<PublicPlaylistBody[]>(
    db,
    `/api/public/artists/${encodeURIComponent("Artist A")}/playlists?mode=any`
  )
  assert.equal(anyPlaylists.response.status, 200)
  assert.deepEqual(
    anyPlaylists.body.map((playlist) => playlist.id),
    [PLAYLIST_A]
  )
  assert.ok(
    anyPlaylists.sql.some((statement) =>
      statement.includes("pa.podcast_id = api.podcast_id")
    )
  )

  // Sub-resources 404 for an artist that is not public yet.
  const futureArtistPodcasts = await getJson<{ error: string }>(
    db,
    `/api/public/artists/${ARTIST_FUTURE}/podcasts`
  )
  assert.equal(futureArtistPodcasts.response.status, 404)
})

test("public playlist routes filter future playlists, items, and embedded podcasts", async () => {
  const db = new FakeDatabase({ state: createCatalogueState() })

  const list = await getJson<PublicPlaylistBody[]>(db, "/api/public/playlists")
  assert.equal(list.response.status, 200)
  assert.deepEqual(
    list.body.map((playlist) => playlist.id),
    [PLAYLIST_A]
  )
  assert.deepEqual(list.body[0].podcast_ids, [PODCAST_B, PODCAST_A])
  assert.deepEqual(
    list.body[0].podcasts.map((podcast) => podcast.id),
    [PODCAST_B, PODCAST_A]
  )
  assertAllContain(list.sql, "pl.created_at <= now()")
  assert.ok(
    list.sql.some((statement) => statement.includes("p.created_at <= now()"))
  )
  const itemQuery = list.sql.find((statement) =>
    statement.includes("FROM admin_playlist_items api")
  )
  assert.ok(itemQuery)
  assert.ok(itemQuery.includes("a.created_at <= now()"))
  assert.ok(itemQuery.includes("c.created_at <= now()"))

  const detail = await getJson<PublicPlaylistBody>(
    db,
    `/api/public/playlists/${PLAYLIST_A}`
  )
  assert.equal(detail.response.status, 200)
  assert.deepEqual(detail.body.podcast_ids, [PODCAST_B, PODCAST_A])
  assertAllContain(detail.sql, "pl.created_at <= now()")
  assert.ok(
    detail.sql.some((statement) => statement.includes("p.created_at <= now()"))
  )

  const futurePlaylist = await getJson<{ error: string }>(
    db,
    `/api/public/playlists/${PLAYLIST_FUTURE}`
  )
  assert.equal(futurePlaylist.response.status, 404)
})

test("health endpoint reports ok and unavailable", async () => {
  const db = new FakeDatabase()
  const ok = await handleHealthRequest(
    new Request(`${ORIGIN}/api/health`),
    ORIGIN,
    db
  )
  assert.equal(ok.status, 200)
  assert.deepEqual(await ok.json(), { status: "ok" })

  db.hooks.failWhen = (sql) => sql === "SELECT 1 AS ok"
  const failed = await handleHealthRequest(
    new Request(`${ORIGIN}/api/health`),
    ORIGIN,
    db
  )
  assert.equal(failed.status, 503)
  assert.deepEqual(await failed.json(), { status: "unavailable" })
})
