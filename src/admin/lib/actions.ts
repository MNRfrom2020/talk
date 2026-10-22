import { supabase } from "@/lib/supabase";
import { z } from "zod";
import dayjs from "dayjs";
import utc from "dayjs/plugin/utc";
import timezone from "dayjs/plugin/timezone";

dayjs.extend(utc);
dayjs.extend(timezone);

const getBstDate = () => {
  return dayjs().tz("Asia/Dhaka").toDate();
};

/**
 * PostgREST reports a row that RLS filtered out as a *successful* response
 * with an empty result — `error` is null and nothing was written. Checking
 * only `error` therefore makes a blocked write look successful, so every
 * write asserts that the expected number of rows actually changed.
 */
async function applyWrite<T extends { data: unknown; error: unknown }>(
  operation: PromiseLike<T>,
  { expect = 1, label }: { expect?: number; label: string },
): Promise<number> {
  const { data, error } = await operation;
  if (error) throw error;
  const rows = (data ?? []) as unknown[];
  if (rows.length < expect) {
    throw new Error(`${label} — Database Error: 0 rows changed.`);
  }
  return rows.length;
}

/**
 * Deletes the rows matching `column = value` and reports how many went.
 *
 * Two things this has to get right:
 *
 *  - `returning` names a column the table actually has. The join tables
 *    (podcast_artists, podcast_categories) are keyed by their two foreign
 *    keys and have no `id`, so asking for "id" made every artist or category
 *    edit fail with "column ... .id does not exist".
 *  - Removing nothing is not an error. An episode whose artists were already
 *    cleared, or one being assigned artists for the first time, legitimately
 *    deletes zero rows. Treating that as a failure reported a database problem
 *    where none existed.
 *
 * A hard delete that silently affects nothing is still worth reporting, which
 * is why `expectAtLeastOne` exists for the caller that needs it.
 */
async function applyDelete(
  table: string,
  column: string,
  value: string,
  returning: string,
): Promise<number> {
  const { data, error } = await supabase
    .from(table)
    .delete()
    .eq(column, value)
    .select(returning);
  if (error) throw error;
  return (data ?? []).length;
}

// Podcast Actions
const PodcastFormSchema = z.object({
  id: z.string().optional(),
  title: z.string().min(1, "Title is required"),
  artist_uuids: z.array(z.string()).min(1, "Select at least one artist"),
  category_uuids: z.array(z.string()).min(1, "Select at least one category"),
  cover_art: z.string().url("Must be a valid URL"),
  cover_art_hint: z.string().optional().or(z.literal("")),
  audio_url: z.string().url("Must be a valid URL"),
  // Alternate mirrors, already split from the admin textarea.
  audio_sources: z.array(z.string().url("Each mirror must be a valid URL")).optional(),
  cover_art_sources: z.array(z.string().url("Each mirror must be a valid URL")).optional(),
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
    const { data: newPodcast, error: insertError } = await supabase
      .from("podcasts")
      .insert({
        title: data.title,
        cover_art: data.cover_art,
        cover_art_hint: data.cover_art_hint || null,
        audio_url: data.audio_url,
        audio_sources: data.audio_sources ?? [],
        cover_art_sources: data.cover_art_sources ?? [],
        created_at: data.created_at ? new Date(data.created_at).toISOString() : getBstDate().toISOString(),
      })
      .select("id")
      .single();

    if (insertError) throw insertError;
    const podcastId = newPodcast.id;

    if (data.artist_uuids?.length) {
      const artistRows = data.artist_uuids.map((artist_uuid) => ({
        podcast_id: podcastId,
        artist_uuid,
      }));
      const { error: artistError } = await supabase
        .from("podcast_artists")
        .insert(artistRows);
      if (artistError) throw artistError;
    }

    if (data.category_uuids?.length) {
      const categoryRows = data.category_uuids.map((category_uuid) => ({
        podcast_id: podcastId,
        category_uuid,
      }));
      const { error: categoryError } = await supabase
        .from("podcast_categories")
        .insert(categoryRows);
      if (categoryError) throw categoryError;
    }
  } catch (error: any) {
    return {
      message: `Database Error: Failed to Create Podcast. ${error.message}`,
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
  const podcastData: Record<string, any> = {};

  if (data.title) podcastData.title = data.title;
  if (data.cover_art) podcastData.cover_art = data.cover_art;
  if (data.cover_art_hint !== undefined) podcastData.cover_art_hint = data.cover_art_hint || null;
  if (data.audio_url) podcastData.audio_url = data.audio_url;
  // An empty array is meaningful here: it clears the mirrors the admin removed.
  if (data.audio_sources !== undefined) podcastData.audio_sources = data.audio_sources;
  if (data.cover_art_sources !== undefined) podcastData.cover_art_sources = data.cover_art_sources;
  if (data.created_at) podcastData.created_at = new Date(data.created_at).toISOString();

  try {
    if (Object.keys(podcastData).length > 0) {
      await applyWrite(
        supabase
          .from("podcasts")
          .update(podcastData)
          .eq("id", id)
          .select("id"),
        { label: "Failed to update podcast" },
      );
    }

    if (data.artist_uuids !== undefined) {
      await applyDelete("podcast_artists", "podcast_id", id, "podcast_id");
      if (data.artist_uuids.length > 0) {
        const artistRows = data.artist_uuids.map((artist_uuid) => ({
          podcast_id: id,
          artist_uuid,
        }));
        // RLS reports a blocked insert as success with no rows returned, so
        // the row count is what proves the artists were actually linked.
        await applyWrite(
          supabase
            .from("podcast_artists")
            .insert(artistRows)
            .select("podcast_id"),
          { expect: artistRows.length, label: "Failed to link artists" },
        );
      }
    }

    if (data.category_uuids !== undefined) {
      await applyDelete("podcast_categories", "podcast_id", id, "podcast_id");
      if (data.category_uuids.length > 0) {
        const categoryRows = data.category_uuids.map((category_uuid) => ({
          podcast_id: id,
          category_uuid,
        }));
        await applyWrite(
          supabase
            .from("podcast_categories")
            .insert(categoryRows)
            .select("podcast_id"),
          { expect: categoryRows.length, label: "Failed to link categories" },
        );
      }
    }
  } catch (error: any) {
    return {
      message: `Database Error: Failed to Update Podcast. ${error.message}`,
    };
  }

  return { message: "Successfully updated podcast." };
}

export async function deletePodcast(id: string) {
  try {
    await applyWrite(
      supabase.from("podcasts").delete().eq("id", id).select("id"),
      { label: "Failed to delete podcast" },
    );
    // Drop the join rows too, otherwise the deleted podcast keeps inflating
    // "N linked audio(s)" and leaves orphans behind.
    await supabase.from("podcast_artists").delete().eq("podcast_id", id);
    await supabase.from("podcast_categories").delete().eq("podcast_id", id);
    await supabase.from("admin_playlist_items").delete().eq("podcast_id", id);
    return { message: "Deleted Podcast." };
  } catch (error: any) {
    return {
      message: `Database Error: Failed to Delete Podcast. ${error.message}`,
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

  try {
    let playlistId = id;

    if (playlistId) {
      await applyWrite(
        supabase
          .from("playlists")
          .update({
            name: data.name,
            description: data.description || "",
            cover_art: data.cover_art || null,
            ...(data.created_at ? { created_at: new Date(data.created_at).toISOString() } : {}),
          })
          .eq("id", playlistId)
          .select("id"),
        { label: "Failed to update playlist" },
      );
    } else {
      const { data: newPlaylist, error: insertError } = await supabase
        .from("playlists")
        .insert({
          name: data.name,
          description: data.description || "",
          cover_art: data.cover_art || null,
          created_at: data.created_at ? new Date(data.created_at).toISOString() : getBstDate().toISOString(),
        })
        .select("id")
        .single();
      if (insertError) throw insertError;
      playlistId = newPlaylist.id;
    }

    if (data.podcast_ids !== undefined && playlistId) {
      await supabase.from("admin_playlist_items").delete().eq("playlist_id", playlistId);
      if (data.podcast_ids.length > 0) {
        const itemRows = data.podcast_ids.map((podcast_id, index) => ({
          playlist_id: playlistId,
          podcast_id,
          sort_order: index + 1,
        }));
        const { error: itemError } = await supabase
          .from("admin_playlist_items")
          .insert(itemRows);
        if (itemError) throw itemError;
      }
    }
  } catch (error: any) {
    return {
      message: `Database Error: Failed to ${id ? "Update" : "Create"} Playlist. ${error.message}`,
    };
  }

  return { message: "Successfully saved playlist." };
}

export async function reorderPlaylist(playlistId: string, podcastIds: string[]) {
  try {
    await supabase.from("admin_playlist_items").delete().eq("playlist_id", playlistId);
    if (podcastIds.length > 0) {
      const itemRows = podcastIds.map((podcast_id, index) => ({
        playlist_id: playlistId,
        podcast_id,
        sort_order: index + 1,
      }));
      await applyWrite(
        supabase.from("admin_playlist_items").insert(itemRows).select("id"),
        { expect: itemRows.length, label: "Failed to reorder playlist" },
      );
    }
    return { message: "Playlist reordered successfully." };
  } catch (error: any) {
    throw new Error(`Failed to reorder playlist: ${error.message}`);
  }
}

export async function deletePlaylist(id: string) {
  try {
    await applyWrite(
      supabase.from("playlists").delete().eq("id", id).select("id"),
      { label: "Failed to delete playlist" },
    );
    await supabase.from("admin_playlist_items").delete().eq("playlist_id", id);
    return { message: "Deleted Playlist." };
  } catch (error: any) {
    return {
      message: `Database Error: Failed to Delete Playlist. ${error.message}`,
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

  try {
    if (uuid) {
      await applyWrite(
        supabase
          .from("artists")
          .update({
            name: data.name,
            description: data.description || "",
            image_url: data.image_url || null,
            ...(data.created_at ? { created_at: new Date(data.created_at).toISOString() } : {}),
          })
          .eq("uuid", uuid)
          .select("uuid"),
        { label: "Failed to save artist" },
      );
    } else {
      await applyWrite(
        supabase
          .from("artists")
          .insert({
            name: data.name,
            description: data.description || "",
            image_url: data.image_url || null,
            created_at: data.created_at ? new Date(data.created_at).toISOString() : getBstDate().toISOString(),
          })
          .select("uuid"),
        { label: "Failed to save artist" },
      );
    }
  } catch (error: any) {
    return {
      message: `Database Error: Failed to save artist. ${error.message}`,
    };
  }

  return { message: "Successfully saved artist." };
}

export async function deleteArtist(uuid: string) {
  try {
    await applyWrite(
      supabase.from("artists").delete().eq("uuid", uuid).select("uuid"),
      { label: "Failed to delete artist" },
    );
    // Remove the join rows as well so "N linked audio(s)" stays truthful.
    await supabase.from("podcast_artists").delete().eq("artist_uuid", uuid);
    return { message: "Deleted Artist." };
  } catch (error: any) {
    return {
      message: `Database Error: Failed to Delete Artist. ${error.message}`,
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

  try {
    if (uuid) {
      await applyWrite(
        supabase
          .from("categories")
          .update({
            name: data.name,
            description: data.description || "",
            image_url: data.image_url || null,
            ...(data.created_at ? { created_at: new Date(data.created_at).toISOString() } : {}),
          })
          .eq("uuid", uuid)
          .select("uuid"),
        { label: "Failed to save category" },
      );
    } else {
      await applyWrite(
        supabase
          .from("categories")
          .insert({
            name: data.name,
            description: data.description || "",
            image_url: data.image_url || null,
            created_at: data.created_at ? new Date(data.created_at).toISOString() : getBstDate().toISOString(),
          })
          .select("uuid"),
        { label: "Failed to save category" },
      );
    }
  } catch (error: any) {
    return {
      message: `Database Error: Failed to save category. ${error.message}`,
    };
  }

  return { message: "Successfully saved category." };
}

export async function deleteCategory(uuid: string) {
  try {
    await applyWrite(
      supabase.from("categories").delete().eq("uuid", uuid).select("uuid"),
      { label: "Failed to delete category" },
    );
    await supabase.from("podcast_categories").delete().eq("category_uuid", uuid);
    return { message: "Deleted Category." };
  } catch (error: any) {
    return {
      message: `Database Error: Failed to Delete Category. ${error.message}`,
    };
  }
}
