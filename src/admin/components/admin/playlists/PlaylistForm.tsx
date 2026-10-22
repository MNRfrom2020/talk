
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMemo, useState } from "react";
import { format, parseISO } from "date-fns";

import { Button } from "@admin/components/ui/button";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@admin/components/ui/form";
import { Input } from "@admin/components/ui/input";
import { useToast } from "@admin/hooks/use-toast";
import { savePlaylist } from "@admin/lib/actions";
import type { Playlist, Podcast } from "@admin/lib/types";
import { ScrollArea } from "@admin/components/ui/scroll-area";
import { Checkbox } from "@admin/components/ui/checkbox";

const PlaylistFormSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().min(1, "Name is required"),
  description: z.string().optional().or(z.literal("")),
  podcast_ids: z.array(z.string()).optional(),
  cover_art: z.string().optional().or(z.literal("")),
  created_at: z.string().optional(),
});

type PlaylistFormValues = z.infer<typeof PlaylistFormSchema>;

interface PlaylistFormProps {
  playlist: Playlist | null;
  allPodcasts: Podcast[];
  onClose: () => void;
}

export default function PlaylistForm({
  playlist,
  allPodcasts,
  onClose,
}: PlaylistFormProps) {
  const { toast } = useToast();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");

  const getFormattedDate = (dateString?: string) => {
    if (!dateString) return "";
    try {
      const date = parseISO(dateString);
      return format(date, "yyyy-MM-dd'T'HH:mm");
    } catch (error) {
      return "";
    }
  };

  const form = useForm<PlaylistFormValues>({
    resolver: zodResolver(PlaylistFormSchema),
    defaultValues: {
      id: playlist?.id || undefined,
      name: playlist?.name || "",
      description: playlist?.description || "",
      podcast_ids: Array.isArray(playlist?.podcast_ids)
        ? playlist.podcast_ids
        : [],
      cover_art: playlist?.coverArt || "",
      created_at: getFormattedDate(playlist?.created_at),
    },
  });

  const filteredPodcasts = useMemo(() => {
    return allPodcasts.filter(
      (p) =>
        p.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (Array.isArray(p.artist) && p.artist.join(", ").toLowerCase().includes(searchTerm.toLowerCase())),
    );
  }, [allPodcasts, searchTerm]);

  async function onSubmit(values: PlaylistFormValues) {
    setIsSubmitting(true);
    
    // Always use savePlaylist for system playlists from the admin panel.
    const result = await savePlaylist(values);

    setIsSubmitting(false);

    if (result.message) {
      // Database failures arrive as a "Database Error: …" message, not as
      // `errors`, so `errors` alone would report success for a failed save.
      if (result.errors || result.message.includes("Error")) {
        toast({
          variant: "destructive",
          title: "Error saving system playlist",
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
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6 p-1">
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="space-y-4">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Name</FormLabel>
                  <FormControl>
                    <Input placeholder="Enter playlist name" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Description</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="Short playlist description"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="cover_art"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Cover Image URL</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="https://example.com/cover.png"
                      {...field}
                    />
                  </FormControl>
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
                  <FormDescription>
                    Leave blank to use the current time.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <div className="space-y-4">
            <FormItem>
              <FormLabel>Select Podcasts</FormLabel>
              <Input
                placeholder="Search audios by title or artist..."
                onChange={(e) => setSearchTerm(e.target.value)}
                className="mb-2"
              />
              <FormField
                control={form.control}
                name="podcast_ids"
                render={({ field }) => (
                  <ScrollArea className="h-72 rounded-md border p-2">
                    <div className="space-y-2">
                      {filteredPodcasts.map((podcast) => (
                        <div
                          key={podcast.id}
                          className="flex items-center space-x-3 rounded-md p-2 hover:bg-muted"
                        >
                          <Checkbox
                            id={`podcast-${podcast.id}`}
                            checked={field.value?.includes(podcast.id)}
                            onCheckedChange={(checked) => {
                              return checked
                                ? field.onChange([
                                    ...(field.value || []),
                                    podcast.id,
                                  ])
                                : field.onChange(
                                    field.value?.filter(
                                      (value) => value !== podcast.id,
                                    ),
                                  );
                            }}
                          />
                          <label
                            htmlFor={`podcast-${podcast.id}`}
                            className="flex flex-1 cursor-pointer items-center gap-3 text-sm"
                          >
                            <img
                              src={podcast.coverArt}
                              alt={podcast.title}
                              width={40}
                              height={40}
                              className="h-10 w-10 rounded-md object-cover"
                            />
                            <div className="overflow-hidden">
                              <p className="truncate font-medium">
                                {podcast.title}
                              </p>
                              <p className="truncate text-xs text-muted-foreground">
                                {Array.isArray(podcast.artist) ? podcast.artist.join(", ") : podcast.artist}
                              </p>
                            </div>
                          </label>
                        </div>
                      ))}
                    </div>
                  </ScrollArea>
                )}
              />
              <FormMessage>
                {form.formState.errors.podcast_ids?.message}
              </FormMessage>
            </FormItem>
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-4">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? "Saving..." : "Save"}
          </Button>
        </div>
      </form>
    </Form>
  );
}
