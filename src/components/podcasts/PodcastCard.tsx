


import {
  MoreVertical,
  Play,
  Heart,
  Plus,
  ListPlus,
  Share2,
  Download,
  Trash2,
  Loader2,
} from "lucide-react";
import type { Podcast } from "@/lib/types";
import { usePlayer } from "@/context/PlayerContext";
import { Card, CardContent } from "@/components/ui/card";
import { cn, formatDuration } from "@/lib/utils";
import { formatPodcastCredits, formatPodcastLanguage } from "@/lib/format";
import { Badge } from "../ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { usePlaylist } from "@/context/PlaylistContext";
import { useToast } from "@/hooks/use-toast";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { fetchAudioBlob } from "@/lib/audio-download";
import { Button } from "../ui/button";
import { CreatePlaylistDialog } from "../playlists/CreatePlaylistDialog";
import { type MouseEvent, useRef, useState, useEffect } from "react";
import { usePodcast } from "@/context/PodcastContext";
import { useUser } from "@/context/UserContext";
import { Progress } from "../ui/progress";
import { motion } from "framer-motion";
import PodcastCover from "@/components/podcasts/PodcastCover";
import {
  saveAudio,
  getDownloadedPodcastIds,
  deleteAudio,
} from "@/lib/idb";

const AudioWave = () => (
  <div className="flex w-6 h-6 items-center justify-center gap-0.5">
    <motion.div
      className="w-1 h-2 bg-current rounded-full"
      animate={{ scaleY: [1, 1.5, 1] }}
      transition={{ duration: 0.8, repeat: Number.POSITIVE_INFINITY, ease: "easeInOut" }}
    />
    <motion.div
      className="w-1 h-3 bg-current rounded-full"
      animate={{ scaleY: [1.5, 1, 1.5] }}
      transition={{ duration: 0.8, repeat: Number.POSITIVE_INFINITY, ease: "easeInOut", delay: 0.2 }}
    />
    <motion.div
      className="w-1 h-2 bg-current rounded-full"
      animate={{ scaleY: [1, 1.5, 1] }}
      transition={{ duration: 0.8, repeat: Number.POSITIVE_INFINITY, ease: "easeInOut", delay: 0.4 }}
    />
  </div>
);

type DownloadState = "idle" | "downloading" | "downloaded";

interface PodcastCardProps {
  podcast: Podcast;
  playlist?: Podcast[];
  playlistId?: string; // To identify which playlist the card is in
  onRemove?: () => void;
  /** The first cover on the page is the one the browser should fetch first. */
  priority?: boolean;
}

export default function PodcastCard({
  podcast,
  playlist,
  playlistId,
  onRemove,
  priority,
}: PodcastCardProps) {
  const { user } = useUser();
  const {
    play,
    currentTrack,
    isPlaying,
    addToQueue,
    playbackProgress,
    podcastDurations,
  } = usePlayer();
  const { podcasts: allPodcasts } = usePodcast();
  const {
    playlists,
    addPodcastToGuestPlaylist,
    addPodcastToUserPlaylist,
    toggleFavoritePodcast,
    isFavoritePodcast,
    FAVORITES_PLAYLIST_ID,
  } = usePlaylist();
  const { toast } = useToast();
  const isActive = currentTrack?.id === podcast.id;
  const isFavorite = isFavoritePodcast(podcast.id);
  const [downloadState, setDownloadState] = useState<DownloadState>("idle");
  // Deleting removes a downloaded file and cannot be undone, so it asks first.
  const [deleteOpen, setDeleteOpen] = useState(false);
  const confirmDeleteRef = useRef<HTMLButtonElement>(null);
  // Guards against a second download starting while one is in flight.
  const downloadInFlightRef = useRef(false);

  useEffect(() => {
    async function checkDownloadStatus() {
      const downloadedIds = await getDownloadedPodcastIds();
      if (downloadedIds.includes(podcast.id)) {
        setDownloadState("downloaded");
      }
    }
    checkDownloadStatus();
  }, [podcast.id]);

  const userPlaylists = playlists.filter(
    (p) => !p.isPredefined && p.id !== FAVORITES_PLAYLIST_ID,
  );

  const handleToggleFavorite = (e: MouseEvent) => {
    e.stopPropagation();
    toggleFavoritePodcast(podcast.id);
    toast({
      title: isFavorite ? "Removed from Favorites" : "Added to Favorites",
      description: `"${podcast.title}" has been ${
        isFavorite ? "removed from" : "added to"
      } your Favorites.`,
    });
  };

  const handleRemoveFromPlaylist = (e: MouseEvent) => {
    e.stopPropagation();
    if (onRemove) {
      onRemove();
    }
  };

  const handleAddToQueue = (e: MouseEvent) => {
    e.stopPropagation();
    addToQueue(podcast);
    toast({
      title: "Added to Queue",
      description: `"${podcast.title}" has been added to your playing queue.`,
    });
  };
  
  const handleShare = (e: MouseEvent) => {
    e.stopPropagation();
    const isActive = currentTrack?.id === podcast.id;
    const progressSeconds = playbackProgress[podcast.id] || 0;
    const timestamp = isActive && progressSeconds > 0 ? `?t=${Math.floor(progressSeconds)}` : "";
    const shareUrl = `${window.location.origin}/podcasts/${podcast.id}${timestamp}`;
    navigator.clipboard.writeText(shareUrl);
    toast({
      title: "Link Copied",
      description: "A shareable link has been copied to your clipboard.",
    });
  };
  
  const handleDownload = async (e: MouseEvent) => {
    e.stopPropagation();
    // Without this guard a double click started two concurrent fetches of the
    // same file, doubling peak memory for no benefit.
    if (downloadInFlightRef.current) return;
    downloadInFlightRef.current = true;
    setDownloadState("downloading");
    try {
      const blob = await fetchAudioBlob(podcast);
      await saveAudio(podcast, blob);
      setDownloadState("downloaded");
      toast({
        title: "Download Complete",
        description: `"${podcast.title}" is now available offline.`,
      });
    } catch (error) {
      setDownloadState("idle");
      console.error("Download failed:", error);
      const message = error instanceof Error ? error.message : "";

      // fetchAudioBlob explains what actually went wrong (missing file, or a
      // host that refuses cross-origin reads), so prefer that over a generic
      // apology that reads like a fault in the site.
      const description = /quota|storage/i.test(message)
        ? `Not enough space on this device to save "${podcast.title}".`
        : message || `Could not download "${podcast.title}".`;

      toast({
        variant: "destructive",
        title: "Download Failed",
        description,
      });
    } finally {
      downloadInFlightRef.current = false;
    }
  };

  const handleDeleteAudio = async () => {
    try {
      await deleteAudio(podcast.id);
      setDownloadState("idle");
      toast({
        title: "Audio Deleted",
        description: `"${podcast.title}" has been removed from your device.`,
      });
    } catch (error) {
      console.error("Deletion failed:", error);
       toast({
        variant: "destructive",
        title: "Deletion Failed",
        description: `Could not delete "${podcast.title}".`,
      });
    }
  };

  const creditsText = formatPodcastCredits(
    podcast.artist,
    podcast.platforms,
  );
    
  // Stored length, so a card shows a time before the file is ever opened.
  // `duration` below is the played-length from the player, which only exists
  // once an episode has been heard, so the two are deliberately separate.
  const durationLabel = formatDuration(podcast.duration);
  const languageLabel = formatPodcastLanguage(podcast.language);

  const progress = playbackProgress[podcast.id] || 0;
  const duration = podcastDurations[podcast.id] || 0;
  const progressPercentage = duration > 0 ? (progress / duration) * 100 : 0;

  return (
    <Card className="group relative w-full overflow-hidden border-none bg-card shadow-lg transition-colors duration-300 hover:bg-secondary/80">
      <div className="absolute left-3 top-4 z-10">
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100"
          onClick={handleToggleFavorite}
          aria-label={
            isFavorite ? "Remove from favorites" : "Add to favorites"
          }
        >
          <Heart
            className={cn(
              "h-5 w-5 text-foreground",
              isFavorite && "fill-primary text-primary",
            )}
          />
        </Button>
      </div>

      <div className="absolute right-3 top-4 z-10">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              aria-label="More options"
              className="p-1 text-muted-foreground opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100"
              onClick={(e) => e.stopPropagation()}
            >
              <MoreVertical size={20} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            onClick={(e) => e.stopPropagation()}
            align="end"
          >
            <DropdownMenuItem onClick={handleAddToQueue}>
              <ListPlus className="mr-2 h-4 w-4" />
              Add to Queue
            </DropdownMenuItem>

            <DropdownMenuSeparator />
            
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>Add to Playlist</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                {userPlaylists.map((p) => (
                  <DropdownMenuItem
                    key={p.id}
                    onClick={() => {
                      const addFunction = user.isGuest
                        ? addPodcastToGuestPlaylist
                        : addPodcastToUserPlaylist;
                      addFunction(p.id, podcast.id);
                       toast({
                        title: "Added to playlist",
                        description: `"${podcast.title}" has been added to "${p.name}".`,
                      });
                    }}
                  >
                    {p.name}
                  </DropdownMenuItem>
                ))}
                {userPlaylists.length > 0 && <DropdownMenuSeparator />}
                <CreatePlaylistDialog>
                  <DropdownMenuItem
                    onSelect={(e) => e.preventDefault()}
                    className="gap-2"
                  >
                    <Plus className="h-4 w-4" />
                    New Playlist
                  </DropdownMenuItem>
                </CreatePlaylistDialog>
              </DropdownMenuSubContent>
            </DropdownMenuSub>

            <DropdownMenuItem onClick={handleShare}>
              <Share2 className="mr-2 h-4 w-4" />
              Share
            </DropdownMenuItem>

            <DropdownMenuSeparator />

            {downloadState === "idle" && (
              <DropdownMenuItem onClick={handleDownload}>
                <Download className="mr-2 h-4 w-4" />
                Download
              </DropdownMenuItem>
            )}
            {downloadState === "downloading" && (
              <DropdownMenuItem disabled>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Downloading...
              </DropdownMenuItem>
            )}
            {downloadState === "downloaded" && (
              <>
                <DropdownMenuItem
                  onClick={(event) => {
                    event.stopPropagation();
                    setDeleteOpen(true);
                  }}
                  className="text-destructive"
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  Delete Download
                </DropdownMenuItem>

                <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
                  <AlertDialogContent
                    onClick={(event) => event.stopPropagation()}
                    onOpenAutoFocus={(event) => {
                      event.preventDefault();
                      confirmDeleteRef.current?.focus();
                    }}
                  >
                    <AlertDialogHeader>
                      <AlertDialogTitle>ডাউনলোড মুছবেন?</AlertDialogTitle>
                      <AlertDialogDescription>
                        "{podcast.title}" এই ডিভাইস থেকে মুছে যাবে। পরে আবার ডাউনলোড করতে হবে।
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>না</AlertDialogCancel>
                      <AlertDialogAction ref={confirmDeleteRef} onClick={handleDeleteAudio}>
                        হ্যাঁ, মুছুন
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </>
            )}

            {onRemove && playlistId && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={handleRemoveFromPlaylist}
                  className="text-destructive"
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  Remove from this playlist
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <button
        type="button"
        className="w-full text-left"
        onClick={() => play(podcast.id, playlist ?? allPodcasts)}
        aria-label={`Play ${podcast.title}`}
      >
        <CardContent className="p-4">
          <div className="relative mb-4 aspect-square">
            <PodcastCover
              priority={priority}
              alt={podcast.title}
              podcast={podcast}
              className="w-full h-full object-cover rounded-md object-cover"
              data-ai-hint={podcast.title}
            />
            <div className="absolute bottom-1.5 left-1.5 right-1.5 flex items-center gap-1.5 z-10 pointer-events-none">
              {downloadState === 'downloaded' && (
                <div className="flex h-5 w-5 items-center justify-center rounded-full bg-primary/80 backdrop-blur-sm">
                  <Download className="h-3 w-3 text-primary-foreground" />
                </div>
              )}
              {progressPercentage > 0 && (
                <div className="flex-1 min-w-0">
                  <Progress value={progressPercentage} className="h-1.5" />
                </div>
              )}
              {languageLabel && (
                <span className="ml-auto shrink-0 rounded-full bg-black/65 px-1.5 py-0.5 text-[10px] font-medium leading-none text-white/95 backdrop-blur-sm border border-white/10">
                  {languageLabel}
                </span>
              )}
            </div>
          </div>
          <h3 className="h-12 font-semibold text-foreground line-clamp-2">
            {podcast.title}
          </h3>
          <p className="h-5 min-w-0 truncate text-sm text-muted-foreground">
            {creditsText}
          </p>
          {durationLabel ? (
            <p className="mt-0.5 text-xs tabular-nums text-muted-foreground/80">
              {durationLabel}
            </p>
          ) : null}
          <div className="mt-2 flex h-6 flex-wrap gap-1 overflow-hidden">
            {podcast.categories.slice(0, 2).map((category) => (
              <Badge key={category} variant="secondary">
                {category}
              </Badge>
            ))}
          </div>
        </CardContent>
      </button>
      {/* Reproduces the cover's own box exactly: the card's content is inset by
          p-4 on every side and the cover is square, so these three insets plus
          a square aspect land precisely on the image. Anchoring to the card
          instead — the old `bottom-24` — was a hand-measured guess that drifted
          with the title length and put the button over the text.

          The button stays a sibling of the card's own button, because a button
          inside a button is invalid and swallows the click. */}
      <div className="pointer-events-none absolute left-4 right-4 top-4 aspect-square">
        <button
          type="button"
          onClick={() => play(podcast.id, playlist ?? allPodcasts)}
          aria-label={`Play ${podcast.title}`}
          className={cn(
            // Straddling the cover's lower edge: half over the artwork, half
            // over the gap below it, which is where the eye already expects a
            // play control on a card. Kept on the right, where it has always
            // been. The wrapper is inset by the card's p-4, so right-2 here is
            // the same 24px from the card edge that right-6 used to give.
            "pointer-events-auto absolute bottom-0 right-2 z-10 flex h-12 w-12 translate-y-1/2 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xl transition-all duration-300",
            "scale-90 opacity-0 group-hover:scale-100 group-hover:opacity-100 focus-visible:scale-100 focus-visible:opacity-100",
            { "scale-100 opacity-100": isActive && isPlaying },
          )}
        >
          {isActive && isPlaying ? (
            <AudioWave />
          ) : (
            <Play className="ml-1 h-6 w-6 fill-current" />
          )}
        </button>
      </div>
    </Card>
  );
}
