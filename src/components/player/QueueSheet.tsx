


import { ListMusic, X, ChevronUp, ChevronDown, Shuffle } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { usePlayer } from "@/context/PlayerContext";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { formatPodcastCredits } from "@/lib/format";
import type { ReactNode } from "react";

/**
 * The queue is now controllable so the P shortcut can open and close it. An
 * uncontrolled sheet cannot be opened from the keyboard, only its own trigger
 * button could.
 */
export function QueueSheet({
  children,
  open,
  onOpenChange,
}: {
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const {
    currentTrack,
    queue,
    playTrackFromQueue,
    removeFromQueue,
    moveTrackInQueue,
    toggleShuffle,
    isShuffled,
    setIsExpanded,
  } = usePlayer();

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetTrigger asChild onClick={(e) => e.stopPropagation()}>{children}</SheetTrigger>
      <SheetContent
        side="bottom"
        onClick={(e) => e.stopPropagation()}
        className="flex h-[60vh] flex-col rounded-t-lg"
      >
        <SheetHeader className="flex-row items-center justify-between">
          <SheetTitle className="flex items-center gap-2">
            <ListMusic />
            Playlist
          </SheetTitle>
          <Button
            variant="ghost"
            size="icon"
            onClick={(e) => { e.stopPropagation(); toggleShuffle(); }}
            className={cn("shrink-0 h-8 w-8", isShuffled && "text-primary bg-primary/10")}
          >
            <Shuffle className="h-5 w-5" />
          </Button>
        </SheetHeader>
        <div className="flex-1 overflow-hidden">
          <div className="h-full overflow-y-auto overflow-x-hidden pr-2 sm:pr-4">
            <div className="flex flex-col gap-2">
              {currentTrack && (
                <div>
                  <h3 className="mb-2 text-sm font-semibold text-muted-foreground">
                    Now Playing
                  </h3>
                  <div
                    className={cn(
                      "group flex items-center gap-4 rounded-md p-2",
                      "border border-primary bg-primary/10",
                    )}
                  >
                    <PodcastCover
              alt={currentTrack.title}
              podcast={currentTrack}
              className="shrink-0 h-12 w-12 rounded-md"
              width={48}
              height={48}
            />
                    <div className="flex-1 min-w-0 overflow-hidden">
                      <p className="line-clamp-2 break-words font-semibold text-primary">
                        {currentTrack.title}
                      </p>
                      <p className="truncate text-sm text-muted-foreground">
                        {formatPodcastCredits(
                          Array.isArray(currentTrack.artist) ? currentTrack.artist : [currentTrack.artist || "Unknown Artist"],
                          currentTrack.platforms,
                        )}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {queue.length > 0 && currentTrack && (
                <Separator className="my-2" />
              )}

              {queue.length > 0 ? (
                <div className="space-y-2">
                  {queue.map((track, index) => (
                    <div
                      key={track.id}
                      className="group flex items-center gap-2 rounded-md p-2 transition-colors hover:bg-secondary"
                    >
                      <div className="flex flex-col">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6"
                          disabled={index === 0}
                          onClick={() => moveTrackInQueue(track.id, "up")}
                        >
                          <ChevronUp className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6"
                          disabled={index === queue.length - 1}
                          onClick={() => moveTrackInQueue(track.id, "down")}
                        >
                          <ChevronDown className="h-4 w-4" />
                        </Button>
                      </div>
                      <button
                        className="flex flex-1 items-center gap-4 overflow-hidden text-left"
                        onClick={() => playTrackFromQueue(track.id)}
                      >
                        <PodcastCover
              alt={track.title}
              podcast={track}
              className="shrink-0 h-12 w-12 rounded-md"
              width={48}
              height={48}
            />
                        <div className="flex-1 min-w-0 overflow-hidden">
                          <p className="line-clamp-2 break-words font-semibold">{track.title}</p>
                          <p className="truncate text-sm text-muted-foreground">
                            {formatPodcastCredits(
                              Array.isArray(track.artist) ? track.artist : [track.artist || "Unknown Artist"],
                              track.platforms,
                            )}
                          </p>
                        </div>
                      </button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 shrink-0 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity"
                        onClick={() => removeFromQueue(track.id)}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex h-48 items-center justify-center text-center">
                  <p className="text-muted-foreground">The queue is empty.</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
import PodcastCover from "@/components/podcasts/PodcastCover";
