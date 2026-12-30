import { z } from "zod";
import { adminApiFetch } from "./api";
import { isValidMirrorUrl, normalizeMirrorUrls } from "./mirrorUrls";

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

const mirrorUrlSchema = z
  .string()
  .transform((value) => value.trim())
  .refine(isValidMirrorUrl, "Each mirror must be a valid https:// URL");

const mirrorListSchema = z
  .array(mirrorUrlSchema)
  .transform((values) => normalizeMirrorUrls(values));

// Podcast Actions
const PodcastFormSchema = z.object({
  id: z.string().optional(),
  title: z.string().min(1, "Title is required"),
  artist_uuids: z.array(z.string()).min(1, "Select at least one artist"),
  category_uuids: z.array(z.string()).min(1, "Select at least one category"),
  platform_ids: z.array(z.string()).min(1, "Select at least one platform"),
  cover_art: z.string().url("Must be a valid URL"),
  audio_url: z.string().url("Must be a valid URL"),
  // Alternate mirrors, managed by MirrorUrlList and cleaned before upload.
  audio_sources: mirrorListSchema.optional(),
  cover_art_sources: mirrorListSchema.optional(),
  language: z.string().trim().min(1).max(10).optional().nullish(),
  created_at: z.string().optional(),
});

const PartialPodcastFormSchema = PodcastFormSchema.partial();

type PodcastFormValues = z.infer<typeof PodcastFormSchema>;

export type PodcastState = {
  errors?: z.ZodError<PodcastFormValues>["formErrors"]["fieldErrors"];
  message?: string | null;
};

export async function createPodcast(
  values: PodcastFormValues,
): Promise<PodcastState> {
  const validatedFields = PodcastFormSchema.safeParse(values);

  if (!validatedFields.success) {
    return {
      errors: validatedFields.error.flatten().fieldErrors,
      message: "Missing Fields. Failed to Create Podcast.",
    };
  }

  const data = validatedFields.data;

  try {
    await adminApiFetch("/api/admin/podcasts", {
      method: "POST",
      body: JSON.stringify({
        title: data.title,
        artist_uuids: data.artist_uuids,
        category_uuids: data.category_uuids,
        platform_ids: data.platform_ids,
        cover_art: data.cover_art,
        audio_url: data.audio_url,
        audio_sources: data.audio_sources ?? [],
        cover_art_sources: data.cover_art_sources ?? [],
        ...(data.language !== undefined && data.language !== null
          ? { language: data.language }
          : {}),
        ...(data.created_at
          ? { created_at: new Date(data.created_at).toISOString() }
          : {}),
      }),
    });
  } catch (error) {
    return {
      message: `Database Error: Failed to Create Podcast. ${errorMessage(error)}`,
    };
  }

  return { message: "Successfully created podcast." };
}

export async function updatePodcast(
  id: string,
  values: Partial<PodcastFormValues>,
): Promise<PodcastState> {
  const validatedFields = PartialPodcastFormSchema.safeParse(values);

  if (!validatedFields.success) {
    return {
      errors: validatedFields.error.flatten().fieldErrors,
      message: "Invalid Fields. Failed to Update Podcast.",
    };
  }

  const data = validatedFields.data;
  const payload: Record<string, unknown> = {};

  if (data.title) payload.title = data.title;
  if (data.cover_art) payload.cover_art = data.cover_art;
  if (data.audio_url) payload.audio_url = data.audio_url;
  // An empty array is meaningful here: it clears the mirrors the admin removed.
  if (data.audio_sources !== undefined) payload.audio_sources = data.audio_sources;
  if (data.cover_art_sources !== undefined) {
    payload.cover_art_sources = data.cover_art_sources;
  }
  if (data.language !== undefined && data.language !== null) {
    payload.language = data.language;
  }
  if (data.artist_uuids !== undefined) payload.artist_uuids = data.artist_uuids;
  if (data.category_uuids !== undefined) {
    payload.category_uuids = data.category_uuids;
  }
  if (data.platform_ids !== undefined) payload.platform_ids = data.platform_ids;
  if (data.created_at) {
    payload.created_at = new Date(data.created_at).toISOString();
  }

  if (Object.keys(payload).length === 0) {
    return { message: "Successfully updated podcast." };
  }

  try {
    await adminApiFetch(`/api/admin/podcasts/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  } catch (error) {
    return {
      message: `Database Error: Failed to Update Podcast. ${errorMessage(error)}`,
    };
  }

  return { message: "Successfully updated podcast." };
}

export async function deletePodcast(id: string) {
  try {
    await adminApiFetch(`/api/admin/podcasts/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    return { message: "Deleted Podcast." };
  } catch (error) {
    return {
      message: `Database Error: Failed to Delete Podcast. ${errorMessage(error)}`,
    };
  }
}

// System Playlist Actions
const PlaylistFormSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().min(1, "Name is required"),
  description: z.string().optional().or(z.literal("")),
  podcast_ids: z.array(z.string()).optional(),
  cover_art: z.string().optional().or(z.literal("")),
  created_at: z.string().optional(),
});

type PlaylistFormValues = z.infer<typeof PlaylistFormSchema>;

export type PlaylistState = {
  errors?: z.ZodError<any>["formErrors"]["fieldErrors"];
  message?: string | null;
};

export async function savePlaylist(
  values: PlaylistFormValues,
): Promise<PlaylistState> {
  const validatedFields = PlaylistFormSchema.safeParse(values);

  if (!validatedFields.success) {
    return {
      errors: validatedFields.error.flatten().fieldErrors,
      message: "Missing Fields. Failed to Save Playlist.",
    };
  }

  const { id, ...data } = validatedFields.data;
  const payload: Record<string, unknown> = {
    name: data.name,
    description: data.description || "",
    cover_art: data.cover_art || null,
  };
  if (data.podcast_ids !== undefined) payload.podcast_ids = data.podcast_ids;
  if (data.created_at) {
    payload.created_at = new Date(data.created_at).toISOString();
  }

  try {
    if (id) {
      await adminApiFetch(`/api/admin/playlists/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
    } else {
      await adminApiFetch("/api/admin/playlists", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    }
  } catch (error) {
    return {
      message: `Database Error: Failed to ${id ? "Update" : "Create"} Playlist. ${errorMessage(error)}`,
    };
  }

  return { message: "Successfully saved playlist." };
}

export async function reorderPlaylist(playlistId: string, podcastIds: string[]) {
  try {
    await adminApiFetch(
      `/api/admin/playlists/${encodeURIComponent(playlistId)}/reorder`,
      {
        method: "PUT",
        body: JSON.stringify({ podcast_ids: podcastIds }),
      },
    );
    return { message: "Playlist reordered successfully." };
  } catch (error) {
    throw new Error(`Failed to reorder playlist: ${errorMessage(error)}`);
  }
}

export async function deletePlaylist(id: string) {
  try {
    await adminApiFetch(`/api/admin/playlists/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    return { message: "Deleted Playlist." };
  } catch (error) {
    return {
      message: `Database Error: Failed to Delete Playlist. ${errorMessage(error)}`,
    };
  }
}

const ArtistFormSchema = z.object({
  uuid: z.string().uuid().optional(),
  name: z.string().min(1, "Name is required"),
  description: z.string().optional().or(z.literal("")),
  image_url: z.string().url("Must be a valid URL").optional().or(z.literal("")),
  created_at: z.string().optional(),
});

type ArtistFormValues = z.infer<typeof ArtistFormSchema>;
export type ArtistState = {
  errors?: z.ZodError<ArtistFormValues>["formErrors"]["fieldErrors"];
  message?: string | null;
};

export async function saveArtist(values: ArtistFormValues): Promise<ArtistState> {
  const validatedFields = ArtistFormSchema.safeParse(values);

  if (!validatedFields.success) {
    return {
      errors: validatedFields.error.flatten().fieldErrors,
      message: "Missing Fields. Failed to Save Artist.",
    };
  }

  const { uuid, ...data } = validatedFields.data;
  const payload: Record<string, unknown> = {
    name: data.name,
    description: data.description || "",
    image_url: data.image_url || null,
  };
  if (data.created_at) {
    payload.created_at = new Date(data.created_at).toISOString();
  }

  try {
    if (uuid) {
      await adminApiFetch(`/api/admin/artists/${encodeURIComponent(uuid)}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
    } else {
      await adminApiFetch("/api/admin/artists", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    }
  } catch (error) {
    return {
      message: `Database Error: Failed to save artist. ${errorMessage(error)}`,
    };
  }

  return { message: "Successfully saved artist." };
}

export async function deleteArtist(uuid: string) {
  try {
    await adminApiFetch(`/api/admin/artists/${encodeURIComponent(uuid)}`, {
      method: "DELETE",
    });
    return { message: "Deleted Artist." };
  } catch (error) {
    return {
      message: `Database Error: Failed to Delete Artist. ${errorMessage(error)}`,
    };
  }
}

const CategoryFormSchema = z.object({
  uuid: z.string().uuid().optional(),
  name: z.string().min(1, "Name is required"),
  description: z.string().optional().or(z.literal("")),
  image_url: z.string().url("Must be a valid URL").optional().or(z.literal("")),
  created_at: z.string().optional(),
});

type CategoryFormValues = z.infer<typeof CategoryFormSchema>;
export type CategoryState = {
  errors?: z.ZodError<CategoryFormValues>["formErrors"]["fieldErrors"];
  message?: string | null;
};

export async function saveCategory(values: CategoryFormValues): Promise<CategoryState> {
  const validatedFields = CategoryFormSchema.safeParse(values);

  if (!validatedFields.success) {
    return {
      errors: validatedFields.error.flatten().fieldErrors,
      message: "Missing Fields. Failed to Save Category.",
    };
  }

  const { uuid, ...data } = validatedFields.data;
  const payload: Record<string, unknown> = {
    name: data.name,
    description: data.description || "",
    image_url: data.image_url || null,
  };
  if (data.created_at) {
    payload.created_at = new Date(data.created_at).toISOString();
  }

  try {
    if (uuid) {
      await adminApiFetch(`/api/admin/categories/${encodeURIComponent(uuid)}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
    } else {
      await adminApiFetch("/api/admin/categories", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    }
  } catch (error) {
    return {
      message: `Database Error: Failed to save category. ${errorMessage(error)}`,
    };
  }

  return { message: "Successfully saved category." };
}

export async function deleteCategory(uuid: string) {
  try {
    await adminApiFetch(`/api/admin/categories/${encodeURIComponent(uuid)}`, {
      method: "DELETE",
    });
    return { message: "Deleted Category." };
  } catch (error) {
    return {
      message: `Database Error: Failed to Delete Category. ${errorMessage(error)}`,
    };
  }
}

const PlatformFormSchema = z.object({
  uuid: z.string().uuid().optional(),
  name: z.string().min(1, "Name is required"),
  description: z.string().optional().or(z.literal("")),
  image_url: z.string().url("Must be a valid URL").optional().or(z.literal("")),
  created_at: z.string().optional(),
});

type PlatformFormValues = z.infer<typeof PlatformFormSchema>;
export type PlatformState = {
  errors?: z.ZodError<PlatformFormValues>["formErrors"]["fieldErrors"];
  message?: string | null;
};

export async function savePlatform(values: PlatformFormValues): Promise<PlatformState> {
  const validatedFields = PlatformFormSchema.safeParse(values);

  if (!validatedFields.success) {
    return {
      errors: validatedFields.error.flatten().fieldErrors,
      message: "Missing Fields. Failed to Save Platform.",
    };
  }

  const { uuid, ...data } = validatedFields.data;
  const payload: Record<string, unknown> = {
    name: data.name,
    description: data.description || "",
    image_url: data.image_url || null,
  };
  if (data.created_at) {
    payload.created_at = new Date(data.created_at).toISOString();
  }

  try {
    if (uuid) {
      await adminApiFetch(`/api/admin/platforms/${encodeURIComponent(uuid)}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
    } else {
      await adminApiFetch("/api/admin/platforms", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    }
  } catch (error) {
    return {
      message: `Database Error: Failed to save platform. ${errorMessage(error)}`,
    };
  }

  return { message: "Successfully saved platform." };
}

export async function deletePlatform(uuid: string) {
  try {
    await adminApiFetch(`/api/admin/platforms/${encodeURIComponent(uuid)}`, {
      method: "DELETE",
    });
    return { message: "Deleted Platform." };
  } catch (error) {
    return {
      message: `Database Error: Failed to Delete Platform. ${errorMessage(error)}`,
    };
  }
}
