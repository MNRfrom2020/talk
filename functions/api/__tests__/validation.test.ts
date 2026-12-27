import assert from "node:assert/strict"
import { test } from "node:test"
import {
  createArtistSchema,
  createCategorySchema,
  createPlaylistSchema,
  createPodcastSchema,
  isHttpsUrl,
  reorderPlaylistSchema,
  updateArtistSchema,
  updatePlaylistSchema,
  updatePodcastSchema,
} from "../validation"
import { ARTIST_A, CATEGORY_A, PODCAST_A, PODCAST_B } from "./helpers/fixtures"

const HTTPS_AUDIO = "https://cdn.example.test/audio.mp3"
const HTTPS_COVER = "https://cdn.example.test/cover.jpg"

test("isHttpsUrl accepts only absolute https URLs without credentials or unsafe chars", () => {
  assert.equal(isHttpsUrl(HTTPS_AUDIO), true)
  assert.equal(isHttpsUrl("https://cdn.example.test/a.mp3?token=abc"), true)
  assert.equal(isHttpsUrl("http://cdn.example.test/audio.mp3"), false)
  assert.equal(isHttpsUrl("javascript:alert(1)"), false)
  assert.equal(isHttpsUrl("data:audio/mpeg;base64,AAAA"), false)
  assert.equal(isHttpsUrl("//cdn.example.test/audio.mp3"), false)
  assert.equal(isHttpsUrl("https://user:pass@cdn.example.test/a.mp3"), false)
  assert.equal(isHttpsUrl("https://cdn.example.test/a b.mp3"), false)
  assert.equal(isHttpsUrl("https://cdn.example.test/\na.mp3"), false)
  assert.equal(isHttpsUrl(""), false)
})

test("podcast schemas accept https URLs and reject dangerous schemes", () => {
  const valid = {
    title: "Episode",
    artist_uuids: [ARTIST_A],
    category_uuids: [CATEGORY_A],
    cover_art: HTTPS_COVER,
    audio_url: HTTPS_AUDIO,
  }
  assert.equal(createPodcastSchema.safeParse(valid).success, true)

  for (const badUrl of [
    "javascript:alert(1)",
    "http://cdn.example.test/audio.mp3",
    "data:text/html,<script>alert(1)</script>",
  ]) {
    assert.equal(
      createPodcastSchema.safeParse({ ...valid, audio_url: badUrl }).success,
      false
    )
    assert.equal(
      createPodcastSchema.safeParse({ ...valid, cover_art: badUrl }).success,
      false
    )
    assert.equal(
      createPodcastSchema.safeParse({
        ...valid,
        audio_sources: [badUrl],
      }).success,
      false
    )
    assert.equal(
      createPodcastSchema.safeParse({
        ...valid,
        cover_art_sources: [badUrl],
      }).success,
      false
    )
  }

  assert.equal(
    createPodcastSchema.safeParse({ ...valid, unknown_field: true }).success,
    false
  )
  assert.equal(
    createPodcastSchema.safeParse({
      ...valid,
      artist_uuids: [ARTIST_A, ARTIST_A],
    }).success,
    false
  )
  assert.equal(
    createPodcastSchema.safeParse({
      ...valid,
      artist_uuids: [],
    }).success,
    false
  )

  assert.equal(
    updatePodcastSchema.safeParse({ title: "Updated" }).success,
    true
  )
  assert.equal(
    updatePodcastSchema.safeParse({ audio_url: "javascript:alert(1)" }).success,
    false
  )
})

test("playlist, artist, and category schemas enforce https image/cover URLs", () => {
  assert.equal(
    createPlaylistSchema.safeParse({
      name: "Playlist",
      cover_art: HTTPS_COVER,
      podcast_ids: [PODCAST_A, PODCAST_B],
    }).success,
    true
  )
  assert.equal(
    createPlaylistSchema.safeParse({ name: "Playlist", cover_art: "" }).success,
    true
  )
  assert.equal(
    createPlaylistSchema.safeParse({ name: "Playlist", cover_art: null })
      .success,
    true
  )
  assert.equal(
    createPlaylistSchema.safeParse({
      name: "Playlist",
      cover_art: "javascript:alert(1)",
    }).success,
    false
  )
  assert.equal(
    updatePlaylistSchema.safeParse({ cover_art: "http://example.test/a.jpg" })
      .success,
    false
  )

  assert.equal(
    createArtistSchema.safeParse({
      name: "Artist",
      image_url: HTTPS_COVER,
    }).success,
    true
  )
  assert.equal(
    createArtistSchema.safeParse({ name: "Artist", image_url: null }).success,
    true
  )
  assert.equal(
    createArtistSchema.safeParse({
      name: "Artist",
      image_url: "javascript:alert(1)",
    }).success,
    false
  )
  assert.equal(
    updateArtistSchema.safeParse({ image_url: "http://example.test/a.jpg" })
      .success,
    false
  )
  assert.equal(
    createCategorySchema.safeParse({
      name: "Category",
      image_url: "data:image/png;base64,AAAA",
    }).success,
    false
  )
})

test("reorder playlist schema validates ids and duplicates", () => {
  assert.equal(
    reorderPlaylistSchema.safeParse({ podcast_ids: [PODCAST_A, PODCAST_B] })
      .success,
    true
  )
  assert.equal(
    reorderPlaylistSchema.safeParse({ podcastIds: [PODCAST_B, PODCAST_A] })
      .success,
    true
  )
  assert.equal(reorderPlaylistSchema.safeParse({}).success, false)
  assert.equal(
    reorderPlaylistSchema.safeParse({ podcast_ids: [PODCAST_A, PODCAST_A] })
      .success,
    false
  )
  assert.equal(
    reorderPlaylistSchema.safeParse({ podcast_ids: ["not-a-uuid"] }).success,
    false
  )
  assert.equal(
    reorderPlaylistSchema.safeParse({
      podcast_ids: [PODCAST_A],
      extra: true,
    }).success,
    false
  )
})
