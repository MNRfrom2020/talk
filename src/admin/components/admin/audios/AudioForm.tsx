import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useState, useEffect } from "react";
import { format, parseISO } from "date-fns";

import { Button } from "@admin/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@admin/components/ui/form";
import { Input } from "@admin/components/ui/input";
import { useToast } from "@admin/hooks/use-toast";
import { createPodcast, updatePodcast } from "@admin/lib/actions";
import { hasMirrorErrors, normalizeMirrorUrls } from "@admin/lib/mirrorUrls";
import type { Artist, Category, Platform, Podcast } from "@admin/lib/types";
import { ScrollArea } from "@admin/components/ui/scroll-area";
import { Checkbox } from "@admin/components/ui/checkbox";
import MirrorUrlList from "./MirrorUrlList";

const PodcastFormSchema = z.object({
  id: z.string().optional(),
  title: z.string().min(1, "Title is required"),
  artist_uuids: z.array(z.string()).min(1, "Artist is required"),
  platform_ids: z.array(z.string()).min(1, "Platform is required"),
  category_uuids: z.array(z.string()).min(1, "Categories are required"),
  cover_art: z.string().url("Must be a valid URL"),
  audio_url: z.string().url("Must be a valid URL"),
  audio_sources: z.array(z.string()),
  cover_art_sources: z.array(z.string()),
  language: z.string().trim().min(1).max(10).optional().nullish(),
  created_at: z.string().optional(),
});

type PodcastFormValues = z.infer<typeof PodcastFormSchema>;

interface AudioFormProps {
  podcast: Podcast | null;
  artists?: Artist[];
  categories?: Category[];
  platforms?: Platform[];
  onClose: () => void;
}

export default function AudioForm({
  podcast,
  artists = [],
  categories = [],
  platforms = [],
  onClose,
}: AudioFormProps) {
  const { toast } = useToast();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [artistSearch, setArtistSearch] = useState("");
  const [categorySearch, setCategorySearch] = useState("");
  const [platformSearch, setPlatformSearch] = useState("");

  const getFormattedDate = (dateString?: string) => {
    if (!dateString) return "";
    try {
      const date = parseISO(dateString);
      return format(date, "yyyy-MM-dd'T'HH:mm");
    } catch (error) {
      return "";
    }
  };

  const defaultValues: PodcastFormValues = {
      id: podcast?.id || undefined,
      title: podcast?.title || "",
      artist_uuids: podcast?.artist_uuids || [],
      platform_ids: podcast?.platform_ids || [],
      category_uuids: podcast?.category_uuids || [],
      cover_art: podcast?.coverArt || "",
      audio_url: podcast?.audioUrl || "",
      audio_sources: [...(podcast?.audioSources || [])],
      cover_art_sources: [...(podcast?.coverArtSources || [])],
      language: podcast?.language ?? "bn",
      created_at: getFormattedDate(podcast?.created_at),
    };

  const form = useForm<PodcastFormValues>({
    resolver: zodResolver(PodcastFormSchema),
    defaultValues,
  });

  const coverArtValue = form.watch("cover_art");
  const audioUrlValue = form.watch("audio_url");

  useEffect(() => {
    form.reset(defaultValues);
  }, [podcast, form]);

  async function onSubmit(rawValues: PodcastFormValues) {
    const hasCoverMirrorErrors = hasMirrorErrors(
      rawValues.cover_art_sources,
      rawValues.cover_art,
      "Cover Art URL",
    );
    const hasAudioMirrorErrors = hasMirrorErrors(
      rawValues.audio_sources,
      rawValues.audio_url,
      "Audio URL",
    );

    if (hasCoverMirrorErrors || hasAudioMirrorErrors) {
      toast({
        variant: "destructive",
        title: "Invalid mirror URLs",
        description: "Fix or remove the highlighted mirror rows before saving.",
      });
      return;
    }

    const primaryCoverArt = rawValues.cover_art.trim();
    const primaryAudioUrl = rawValues.audio_url.trim();
    const values: PodcastFormValues = {
      ...rawValues,
      audio_sources: normalizeMirrorUrls(rawValues.audio_sources).filter(
        (value) => value !== primaryAudioUrl,
      ),
      cover_art_sources: normalizeMirrorUrls(rawValues.cover_art_sources).filter(
        (value) => value !== primaryCoverArt,
      ),
    };

    setIsSubmitting(true);

    let result;
    if (podcast?.id) {
      const changedValues: Partial<PodcastFormValues> = {};
      const dirtyFields = form.formState.dirtyFields;
      for (const key of Object.keys(dirtyFields) as Array<
        keyof PodcastFormValues
      >) {
        if (!dirtyFields[key]) continue;
        Object.assign(changedValues, { [key]: values[key] });
      }

      if (Object.keys(changedValues).length === 0) {
        toast({
          title: "No Changes",
          description: "You haven't changed any fields.",
        });
        setIsSubmitting(false);
        return;
      }

      result = await updatePodcast(podcast.id, changedValues);
    } else {
      result = await createPodcast(values);
    }

    setIsSubmitting(false);

    if (result.message) {
      // A failed write comes back as a "Database Error: …" message rather than
      // a typed `errors` object, so checking only `errors` would show a green
      // "Success" toast for a change that never reached the database.
      const failed = Boolean(result.errors) || result.message.includes("Error");
      if (failed) {
        toast({
          variant: "destructive",
          title: "Error saving podcast",
          description: result.message,
        });
      } else {
        toast({
          title: "Success",
          description: result.message,
        });
        onClose();
      }
    }
  }

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        <FormField
          control={form.control}
          name="title"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Title</FormLabel>
              <FormControl>
                <Input placeholder="Enter title" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="artist_uuids"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Artist(s)</FormLabel>
              <Input
                placeholder="Search artists..."
                value={artistSearch}
                onChange={(e) => setArtistSearch(e.target.value)}
              />
              <ScrollArea className="h-40 rounded-md border p-2">
                <div className="space-y-2">
                  {artists
                    .filter((artist) =>
                      artist.name.toLowerCase().includes(artistSearch.toLowerCase()),
                    )
                    .map((artist) => (
                      <label
                        key={artist.uuid}
                        className="flex items-center gap-3 rounded-md p-2 hover:bg-muted"
                      >
                        <Checkbox
                          checked={field.value?.includes(artist.uuid)}
                          onCheckedChange={(checked) =>
                            checked
                              ? field.onChange([...(field.value || []), artist.uuid])
                              : field.onChange(
                                  (field.value || []).filter((value) => value !== artist.uuid),
                                )
                          }
                        />
                        <span className="text-sm">{artist.name}</span>
                      </label>
                    ))}
                </div>
              </ScrollArea>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="platform_ids"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Platform(s)</FormLabel>
              <Input
                placeholder="Search platforms..."
                value={platformSearch}
                onChange={(e) => setPlatformSearch(e.target.value)}
              />
              <ScrollArea className="h-40 rounded-md border p-2">
                <div className="space-y-2">
                  {platforms
                    .filter((platform) =>
                      platform.name.toLowerCase().includes(platformSearch.toLowerCase()),
                    )
                    .map((platform) => (
                      <label
                        key={platform.uuid}
                        className="flex items-center gap-3 rounded-md p-2 hover:bg-muted"
                      >
                        <Checkbox
                          checked={field.value?.includes(platform.uuid)}
                          onCheckedChange={(checked) =>
                            checked
                              ? field.onChange([...(field.value || []), platform.uuid])
                              : field.onChange(
                                  (field.value || []).filter((value) => value !== platform.uuid),
                                )
                          }
                        />
                        <span className="text-sm">{platform.name}</span>
                      </label>
                    ))}
                </div>
              </ScrollArea>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="category_uuids"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Categories</FormLabel>
              <Input
                placeholder="Search categories..."
                value={categorySearch}
                onChange={(e) => setCategorySearch(e.target.value)}
              />
              <ScrollArea className="h-40 rounded-md border p-2">
                <div className="space-y-2">
                  {categories
                    .filter((category) =>
                      category.name.toLowerCase().includes(categorySearch.toLowerCase()),
                    )
                    .map((category) => (
                      <label
                        key={category.uuid}
                        className="flex items-center gap-3 rounded-md p-2 hover:bg-muted"
                      >
                        <Checkbox
                          checked={field.value?.includes(category.uuid)}
                          onCheckedChange={(checked) =>
                            checked
                              ? field.onChange([...(field.value || []), category.uuid])
                              : field.onChange(
                                  (field.value || []).filter((value) => value !== category.uuid),
                                )
                          }
                        />
                        <span className="text-sm">{category.name}</span>
                      </label>
                    ))}
                </div>
              </ScrollArea>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="cover_art"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Cover Art URL</FormLabel>
              <FormControl>
                <Input placeholder="https://example.com/image.png" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="cover_art_sources"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Alternate Cover Mirrors</FormLabel>
              <MirrorUrlList
                value={field.value ?? []}
                onChange={field.onChange}
                primaryUrl={coverArtValue}
                primaryLabel="Cover Art URL"
              />
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="language"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Language</FormLabel>
              <FormControl>
                <select {...field} className="h-8 w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm transition-colors focus:border-ring focus:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50">
                  <option value="mul">মিশ্র (একাধিক ভাষা)</option>
                  <option value="bn">বাংলা</option>
                  <option value="en">ইংরেজি (English)</option>
                  <option value="hi">হিন্দি (হিন্দী)</option>
                  <option value="ur">উর্দু (اردু)</option>
                  <option value="ar">আরবি (العربية)</option>
                </select>
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="audio_url"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Audio URL</FormLabel>
              <FormControl>
                <Input placeholder="https://example.com/audio.mp3" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="audio_sources"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Alternate Audio Mirrors</FormLabel>
              <MirrorUrlList
                value={field.value ?? []}
                onChange={field.onChange}
                primaryUrl={audioUrlValue}
                primaryLabel="Audio URL"
              />
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="created_at"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Created At</FormLabel>
              <FormControl>
                <Input type="datetime-local" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? "Saving..." : (podcast ? "Update" : "Save")}
          </Button>
        </div>
      </form>
    </Form>
  );
}
