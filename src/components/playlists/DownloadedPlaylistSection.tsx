

import { useEffect, useState } from "react";
import { usePlaylist } from "@/context/PlaylistContext";
import { getDownloadedPodcastIds } from "@/lib/idb";
import { subscribeToDownloads } from "@/lib/download-events";
import type { Playlist } from "@/lib/types";
import PlaylistCard from "./PlaylistCard";
import PodcastRow, { ROW_ITEM } from "@/components/podcasts/PodcastRow";

export default function DownloadedPlaylistSection({
  layout = "grid",
}: {
  layout?: "grid" | "row";
}) {
  const { playlists } = usePlaylist();
  const [downloadedPlaylists, setDownloadedPlaylists] = useState<Playlist[]>([]);

  useEffect(() => {
    async function fetchAndCheckDownloads() {
      if (playlists.length === 0) return;

      const downloadedPodcastIds = new Set(await getDownloadedPodcastIds());

      // Deduplicate playlists by ID to prevent React key warnings
      const uniquePlaylists = playlists.filter((playlist, index, self) =>
        index === self.findIndex(p => p.id === playlist.id)
      );

      const fullyDownloadedPlaylists = uniquePlaylists.filter(playlist => {
        if (!playlist.podcast_ids || playlist.podcast_ids.length === 0) {
          return false;
        }

        // A playlist is "downloaded" if ALL its podcast_ids exist in the downloads store
        return playlist.podcast_ids.every(id => downloadedPodcastIds.has(id));
      });

      setDownloadedPlaylists(fullyDownloadedPlaylists);
    }

    // Downloads announce themselves; no polling needed.
    fetchAndCheckDownloads();

    // Runs once on mount and again whenever an audio file is added or
    // removed anywhere in the app, including another tab.
    return subscribeToDownloads(() => {}, fetchAndCheckDownloads);

  }, [playlists]);

  if (downloadedPlaylists.length === 0) {
    return null;
  }

  // The whole list is already in memory, so the row needs no sentinel — only
  // the scroll. The `ROW_ITEM` wrapper gives each card its fixed width and
  // `shrink-0`, so a narrow viewport scrolls them instead of squeezing them.
  if (layout === "row") {
    return (
      <PodcastRow title="Downloaded Playlists">
        {downloadedPlaylists.map((playlist) => (
          <div key={playlist.id} className={ROW_ITEM}>
            <PlaylistCard playlist={playlist} />
          </div>
        ))}
      </PodcastRow>
    );
  }

  return (
    <section>
       <h2 className="font-headline mb-4 text-2xl font-bold tracking-tight">
          Downloaded Playlists
        </h2>
       <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
        {downloadedPlaylists.map((playlist) => (
          <PlaylistCard key={playlist.id} playlist={playlist} />
        ))}
      </div>
    </section>
  );
}
