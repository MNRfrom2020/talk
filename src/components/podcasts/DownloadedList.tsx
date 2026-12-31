

import { useEffect, useState } from "react";
import { getDownloadedPodcasts, getDownloadedPodcastIds } from "@/lib/idb";
import { apiClient } from "@/lib/api-client";
import type { Podcast } from "@/lib/types";
import CategorySection from "./CategorySection";
import { readJson, writeJson } from "@/lib/safe-storage";
import { subscribeToDownloads } from "@/lib/download-events";

export default function DownloadedList({
  layout = "grid",
  pageSize,
}: {
  layout?: "grid" | "row" | "infinite";
  /** Cards per page for `layout="infinite"`; omitted to take the default. */
  pageSize?: number;
}) {
  const [individualDownloads, setIndividualDownloads] = useState<Podcast[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function filterDownloads() {
      try {
        const downloadedPodcasts = await getDownloadedPodcasts();
        const downloadedPodcastIdsArray = await getDownloadedPodcastIds();
        const downloadedPodcastIds = new Set(downloadedPodcastIdsArray);

        // Read from the cache first. Which playlists are fully downloaded is a
        // purely local question, so the network is only consulted when nothing
        // has been cached yet — not on every three second tick.
        let playlists: any[] = readJson<any[]>("podcast_playlists_all_offline_cache", []);
        if (!Array.isArray(playlists) || playlists.length === 0) {
          try {
            playlists = await apiClient.get("playlists.php", { action: "list" });
            writeJson("podcast_playlists_all_offline_cache", playlists);
          } catch (fetchError) {
            console.warn("Offline: no cached playlists available in DownloadedList", fetchError);
            playlists = [];
          }
        }
        
        // Find fully downloaded playlists
        const fullyDownloadedPlaylistIds = new Set<string>();
        const fullyDownloadedPodcastIds = new Set<string>();
        
        playlists.forEach((playlist: any) => {
          const podcastIds = playlist.podcast_ids || [];
          if (podcastIds.length > 0 && podcastIds.every((id: string) => downloadedPodcastIds.has(id))) {
            fullyDownloadedPlaylistIds.add(playlist.id);
            // Add all podcast IDs from this playlist to exclusion set
            podcastIds.forEach((id: string) => fullyDownloadedPodcastIds.add(id));
          }
        });

        // Filter out podcasts that belong to fully downloaded playlists
        const individualOnly = downloadedPodcasts.filter(
          podcast => !fullyDownloadedPodcastIds.has(podcast.id)
        );

        // Sorting by created_at (most recent first)
        const sorted = [...individualOnly].sort((a, b) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        );

        if (active) setIndividualDownloads(sorted);
      } catch (error) {
        console.error("Error loading downloads:", error);
      } finally {
        if (active) setIsLoading(false);
      }
    }

    // The playlist list is fetched once here and reused on every refresh.
    // This used to call the API every three seconds for as long as the page
    // stayed open, which burned mobile data to watch a list that rarely
    // changed. Downloads now announce themselves when they happen.
    return subscribeToDownloads(() => {}, filterDownloads);
  }, []);

  if (isLoading && individualDownloads.length === 0) {
    return null;
  }

  if (individualDownloads.length === 0) {
    return (
        <div className="flex flex-col items-center justify-center p-12 text-center opacity-70">
            <p className="text-xl font-medium">No downloads found</p>
            <p className="text-sm">Audios you download will appear here.</p>
        </div>
    );
  }

  // The downloads are already complete in memory, so a scrolling row must not
  // arm its paging sentinel — it would query for a category named after this
  // section and append nothing. Neither `rowPaging` nor the fetch path is used
  // outside `layout="row"`, so the grid's inline "See all" keeps working and
  // `layout="infinite"` only ever slices the list it already has.
  return (
    <CategorySection
      key={`downloads-${individualDownloads.map((p) => p.id).join(",")}`}
      title="Your Downloads"
      podcasts={individualDownloads}
      layout={layout}
      rowPaging={false}
      pageSize={pageSize}
    />
  );
}
