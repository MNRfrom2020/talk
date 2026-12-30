import {
  ChevronDown,
  Moon,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  ListMusic,
  X,
  Repeat,
  Repeat1,
  Shuffle,
  Download,
  Trash2,
  Loader2,
  Timer,
  Share2,
} from "lucide-react";
import React, { useMemo, useState, useEffect } from "react";
import { motion } from "framer-motion";
import { Link } from "react-router-dom";

import { usePlayer } from "@/context/PlayerContext";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import Overlay from "@/components/layout/Overlay";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { QueueSheet } from "@/components/player/QueueSheet";
import {
  KeyboardShortcutsDialog,
  ShortcutsButton,
} from "@/components/player/KeyboardShortcuts";
import { usePlayerShortcutBindings } from "@/hooks/use-player-shortcuts";
import { useIsMobile } from "@/hooks/use-mobile";
import { useToast } from "@/hooks/use-toast";
import { fetchAudioBlob } from "@/lib/audio-download";
import { formatPodcastLanguage } from "@/lib/format";
import { saveAudio, getDownloadedPodcastIds, deleteAudio } from "@/lib/idb";
import { subscribeToDownloads } from "@/lib/download-events";
import type { Podcast } from "@/lib/types";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import PodcastCover from "@/components/podcasts/PodcastCover";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

/**
 * Playback position and length. Episodes here run past two hours, so an hour
 * has to appear rather than rolling up into "130:27" — that reads as a bug even
 * though the number is technically minutes.
 */
function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (value: number) => (value < 10 ? `0${value}` : String(value));
  // Below an hour the familiar m:ss is shorter and easier to scan, so the
  // hour only appears once it is actually needed.
  return hours > 0
    ? `${hours}:${pad(minutes)}:${pad(secs)}`
    : `${minutes}:${pad(secs)}`;
}

/**
 * The scrubber shows elapsed time by default and swaps to the time remaining
 * while the listener is pointing at it or has tapped it.
 *
 * Tap support is not optional: a touch device has no hover, so without a click
 * the remaining time would be unreachable there. The tap is a toggle rather
 * than a hold, because on touch there is no mouse-leave to end it — the second
 * tap, or a tap elsewhere, puts it back.
 *
 * Kept in one hook because the expanded mobile, expanded desktop and mini
 * player are separate components showing the same pair of numbers; each holds
 * its own state so the readout does not change in all three at once.
 */
function useScrubberSwap() {
  const [showsRemaining, setShowsRemaining] = React.useState(false);

  return [
    showsRemaining,
    {
      onMouseEnter: () => setShowsRemaining(true),
      onMouseLeave: () => setShowsRemaining(false),
      onFocus: () => setShowsRemaining(true),
      onBlur: () => setShowsRemaining(false),
      onClick: (event: React.MouseEvent) => {
        // Without this the tap would also seek the audio, because the slider
        // treats a click anywhere on its track as a jump to that point.
        event.preventDefault();
        event.stopPropagation();
        setShowsRemaining((prev) => !prev);
      },
    },
  ] as const;
}

const playbackRates = [0.75, 1, 1.25, 1.5, 1.75, 2];

const toNameList = (value?: string | string[] | null): string[] => {
  if (!value) return [];
  const items = Array.isArray(value) ? value : [value];
  return items.map((item) => item.trim()).filter(Boolean);
};

const PodcastCreditLinks = ({
  artists,
  platforms,
  languageLabel,
  className,
  onNavigate,
  centered,
}: {
  artists?: string | string[] | null;
  platforms?: string[] | null;
  languageLabel?: string | null;
  className?: string;
  onNavigate?: () => void;
  centered?: boolean;
}) => {
  const artistList = toNameList(artists);
  const platformList = toNameList(platforms);

  if (artistList.length === 0 && platformList.length === 0 && !languageLabel) {
    return null;
  }

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onNavigate?.();
  };

  return (
    <div className={cn("flex items-center gap-1 min-w-0 truncate", centered ? "justify-center" : "justify-start", className)}>
      {artistList.map((artist, index) => (
        <React.Fragment key={`artist-${artist}-${index}`}>
          <Link
            to={`/artists/${encodeURIComponent(artist)}`}
            className="hover:underline"
            onClick={handleClick}
          >
            {artist}
          </Link>
          {index < artistList.length - 1 && ", "}
        </React.Fragment>
      ))}
      {(artistList.length > 0 || platformList.length > 0) && languageLabel &&
        " • "}
      {artistList.length > 0 && platformList.length > 0 && " • "}
      {platformList.map((platform, index) => (
        <React.Fragment key={`platform-${platform}-${index}`}>
          <Link
            to={`/platforms/${encodeURIComponent(platform)}`}
            className="hover:underline"
            onClick={handleClick}
          >
            {platform}
          </Link>
          {index < platformList.length - 1 && ", "}
        </React.Fragment>
      ))}
      {languageLabel && (
        <span className="text-muted-foreground ml-0.5">
          {(artistList.length > 0 || platformList.length > 0) && " • "}
          {languageLabel}
        </span>
      )}
    </div>
  );
};

const SleepTimerDropdown = ({ isMobile = false }: { isMobile?: boolean }) => {
  const { sleepTimer, setSleepTimer } = usePlayer();
  const [customMinutes, setCustomMinutes] = useState("");
  const [open, setOpen] = useState(false);
  const [customDialogOpen, setCustomDialogOpen] = useState(false);

  const sleepTimerDisplay = useMemo(() => {
    if (sleepTimer.isActive && sleepTimer.timeLeft !== null) {
      return formatTime(sleepTimer.timeLeft);
    }
    if (sleepTimer.stopWhenCurrentTrackEnds) {
      return "Track End";
    }
    if (sleepTimer.stopWhenPlaylistEnds) {
      return "Playlist End";
    }
    return null;
  }, [sleepTimer]);

  const handleCustomTimeSubmit = () => {
    const minutes = Number.parseInt(customMinutes);
    if (!isNaN(minutes) && minutes > 0) {
      setSleepTimer(minutes);
      setCustomMinutes("");
      setCustomDialogOpen(false);
      setOpen(false);
    }
  };

  return (
    <>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          {isMobile ? (
            <Button variant="outline" className="h-10 w-10" onClick={(e) => e.stopPropagation()}>
              {sleepTimerDisplay ? (
                <span className="text-xs">{sleepTimerDisplay}</span>
              ) : (
                <Moon className="h-5 w-5" />
              )}
            </Button>
          ) : (
            <Button variant="outline" className="h-10 w-20" onClick={(e) => e.stopPropagation()}>
              <Moon className="mr-2 h-4 w-4" /> {sleepTimerDisplay || "Timer"}
            </Button>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent onClick={(e) => e.stopPropagation()}>
          <DropdownMenuItem onSelect={() => setSleepTimer(null)}>Off</DropdownMenuItem>
          
          <DropdownMenuSeparator />
          
          <DropdownMenuItem onSelect={() => setSleepTimer(15)}>
            15 minutes
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setSleepTimer(30)}>
            30 minutes
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setSleepTimer(45)}>
            45 minutes
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setSleepTimer(60)}>
            60 minutes
          </DropdownMenuItem>
          
          <DropdownMenuSeparator />
          
          <Dialog open={customDialogOpen} onOpenChange={setCustomDialogOpen}>
            <DialogTrigger asChild>
              <DropdownMenuItem onSelect={(e) => e.preventDefault()}>
                <Timer className="mr-2 h-4 w-4" />
                Custom Time...
              </DropdownMenuItem>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Set Custom Sleep Timer</DialogTitle>
                <DialogDescription>
                  Enter the number of minutes after which playback should stop.
                </DialogDescription>
              </DialogHeader>
              <div className="py-4">
                <Input
                  type="number"
                  min="1"
                  placeholder="Enter minutes"
                  value={customMinutes}
                  onChange={(e) => setCustomMinutes(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      handleCustomTimeSubmit();
                    }
                  }}
                />
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setCustomDialogOpen(false)}>
                  Cancel
                </Button>
                <Button onClick={handleCustomTimeSubmit}>
                  Set Timer
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          
          <DropdownMenuSeparator />
          
          <DropdownMenuItem 
            onSelect={() => {
              setSleepTimer(null, { stopWhenCurrentTrackEnds: true });
              setOpen(false);
            }}
            className={cn(
              sleepTimer.stopWhenCurrentTrackEnds && "bg-primary-subtle"
            )}
          >
            <Timer className="mr-2 h-4 w-4" />
            Stop After Current Track
          </DropdownMenuItem>
          
          <DropdownMenuItem 
            onSelect={() => {
              setSleepTimer(null, { stopWhenPlaylistEnds: true });
              setOpen(false);
            }}
            className={cn(
              sleepTimer.stopWhenPlaylistEnds && "bg-primary-subtle"
            )}
          >
            <ListMusic className="mr-2 h-4 w-4" />
            Stop After Playlist
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
};


const PlayerControls = ({ isExpanded = false }: { isExpanded?: boolean }) => {
  const { 
    togglePlay, 
    nextTrack, 
    prevTrack, 
    seekForward, 
    seekBackward,
    isPlaying,
  } = usePlayer();

  const handleButtonClick =
    (action: () => void) => (e: React.MouseEvent) => {
      e.stopPropagation();
      action();
      const target = e.currentTarget;
      target.classList.add("animate-squish");
      setTimeout(() => {
        target.classList.remove("animate-squish");
      }, 300);
    };

  return (
    <div
      className={cn(
        "flex w-full items-center justify-center",
        { "gap-1 sm:gap-2": !isExpanded, "gap-2": isExpanded },
      )}
    >
      <Button
        variant="ghost"
        size="icon"
        onClick={handleButtonClick(prevTrack)}
        className={cn(
          isExpanded ? "h-12 w-12" : "h-8 w-8 sm:h-10 sm:w-10",
        )}
      
        aria-label="Previous episode"
      >
        <SkipBack
          className={cn(
            isExpanded ? "h-6 w-6" : "h-4 w-4 sm:h-5 sm:w-5",
          )}
        />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        onClick={handleButtonClick(seekBackward)}
        className={cn(
          isExpanded ? "h-12 w-12" : "h-8 w-8 sm:h-10 sm:w-10",
        )}
      
        aria-label="Back 10 seconds"
      >
        <RotateCcw
          className={cn(
            isExpanded ? "h-6 w-6" : "h-4 w-4 sm:h-5 sm:w-5",
          )}
        />
      </Button>
      <Button
        variant="default"
        size="icon"
        className={cn(
          "rounded-full bg-primary hover:bg-primary/90",
          isExpanded ? "h-16 w-16" : "h-10 w-10 sm:h-12 sm:w-12",
        )}
        onClick={handleButtonClick(togglePlay)}
      
        aria-label={isPlaying ? "Pause" : "Play"}
      >
        {isPlaying ? (
          <Pause
            className={cn(
              "fill-primary-foreground",
              isExpanded ? "h-8 w-8" : "h-5 w-5 sm:h-6 sm:w-6",
            )}
          />
        ) : (
          <Play
            className={cn(
              "fill-primary-foreground",
              isExpanded ? "h-8 w-8" : "h-5 w-5 sm:h-6 sm:w-6",
            )}
          />
        )}
      </Button>
      <Button
        variant="ghost"
        size="icon"
        onClick={handleButtonClick(seekForward)}
        className={cn(
          isExpanded ? "h-12 w-12" : "h-8 w-8 sm:h-10 sm:w-10",
        )}
      
        aria-label="Forward 10 seconds"
      >
        <RotateCw
          className={cn(
            isExpanded ? "h-6 w-6" : "h-4 w-4 sm:h-5 sm:w-5",
          )}
        />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        onClick={handleButtonClick(nextTrack)}
        className={cn(
          isExpanded ? "h-12 w-12" : "h-8 w-8 sm:h-10 sm:w-10",
        )}
      
        aria-label="Next episode"
      >
        <SkipForward
          className={cn(
            isExpanded ? "h-6 w-6" : "h-4 w-4 sm:h-5 sm:w-5",
          )}
        />
      </Button>
    </div>
  );
}

const performShare = (currentTrack: Podcast | null, progress: number, toastFn: (args: { title: string; description?: string }) => void) => {
  const shareUrl = currentTrack
    ? `${window.location.origin}/podcasts/${currentTrack.id}${Math.floor(progress) > 0 ? `?t=${Math.floor(progress)}` : ""}`
    : "";
  if (shareUrl) {
    navigator.clipboard.writeText(shareUrl);
    toastFn({
      title: Math.floor(progress) > 0 ? "Timestamp link copied" : "Link copied",
      description: "A shareable link has been copied to your clipboard.",
    });
  }
};

const DownloadButton = ({ podcast, trigger = 0 }: { podcast: Podcast; trigger?: number }) => {
  const { toast } = useToast();
  const [downloadState, setDownloadState] = useState<"idle" | "downloading" | "downloaded">("idle");
  const [deleteOpen, setDeleteOpen] = useState(false);
  // Radix focuses the cancel button by default, which meant Enter answered
  // "no". Focus is moved to the confirm button so Enter deletes and Escape
  // still cancels, matching what the buttons say.
  const confirmRef = React.useRef<HTMLButtonElement>(null);
  // The 3s poll used to overwrite "downloading" with "idle", which re-enabled
  // the button and hid the delete action while a file was in flight.
  const inFlightRef = React.useRef(false);

  useEffect(() => {
    async function checkStatus() {
      const downloadedIds = await getDownloadedPodcastIds();
      if (inFlightRef.current) return;
      if (downloadedIds.includes(podcast.id)) {
        setDownloadState("downloaded");
      } else {
        setDownloadState("idle");
      }
    }
    // A download from anywhere in the app, or from another tab, now arrives
    // as an event. This used to re-read the whole IndexedDB store every three
    // seconds just in case.
    return subscribeToDownloads(() => {}, checkStatus);
  }, [podcast.id]);

  const handleDownload = async () => {
    if (downloadState !== "idle" || inFlightRef.current) return;

    inFlightRef.current = true;
    setDownloadState("downloading");
    toast({
      title: "Download Started",
      description: `Downloading "${podcast.title}"...`,
    });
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
      toast({
        variant: "destructive",
        title: "Download Failed",
        // fetchAudioBlob already explains what blocked it (missing file, a host
        // that refuses cross-origin reads). Showing "could not download" threw
        // that away and looked like a bug in the site.
        description: error instanceof Error && /quota|storage/i.test(error.message)
          ? `Not enough space on this device to save "${podcast.title}".`
          : error instanceof Error && error.message
            ? error.message
            : `Could not download "${podcast.title}".`,
      });
    } finally {
      inFlightRef.current = false;
    }
  };

  const confirmDelete = async () => {
    if (downloadState !== "downloaded" || inFlightRef.current) return;

    try {
      await deleteAudio(podcast.id);
      setDownloadState("idle");
      toast({
        title: "Download Deleted",
        description: `"${podcast.title}" has been removed from your device.`,
      });
    } catch (error) {
       toast({
        variant: "destructive",
        title: "Delete Failed",
        description: `Could not delete "${podcast.title}".`,
      });
    }
  };

  // Raised by the button or by the D shortcut. Both go through the same
  // confirmation: deleting a downloaded episode is not undoable.
  const requestAction = () => {
    if (downloadState === "downloaded") setDeleteOpen(true);
    else void handleDownload();
  };

  // The keyboard shortcut bumps this counter; a change asks for the same action
  // a click would. 0 is the initial value and does nothing.
  useEffect(() => {
    if (trigger > 0) requestAction();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trigger]);

  return (
    <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
      <AlertDialogTrigger asChild>
        <Button
          variant="outline"
          size="icon"
          onClick={requestAction}
          disabled={downloadState === 'downloading'}
          aria-label={downloadState === 'downloaded' ? 'ডাউনলোড মুছুন' : 'ডাউনলোড করুন'}
          className="h-10 w-10"
        >
          {downloadState === 'downloading' && <Loader2 className="h-5 w-5 animate-spin" />}
          {downloadState === 'idle' && <Download className="h-5 w-5" />}
          {downloadState === 'downloaded' && <Trash2 className="h-5 w-5 text-destructive" />}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent
        onClick={(event) => event.stopPropagation()}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          confirmRef.current?.focus();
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
          <AlertDialogAction ref={confirmRef} onClick={confirmDelete}>
            হ্যাঁ, মুছুন
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};


const ExpandedPlayerMobile = () => {
    const {
    currentTrack,
    progress,
    duration,
    handleProgressChange,
    playbackRate,    setPlaybackRate,
    toggleRepeatMode,
    repeatMode,
    volume,
    setVolume,
    toggleMute,
    setIsExpanded,
  } = usePlayer();
  const { toast } = useToast();

  const RepeatButtonIcon = useMemo(() => {
    if (repeatMode === 'one') return Repeat1;
    return Repeat;
  }, [repeatMode]);

  const VolumeControl = (
    <div className="flex w-full items-center gap-2">
      <Button
        variant="ghost"
        size="icon"
        className="h-10 w-8"
        aria-label={volume > 0 ? "Mute" : "Unmute"}
        aria-pressed={volume === 0}
        onClick={toggleMute}
      >
        {volume > 0 ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5" />}
      </Button>
      <Slider
        value={[volume]}
        max={1}
        step={0.01}
        onValueChange={(v) => setVolume(v[0])}
        aria-label="Volume"
        className="w-full flex-1"
      />
    </div>
  );

  if (!currentTrack) return null;
  
  // While nothing has loaded, `duration` is 0, so the scrubber falls back to
  // the stored length instead of showing 0:00 — see `shownDuration` below.
  const shownDuration = duration > 0 ? duration : currentTrack.duration ?? 0;
  // Clamped: a stale progress value from before a file was replaced could
  // otherwise produce a negative remainder.
  const remaining = Math.max(0, Math.floor(shownDuration - progress));
  const [showsRemaining, scrubberSwap] = useScrubberSwap();


  return (
    // Scrolls instead of clipping on short screens (e.g. 643–780px heights):
    // min-h-full + justify-center keeps the content centered when it fits,
    // and lets the top stay reachable when it overflows. A plain
    // justify-center on a scrolling flex container would pin the top
    // out of reach.
    <div className="h-full overflow-y-auto px-8">
      <div className="mx-auto flex min-h-full w-full max-w-sm flex-col justify-center gap-[clamp(1rem,2.5dvh,2rem)]">
      <motion.div layoutId="player-image" className="relative mx-auto aspect-square w-full max-w-sm max-h-[50dvh]">
        <PodcastCover
          podcast={currentTrack}
          alt={currentTrack.title}
          className="w-full h-full object-cover rounded-md object-cover"
        />
        {formatPodcastLanguage(currentTrack.language) && (
          <span className="absolute bottom-2 right-2 z-10 pointer-events-none rounded-full bg-black/65 px-2 py-0.5 text-[11px] font-medium leading-none text-white/95 backdrop-blur-sm border border-white/10">
            {formatPodcastLanguage(currentTrack.language)}
          </span>
        )}
      </motion.div>
      <div className="w-full overflow-hidden text-center">
        <h3 className="text-lg font-bold line-clamp-2">{currentTrack.title}</h3>
        <PodcastCreditLinks
          artists={currentTrack.artist}
          platforms={currentTrack.platforms}
          className="truncate text-base text-muted-foreground"
          onNavigate={() => setIsExpanded(false)}
          centered
        />
      </div>

      <div className="mx-auto flex w-full max-w-sm flex-col items-center justify-center gap-4">
        <div className="flex w-full items-center gap-4">
          {/* Elapsed time is the default face of this control; hover, focus or
              a tap swaps in the time remaining, which is the other thing a
              listener checks mid-episode. */}
          <button
            type="button"
            {...scrubberSwap}
            className="w-14 shrink-0 text-right text-xs tabular-nums text-muted-foreground"
            aria-label={`${formatTime(remaining)} remaining, ${formatTime(progress)} elapsed`}
          >
            {showsRemaining ? `-${formatTime(remaining)}` : formatTime(progress)}
          </button>
          <Slider
              value={[progress]}
              max={shownDuration}
              step={1}
              onValueChange={handleProgressChange}
              aria-label="Playback position"
              className="w-full"
            />
          <span className="w-14 shrink-0 text-xs tabular-nums text-muted-foreground">
            {formatTime(shownDuration)}
          </span>
        </div>
        <PlayerControls isExpanded={true} />
      </div>
      
      <div className="mx-auto w-full max-w-sm space-y-3">
        <div className="flex w-full items-center justify-between gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="h-10 w-10" onClick={(e) => e.stopPropagation()}>
                  {playbackRate}x
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent onClick={(e) => e.stopPropagation()}>
                {playbackRates.map((rate) => (
                  <DropdownMenuItem key={rate} onSelect={() => setPlaybackRate(rate)}>
                    {rate}x
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            <SleepTimerDropdown isMobile={true} />

            <Button
              variant="outline"
              size="icon"
              onClick={(e) => { e.stopPropagation(); toggleRepeatMode(); }}
              className={cn("h-10 w-10", repeatMode !== 'off' && "text-primary bg-primary/10")}
            >
              <RepeatButtonIcon className="h-5 w-5" />
            </Button>
            <DownloadButton podcast={currentTrack} />
            <Button
              variant="outline"
              size="icon"
              onClick={(e) => { e.stopPropagation(); performShare(currentTrack, progress, toast); }}
              className="h-10 w-10"
              aria-label="Share episode"
            >
              <Share2 className="h-5 w-5" />
            </Button>
            <QueueSheet>
              <Button variant="outline" size="icon" className="h-10 w-10">
                <ListMusic className="h-5 w-5" />
              </Button>
            </QueueSheet>
        </div>
        <div className="sm:hidden">
          {VolumeControl}
        </div>
      </div>
      </div>
    </div>
  );
};

const ExpandedPlayerDesktop = ({ setShortcutsOpen, shortcutsOpen }: { setShortcutsOpen: (open: boolean) => void; shortcutsOpen: boolean }) => {
    const {
    currentTrack,
    progress,
    duration,
    handleProgressChange,
    playbackRate,
    setPlaybackRate,
    toggleRepeatMode,
    repeatMode,
    volume,
    setVolume,
    toggleMute,
    toggleShuffle,
    isShuffled,
    setIsExpanded,
    playbackError,
    isBuffering,
  } = usePlayer();
  const [showsRemaining, scrubberSwap] = useScrubberSwap();
  const remaining = Math.max(0, Math.floor((duration > 0 ? duration : currentTrack?.duration ?? 0) - progress));

  const [queueOpen, setQueueOpen] = useState(false);
  // Bumped by the D shortcut so the download button performs the same action a
  // click would, including the delete confirmation.
  const [downloadRequest, setDownloadRequest] = useState(0);
  const { toast } = useToast();

  // "Next"/"previous" are no-ops at the ends of a playlist, which looks like a
  // dead key. Saying so is better than silence.
  const notify = React.useCallback(
    (message: string) => {
      if (message === "__toggleQueue__") {
        setQueueOpen((open) => !open);
        return;
      }
      toast({ title: message });
    },
    [toast],
  );

  usePlayerShortcutBindings({
    enabled: true,
    onDownload: () => setDownloadRequest((count) => count + 1),
    onNotify: notify,
  });

  const RepeatButtonIcon = useMemo(() => {
    if (repeatMode === 'one') return Repeat1;
    return Repeat;
  }, [repeatMode]);

  const VolumeControl = (
    <div className="flex w-full items-center gap-2">
      <Button
        variant="ghost"
        size="icon"
        className="h-10 w-8"
        aria-label={volume > 0 ? "Mute" : "Unmute"}
        aria-pressed={volume === 0}
        onClick={toggleMute}
      >
        {volume > 0 ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5" />}
      </Button>
      <Slider
        value={[volume]}
        max={1}
        step={0.01}
        onValueChange={(v) => setVolume(v[0])}
        aria-label="Volume"
        className="w-full flex-1"
      />
    </div>
  );

  if (!currentTrack) return null;
  
  return (
    // Same short-screen guard as mobile: scrolls instead of clipping the
    // volume row. `safe center` keeps it centered when it fits; plain
    // items-center would trap the top out of reach on overflow.
    <div className="flex h-full w-full justify-center gap-16 overflow-y-auto p-8 [align-items:safe_center]">
       <motion.div layoutId="player-image" className="relative aspect-square w-full max-w-sm max-h-[60dvh]">
        <PodcastCover
          podcast={currentTrack}
          alt={currentTrack.title}
          className="w-full h-full object-cover rounded-md object-cover"
        />
        {formatPodcastLanguage(currentTrack.language) && (
          <span className="absolute bottom-2 right-2 z-10 pointer-events-none rounded-full bg-black/65 px-2 py-0.5 text-[11px] font-medium leading-none text-white/95 backdrop-blur-sm border border-white/10">
            {formatPodcastLanguage(currentTrack.language)}
          </span>
        )}
      </motion.div>

      <div className="flex w-full max-w-sm flex-col items-center gap-6">
        {playbackError && (
          <p
            role="alert"
            className="w-full rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-center text-xs text-destructive"
          >
            {playbackError}
          </p>
        )}
        {isBuffering && !playbackError && (
          <p className="text-xs text-muted-foreground">বাফারিং হচ্ছে…</p>
        )}
        <div className="w-full overflow-hidden text-center">
          <h3 className="text-2xl font-bold line-clamp-none">{currentTrack.title}</h3>
          <PodcastCreditLinks
            artists={currentTrack.artist}
            platforms={currentTrack.platforms}
            className="truncate text-base text-muted-foreground"
            onNavigate={() => setIsExpanded(false)}
            centered
          />
        </div>
        
        <div className="flex w-full flex-col items-center justify-center gap-2">
           <div className="flex w-full items-center gap-4">
            <button
              type="button"
              {...scrubberSwap}
              className="w-14 shrink-0 text-right text-xs tabular-nums text-muted-foreground"
              aria-label={`${formatTime(remaining)} remaining, ${formatTime(progress)} elapsed`}
            >
              {showsRemaining ? `-${formatTime(remaining)}` : formatTime(progress)}
            </button>
            <Slider
              value={[progress]}
              max={duration > 0 ? duration : currentTrack.duration ?? 0}
              step={1}
              onValueChange={handleProgressChange}
              aria-label="Playback position"
              className="w-full"
            />
            <span className="w-14 shrink-0 text-xs tabular-nums text-muted-foreground">
              {formatTime(duration > 0 ? duration : currentTrack.duration ?? 0)}
            </span>
          </div>
          <PlayerControls isExpanded={true} />
        </div>

        <div className="flex w-full items-center justify-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="h-10 w-10" onClick={(e) => e.stopPropagation()}>
                  {playbackRate}x
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent onClick={(e) => e.stopPropagation()}>
                {playbackRates.map((rate) => (
                  <DropdownMenuItem key={rate} onSelect={() => setPlaybackRate(rate)}>
                    {rate}x
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            <SleepTimerDropdown />

            <Button
              variant="outline"
              size="icon"
              onClick={(e) => { e.stopPropagation(); toggleRepeatMode(); }}
              className={cn("h-10 w-10", repeatMode !== 'off' && "text-primary bg-primary/10")}
            >
              <RepeatButtonIcon className="h-5 w-5" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              onClick={(e) => { e.stopPropagation(); toggleShuffle(); }}
              className={cn("h-10 w-10", isShuffled && "text-primary bg-primary/10")}
            >
              <Shuffle className="h-5 w-5" />
            </Button>
            <DownloadButton podcast={currentTrack} trigger={downloadRequest} />
            <QueueSheet open={queueOpen} onOpenChange={setQueueOpen}>
               <Button variant="outline" className="h-10 w-auto px-4">
                <ListMusic className="mr-2 h-5 w-5" />
                Playlist
              </Button>
            </QueueSheet>
            <Button
              variant="outline"
              size="icon"
              onClick={(e) => { e.stopPropagation(); performShare(currentTrack, progress, toast); }}
              className="h-10 w-10"
              aria-label="Share episode"
            >
              <Share2 className="h-5 w-5" />
            </Button>
        </div>
        <KeyboardShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
        {VolumeControl}
      </div>
    </div>
  );
};


export default function Player() {
  const {
    currentTrack,
    progress,
    duration,
    volume,
    setVolume,
    closePlayer,
    handleProgressChange,
    toggleRepeatMode,
    repeatMode,
    toggleShuffle,
    isShuffled,
    isExpanded,
    setIsExpanded,
  } = usePlayer();
  const isMobile = useIsMobile();
  const [showsRemaining, scrubberSwap] = useScrubberSwap();
  const miniRemaining = Math.max(0, Math.floor(duration - progress));
  const languageLabel = formatPodcastLanguage(currentTrack?.language);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const handleVolumeChange = (value: number[]) => {
    setVolume(value[0]);
  };

  const collapsedVariants = {
    hidden: { y: "100%", opacity: 0 },
    visible: { y: 0, opacity: 1 },
  };

  const expandedVariants = {
    hidden: { y: "100%", opacity: 0, scale: 0.95 },
    visible: { y: 0, opacity: 1, scale: 1 },
  };

  const RepeatButtonIcon = useMemo(() => {
    if (repeatMode === 'one') return Repeat1;
    return Repeat;
  }, [repeatMode]);

  if (!currentTrack) {
    return null;
  }
  
  const VolumeControl = (
    <div className="flex w-full items-center gap-2">
      <Button variant="ghost" size="icon" className="h-10 w-8" onClick={(e) => {e.stopPropagation(); setVolume(volume > 0 ? 0 : 0.5)}}>
        {volume > 0 ? (
          <Volume2 className="h-5 w-5" />
        ) : (
          <VolumeX className="h-5 w-5" />
        )}
      </Button>
      <Slider
        value={[volume]}
        max={1}
        step={0.01}
        onValueChange={handleVolumeChange}
        onClick={(e) => e.stopPropagation()}
        className="w-full flex-1"
      />
    </div>
  )
  
  return (
    <>
      
      <Overlay isVisible={isExpanded} onClick={() => setIsExpanded(false)} />
      <motion.div
        className={cn(
          "fixed left-0 right-0 z-50 border-t border-border/50 bg-card/80 backdrop-blur-sm",
          "md:scale-90 md:origin-bottom",
          isExpanded
            // dvh rather than h-screen: on mobile the browser bar changes the
            // usable height, and 100vh ran under the home indicator.
            ? "top-0 h-[100dvh]"
            : "h-24 bottom-[var(--bottom-nav-height)] md:bottom-0",
        )}
        style={
          isExpanded
            ? {
                paddingTop: "var(--safe-area-top)",
                paddingBottom: "var(--safe-area-bottom)",
                paddingLeft: "var(--safe-area-left)",
                paddingRight: "var(--safe-area-right)",
              }
            : {
                // Sits directly on the navigation bar rather than at a fixed
                // 64px, because that bar also clears the iPhone home
                // indicator. A hard-coded offset left the player overlapping
                // the home bar on notched phones.
                //
                // The bottom offset lives in the className above (mobile-only,
                // md:bottom-0 on desktop where the nav is hidden), not here:
                // an inline bottom would beat md:bottom-0 on every screen.
                paddingBottom: "var(--safe-area-bottom)",
              }
        }
        onClick={(e) => {
          if (!isExpanded) {
            e.stopPropagation();
            setIsExpanded(true);
          }
        }}
        variants={isExpanded ? expandedVariants : collapsedVariants}
        initial="hidden"
        animate="visible"
        transition={{ duration: 0.3, ease: "easeInOut" }}
        layout
      >
        <div className="flex h-full flex-col">
          {isExpanded && (
            <div className={cn("absolute right-0 top-0 z-10 p-4 flex items-center gap-2")}>
              <div className="hidden sm:inline-flex">
                <ShortcutsButton onClick={() => setShortcutsOpen(true)} />
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsExpanded(false);
                }}
                className="h-8 w-8"
              >
                <ChevronDown className="h-5 w-5" />
              </Button>
            </div>
          )}

          {isExpanded ? (
            isMobile ? <ExpandedPlayerMobile /> : <ExpandedPlayerDesktop setShortcutsOpen={setShortcutsOpen} shortcutsOpen={shortcutsOpen} />
          ) : (
             <div className="flex h-full items-center justify-between px-4 sm:px-6">
                <div className="flex w-1/3 items-center gap-4 sm:w-1/4">
                  <div className="relative flex items-center">
                    <motion.div
                      layoutId="player-image"
                      className="group relative h-12 w-12 shrink-0 sm:h-16 sm:w-16"
                    >
                      <PodcastCover
                        podcast={currentTrack}
                        alt={currentTrack.title}
                        className="w-full h-full object-cover rounded-md object-cover"
                      />
                       <Button
                        variant="ghost"
                        size="icon"
                        className="absolute -left-2 -top-2 z-10 h-6 w-6 rounded-full bg-card/80 p-1 text-muted-foreground backdrop-blur-sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          closePlayer();
                        }}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </motion.div>
                  </div>
                  <div className="hidden w-full overflow-hidden sm:block">
                    <h3 className="truncate text-sm font-semibold">
                      {currentTrack.title}
                    </h3>
                    <PodcastCreditLinks
                      artists={currentTrack.artist}
                      platforms={currentTrack.platforms}
                      languageLabel={languageLabel}
                      className="truncate text-xs text-muted-foreground"
                    />
                  </div>
                </div>

                <div className="flex w-2/3 max-w-md flex-col items-center justify-center gap-2 sm:w-1/2">
                   <div className="flex w-full items-center gap-2">
                    <button
                      type="button"
                      {...scrubberSwap}
                      className="w-14 shrink-0 text-right text-xs tabular-nums text-muted-foreground"
                      aria-label={`${formatTime(miniRemaining)} remaining, ${formatTime(progress)} elapsed`}
                    >
                      {showsRemaining ? `-${formatTime(miniRemaining)}` : formatTime(progress)}
                    </button>
                    <Slider
                      value={[progress]}
                      max={duration}
                      step={1}
                      onValueChange={handleProgressChange}
                      className="w-full"
                      onClick={(e) => e.stopPropagation()}
                    />
                    <span className="w-14 shrink-0 text-xs tabular-nums text-muted-foreground">
                      {formatTime(duration)}
                    </span>
                  </div>
                  <PlayerControls isExpanded={false} />
                </div>

                <div className="flex w-1/4 items-center justify-end gap-2">
                  <div className="hidden flex-col items-end gap-2 sm:flex">
                    <div className="w-full flex-1">
                      {VolumeControl}
                    </div>
                    <div className="flex items-center gap-2">
                       <Button
                        variant="ghost"
                        size="icon"
                        onClick={(e) => { e.stopPropagation(); toggleRepeatMode(); }}
                        className={cn("h-8 w-8", repeatMode !== 'off' && "text-primary bg-primary/10")}
                      >
                        <RepeatButtonIcon className="h-4 w-4" />
                      </Button>
                       <Button
                        variant="ghost"
                        size="icon"
                        onClick={(e) => { e.stopPropagation(); toggleShuffle(); }}
                        className={cn("h-8 w-8", isShuffled && "text-primary bg-primary/10")}
                      >
                        <Shuffle className="h-4 w-4" />
                      </Button>
                      <QueueSheet>
                        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={(e) => e.stopPropagation()}>
                          <ListMusic className="h-4 w-4" />
                        </Button>
                      </QueueSheet>
                    </div>
                  </div>
                  
                  <div className="flex flex-col items-center gap-0 sm:hidden">
                      <Popover>
                          <PopoverTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={(e) => e.stopPropagation()}>
                              {volume > 0 ? <Volume2 className="h-5 w-5"/> : <VolumeX className="h-5 w-5"/>}
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent side="top" onClick={(e) => e.stopPropagation()} className="w-48 p-2 mb-2">
                            {VolumeControl}
                          </PopoverContent>
                      </Popover>
                      <QueueSheet>
                          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={(e) => e.stopPropagation()}>
                            <ListMusic className="h-5 w-5" />
                          </Button>
                      </QueueSheet>
                  </div>
                </div>
              </div>
          )}

        </div>
      </motion.div>
    </>
  );
}
