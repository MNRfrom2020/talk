
import { Card, CardContent } from "@admin/components/ui/card";
import { Badge } from "@admin/components/ui/badge";
import { CellActions } from "./columns";
import type { Podcast } from "@admin/lib/types";
import { format } from "date-fns";
import { formatPodcastCredits, formatPodcastLanguage } from "@/lib/format";
import { formatDuration } from "@/lib/utils";

interface AudioCardProps {
  podcast: Podcast;
  onEdit: (podcast: Podcast) => void;
}

export default function AudioCard({ podcast, onEdit }: AudioCardProps) {
  const uploadedAt = podcast.created_at
    ? format(new Date(podcast.created_at), "MMM d, yyyy 'at' h:mm a")
    : null;
  const credits = formatPodcastCredits(podcast.artist, podcast.platforms);
  const duration = formatDuration(podcast.duration);
  const languageLabel = formatPodcastLanguage(podcast.language);
  const meta = [
    uploadedAt ? `Uploaded ${uploadedAt}` : null,
    duration,
    languageLabel,
  ]
    .filter((part): part is string => Boolean(part))
    .join(" • ");

  return (
    <Card>
      <CardContent className="flex items-start gap-4 p-4">
        <img
          src={podcast.coverArt}
          alt={podcast.title}
          width={80}
          height={80}
          className="h-20 w-20 rounded-md object-cover"
        />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-start justify-between">
            <h3 className="min-w-0 font-semibold line-clamp-2">{podcast.title}</h3>
            <div className="-mr-2">
              <CellActions row={{ original: podcast }} onEdit={onEdit} />
            </div>
          </div>
          <p className="min-w-0 truncate text-sm text-muted-foreground">
            {credits}
          </p>
          {meta && (
            <p className="text-xs text-muted-foreground">{meta}</p>
          )}
          <div className="flex flex-wrap gap-1 pt-1">
            {podcast.categories.slice(0, 3).map((category) => (
              <Badge key={category} variant="secondary">
                {category}
              </Badge>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
