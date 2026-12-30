import { z } from "zod"

export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value)
}

export const uuidSchema = z.string().trim().regex(UUID_PATTERN, "Invalid UUID")

// Positive bigint primary key as a string. Max 18 digits stays inside the
// bigint range and inside JavaScript's safe integer range.
export const POSITIVE_INTEGER_ID_PATTERN = /^[1-9]\d{0,17}$/

export function isPositiveIntegerId(value: unknown): value is string {
  return typeof value === "string" && POSITIVE_INTEGER_ID_PATTERN.test(value)
}

const positiveIntegerIdSchema = z
  .string()
  .trim()
  .regex(POSITIVE_INTEGER_ID_PATTERN, "Invalid ID")

export const bulkDeleteAuditLogsSchema = z
  .object({
    ids: z.array(positiveIntegerIdSchema).min(1).max(500),
  })
  .strict()

export const deleteAllAuditLogsSchema = z
  .object({ confirm: z.literal(true) })
  .strict()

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

function hasJoinedUrl(value: string): boolean {
  const lower = value.toLowerCase()
  return lower.indexOf("https://", 8) !== -1 || lower.includes("http://")
}

function isValidMirrorUrl(value: string): boolean {
  return isHttpsUrl(value) && !hasJoinedUrl(value)
}

export function normalizeMirrorUrlList(
  values: string[] | undefined,
  primaryUrl?: string | null
): string[] | undefined {
  if (values === undefined) return undefined
  const primary = primaryUrl?.trim() ?? ""
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of values) {
    const value = raw.trim()
    if (!value) continue
    if (primary && value === primary) continue
    if (seen.has(value)) continue
    seen.add(value)
    result.push(value)
  }
  return result
}

const descriptionSchema = z.string().max(10_000).nullish()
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
const requiredPlatformIdListSchema = uniqueUuidListSchema(1)

interface PodcastMirrorFields {
  audio_url?: string
  cover_art?: string
  audio_sources?: string[]
  cover_art_sources?: string[]
}

function normalizePodcastMirrors<T extends PodcastMirrorFields>(
  data: T,
  ctx: z.RefinementCtx
): T {
  const audioSources =
    data.audio_sources !== undefined
      ? normalizeMirrorUrlList(data.audio_sources, data.audio_url)
      : undefined
  const coverArtSources =
    data.cover_art_sources !== undefined
      ? normalizeMirrorUrlList(data.cover_art_sources, data.cover_art)
      : undefined

  const result: PodcastMirrorFields = { ...data }
  if (audioSources !== undefined) result.audio_sources = audioSources
  if (coverArtSources !== undefined) result.cover_art_sources = coverArtSources

  const validateMirrors = (
    field: "audio_sources" | "cover_art_sources",
    values: string[] | undefined
  ) => {
    if (values === undefined) return
    if (values.length > 100) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [field],
        message: `${field} cannot contain more than 100 URLs`,
      })
    }
    values.forEach((value, index) => {
      if (!isValidMirrorUrl(value)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [field, index],
          message: `${field} must contain only valid https URLs`,
        })
      }
    })
  }

  validateMirrors("audio_sources", audioSources)
  validateMirrors("cover_art_sources", coverArtSources)

  return result as T
}

const podcastShape = {
  id: uuidSchema.optional(),
  title: z.string().trim().min(1, "Title is required").max(500),
  artist_uuids: requiredArtistUuidListSchema,
  category_uuids: requiredCategoryUuidListSchema,
  platform_ids: requiredPlatformIdListSchema,
  cover_art: httpsUrlSchema,
  audio_url: httpsUrlSchema,
  audio_sources: z.array(z.string()).optional(),
  cover_art_sources: z.array(z.string()).optional(),
  duration: durationSchema,
  language: z.string().trim().min(1).max(10).optional().nullish(),
  created_at: optionalDateStringSchema,
}

export const createPodcastSchema = z
  .object(podcastShape)
  .strict()
  .transform((data, ctx) => normalizePodcastMirrors(data, ctx))

export const updatePodcastSchema = z
  .object({
    id: uuidSchema.optional(),
    title: z.string().trim().min(1, "Title is required").max(500).optional(),
    artist_uuids: optionalUuidListSchema.optional(),
    category_uuids: optionalUuidListSchema.optional(),
    platform_ids: optionalUuidListSchema.optional(),
    cover_art: httpsUrlSchema.optional(),
    audio_url: httpsUrlSchema.optional(),
    audio_sources: z.array(z.string()).optional(),
    cover_art_sources: z.array(z.string()).optional(),
    duration: durationSchema,
    language: z.string().trim().min(1).max(10).optional().nullish(),
    created_at: optionalDateStringSchema,
  })
  .strict()
  .transform((data, ctx) => normalizePodcastMirrors(data, ctx))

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

export const createPlatformSchema = z
  .object({ uuid: uuidSchema.optional(), ...entityShape })
  .strict()

export const updatePlatformSchema = z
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
