import { z } from "zod"

export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value)
}

export const uuidSchema = z.string().trim().regex(UUID_PATTERN, "Invalid UUID")

function hasUnsafeUrlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code <= 0x20 || code === 0x7f) return true
  }
  return false
}

export function isHttpsUrl(value: string): boolean {
  if (
    value.length === 0 ||
    value.length > 2048 ||
    hasUnsafeUrlCharacters(value)
  ) {
    return false
  }
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    return false
  }
  return (
    parsed.protocol === "https:" &&
    parsed.hostname.length > 0 &&
    parsed.username === "" &&
    parsed.password === ""
  )
}

const httpsUrlSchema = z
  .string()
  .trim()
  .min(1, "URL is required")
  .max(2048)
  .refine(isHttpsUrl, "Must be a valid https URL")

const descriptionSchema = z.string().max(10_000).nullish()
const hintSchema = z.string().max(1000).nullish()
const durationSchema = z.number().int().min(0).max(2_147_483_647).nullish()

const optionalHttpsUrlSchema = z
  .union([z.literal(""), z.null(), httpsUrlSchema])
  .optional()

const dateStringSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine((value) => !Number.isNaN(new Date(value).getTime()), {
    message: "Invalid date",
  })

export const optionalDateStringSchema = z
  .union([z.literal(""), z.null(), dateStringSchema])
  .optional()

function uniqueUuidListSchema(min: number) {
  return z
    .array(uuidSchema)
    .min(min)
    .max(500)
    .refine((ids) => new Set(ids).size === ids.length, {
      message: "Duplicate IDs are not allowed",
    })
}

const optionalUuidListSchema = uniqueUuidListSchema(0)
const requiredArtistUuidListSchema = uniqueUuidListSchema(1)
const requiredCategoryUuidListSchema = uniqueUuidListSchema(1)

const podcastShape = {
  id: uuidSchema.optional(),
  title: z.string().trim().min(1, "Title is required").max(500),
  artist_uuids: requiredArtistUuidListSchema,
  category_uuids: requiredCategoryUuidListSchema,
  cover_art: httpsUrlSchema,
  cover_art_hint: hintSchema,
  audio_url: httpsUrlSchema,
  audio_sources: z.array(httpsUrlSchema).max(100).optional(),
  cover_art_sources: z.array(httpsUrlSchema).max(100).optional(),
  duration: durationSchema,
  created_at: optionalDateStringSchema,
}

export const createPodcastSchema = z.object(podcastShape).strict()

export const updatePodcastSchema = z
  .object({
    id: uuidSchema.optional(),
    title: z.string().trim().min(1, "Title is required").max(500).optional(),
    artist_uuids: optionalUuidListSchema.optional(),
    category_uuids: optionalUuidListSchema.optional(),
    cover_art: httpsUrlSchema.optional(),
    cover_art_hint: hintSchema,
    audio_url: httpsUrlSchema.optional(),
    audio_sources: z.array(httpsUrlSchema).max(100).optional(),
    cover_art_sources: z.array(httpsUrlSchema).max(100).optional(),
    duration: durationSchema,
    created_at: optionalDateStringSchema,
  })
  .strict()

const playlistShape = {
  id: uuidSchema.optional(),
  name: z.string().trim().min(1, "Name is required").max(500),
  description: descriptionSchema,
  podcast_ids: optionalUuidListSchema.optional(),
  cover_art: optionalHttpsUrlSchema,
  created_at: optionalDateStringSchema,
}

export const createPlaylistSchema = z.object(playlistShape).strict()

export const updatePlaylistSchema = z
  .object({
    id: uuidSchema.optional(),
    name: z.string().trim().min(1, "Name is required").max(500).optional(),
    description: descriptionSchema,
    podcast_ids: optionalUuidListSchema.optional(),
    cover_art: optionalHttpsUrlSchema,
    created_at: optionalDateStringSchema,
  })
  .strict()

export const reorderPlaylistSchema = z
  .object({
    podcast_ids: optionalUuidListSchema.optional(),
    podcastIds: optionalUuidListSchema.optional(),
  })
  .strict()
  .refine(
    (data) => data.podcast_ids !== undefined || data.podcastIds !== undefined,
    { message: "podcast_ids is required" }
  )

const entityShape = {
  name: z.string().trim().min(1, "Name is required").max(500),
  description: descriptionSchema,
  image_url: optionalHttpsUrlSchema,
  created_at: optionalDateStringSchema,
}

export const createArtistSchema = z
  .object({ uuid: uuidSchema.optional(), ...entityShape })
  .strict()

export const updateArtistSchema = z
  .object({
    uuid: uuidSchema.optional(),
    name: z.string().trim().min(1, "Name is required").max(500).optional(),
    description: descriptionSchema,
    image_url: optionalHttpsUrlSchema,
    created_at: optionalDateStringSchema,
  })
  .strict()

export const createCategorySchema = z
  .object({ uuid: uuidSchema.optional(), ...entityShape })
  .strict()

export const updateCategorySchema = z
  .object({
    uuid: uuidSchema.optional(),
    name: z.string().trim().min(1, "Name is required").max(500).optional(),
    description: descriptionSchema,
    image_url: optionalHttpsUrlSchema,
    created_at: optionalDateStringSchema,
  })
  .strict()

export function parseOptionalDateToIso(
  value: string | null | undefined
): string | null {
  if (value === null || value === undefined || value.trim() === "") return null
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return null
  return parsed.toISOString()
}

export function validationErrorMessage(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Invalid request body"
}
