import { Play } from "lucide-react";
import type { Platform } from "@/lib/types";
import { Button } from "@/components/ui/button";
import PlatformAvatar from "@/components/platforms/PlatformAvatar";

interface PlatformHeaderProps {
  platform: Platform;
  onPlayAll: () => void;
}

function countLabel(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export default function PlatformHeader({
  platform,
  onPlayAll,
}: PlatformHeaderProps) {
  const description = platform.description?.trim() ?? "";
  const hasPodcasts = platform.podcasts.length > 0;
  const podcastCount = platform.podcast_count ?? platform.podcasts.length;
  // Null means the count was not supplied; only render the segment when the
  // API actually sent a number.
  const playlistCount =
    typeof platform.playlist_count === "number" &&
    Number.isFinite(platform.playlist_count)
      ? platform.playlist_count
      : null;

  return (
    <div className="mb-8 flex flex-row items-center gap-4 sm:gap-6">
      <PlatformAvatar
        src={platform.image_url}
        className="h-20 w-20 shrink-0 sm:h-28 sm:w-28"
      />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <h1 className="order-1 font-headline text-2xl font-bold leading-tight sm:text-3xl">
            {platform.name}
          </h1>
          <p className="order-2 w-full text-sm text-muted-foreground sm:order-3">
            {countLabel(podcastCount, "podcast", "podcasts")}
            {playlistCount !== null ? (
              <>
                {" • "}
                {countLabel(playlistCount, "playlist", "playlists")}
              </>
            ) : null}
          </p>
          <Button
            type="button"
            onClick={onPlayAll}
            size="sm"
            disabled={!hasPodcasts}
            className="order-3 inline-flex w-fit shrink-0 items-center gap-2 whitespace-nowrap rounded-full sm:order-2"
          >
            <Play className="h-4 w-4 fill-current" />
            Play all
          </Button>
        </div>
        {description ? (
          <p className="max-w-2xl whitespace-pre-line text-sm text-muted-foreground sm:text-base">
            {description}
          </p>
        ) : null}
      </div>
    </div>
  );
}
