import { AnimatePresence } from "framer-motion";
import AppSidebar from "@/components/layout/AppSidebar";
import BottomNavBar from "@/components/layout/BottomNavBar";
import Player from "@/components/layout/Player";
import PodcastCard from "@/components/podcasts/PodcastCard";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { ScrollArea } from "@/components/ui/scroll-area";
import MobileHeader from "@/components/layout/MobileHeader";
import { Heart, Play, Share2, Download, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { useBulkDownload } from "@/hooks/use-bulk-download";
import { subscribeToDownloads } from "@/lib/download-events";
import { readJson, writeJson } from "@/lib/safe-storage";
import { DownloadProgressDialog } from "@/components/player/DownloadProgressDialog";
import { useNavigate, useParams } from "react-router-dom";
import * as React from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { usePlayer } from "@/context/PlayerContext";
import { useUser } from "@/context/UserContext";
import { getDownloadedPodcastIds, deleteAudios, getDownloadedPodcasts } from "@/lib/idb";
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
import ResumePlayButton from "@/components/player/ResumePlayButton";
import { usePodcast } from "@/context/PodcastContext";
import { usePlaylist } from "@/context/PlaylistContext";
import { apiClient } from "@/lib/api-client";
import PlaylistAudioGrid from "@/components/playlists/PlaylistAudioGrid";
import PodcastGridSkeleton from "@/components/skeletons/PodcastGridSkeleton";
import PlaylistDetailsSkeleton from "@/components/skeletons/PlaylistDetailsSkeleton";
import CatalogueErrorState from "@/components/CatalogueErrorState";

const PODCASTS_PER_PAGE = 20;

const addedAt = (podcast: { created_at?: string | null }) =>
  podcast.created_at ? new Date(podcast.created_at).getTime() : 0;

const PlaylistPage = () => {
  const { playlistId = "" } = useParams();
  const navigate = useNavigate();
  const { user, loading: userLoading } = useUser();
  const { play, isExpanded } = usePlayer();
  const {
    getPlaylistById,
    toggleFavorite,
    removePodcastFromGuestPlaylist,
    removePodcastFromUserPlaylist,
    reorderUserPlaylist,
  } = usePlaylist();
  const { fetchPodcasts } = usePodcast();
  const { toast } = useToast();

  const contextPlaylist = getPlaylistById(playlistId);

  const [playlist, setPlaylist] = React.useState<any>(contextPlaylist);
  const [isPlaylistLoading, setIsPlaylistLoading] = React.useState(!contextPlaylist);
  const [playlistError, setPlaylistError] = React.useState(false);
  const [playlistRetry, setPlaylistRetry] = React.useState(0);
  const [podcastsError, setPodcastsError] = React.useState(false);

  // A playlist's serial order is meaningful: 1, 2, 3... is the order the
  // curator (or the user) arranged. It must be what you see on open.
  const [sortOrder, setSortOrder] = React.useState("custom");
  const [searchTerm, setSearchTerm] = React.useState("");
  const [podcasts, setPodcasts] = React.useState<any[]>([]);
  const [offset, setOffset] = React.useState(0);
  const [isLoading, setIsLoading] = React.useState(true);
  const [hasMore, setHasMore] = React.useState(true);
  const [downloadState, setDownloadState] = React.useState<
    "idle" | "downloading" | "downloaded"
  >("idle");
  const [isDeleteAlertOpen, setIsDeleteAlertOpen] = React.useState(false);

  // Bulk download progress and cancellation.
  const { progress: bulkProgress, start: startDownload, cancel: cancelDownload, reset: resetDownload } =
    useBulkDownload();
  const [failedTitles, setFailedTitles] = React.useState<string[]>([]);

  // Both camelCase and snake_case check for safety
  const isPredefined = playlist?.isPredefined || playlist?.is_predefined || false;

  const onRemove = user.isGuest
    ? removePodcastFromGuestPlaylist
    : removePodcastFromUserPlaylist;

  React.useEffect(() => {
    if (contextPlaylist) {
      setPlaylist(contextPlaylist);
      setPlaylistError(false);
      setIsPlaylistLoading(false);
    } else if (playlistId) {
      let cancelled = false;
      setIsPlaylistLoading(true);
      setPlaylistError(false);
      apiClient.get("playlists.php", { action: "get", id: playlistId })
        .then((data) => {
          if (cancelled) return;
          if (data && !data.error) {
            setPlaylist(data);
          } else {
            setPlaylistError(true);
          }
        })
        .catch((err) => {
          if (cancelled) return;
          console.warn("Offline: failed to fetch playlist from API, checking local cache", err);
          let found = false;
          const cached = localStorage.getItem("podcast_playlists_all_offline_cache");
          if (cached) {
            try {
              const playlists = JSON.parse(cached);
              const match = playlists.find((p: any) => String(p.id) === String(playlistId));
              if (match) {
                found = true;
                setPlaylist(match);
              }
            } catch (e) {
              console.error("Failed to parse cached playlists", e);
            }
          }
          if (!found) setPlaylistError(true);
        })
        .finally(() => {
          if (!cancelled) setIsPlaylistLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }
  }, [contextPlaylist, playlistId, playlistRetry]);

  const playlistPodcastIdsStr = React.useMemo(
    () => (playlist?.podcast_ids || playlist?.podcastIds || []).join(","),
    [playlist?.podcast_ids, playlist?.podcastIds],
  );

  React.useEffect(() => {
    if (userLoading) return;
    if (playlist) {
      setOffset(0);
      setHasMore(true);
      setPodcasts([]);
      fetchPlaylistPodcasts(0);
    }
  }, [playlist?.id, playlistPodcastIdsStr, userLoading]);

  const fetchPlaylistPodcasts = async (offsetToFetch: number) => {
    if (!playlist) return;

    const idsArray: string[] = playlist.podcast_ids || playlist.podcastIds || [];

    if (idsArray.length === 0) {
      setPodcasts([]);
      setHasMore(false);
      setPodcastsError(false);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setPodcastsError(false);
    try {
      // Both kinds of playlist go through the same path. `podcast_ids` is
      // already sorted by sort_order (see mapPlaylistRow in api-client).
      //
      // The previous version passed playlist_id straight to the API, which
      // filtered with `id IN (...)` and threw away sort_order — so the order
      // came back arbitrary and episode 1 could appear anywhere, sometimes
      // last. Fetching the IDs and restoring their order here is what makes
      // serial 1 show first.
      let data: any[] = [];

      const pageIds = idsArray.slice(offsetToFetch, offsetToFetch + PODCASTS_PER_PAGE);
      if (pageIds.length > 0) {
        data = await fetchPodcasts({
          action: "list",
          podcast_ids: pageIds.join(","),
        });
        // Preserve the original order of podcast_ids
        const dataMap = new Map(data.map((p) => [String(p.id), p]));
        data = pageIds.map((id) => dataMap.get(String(id))).filter((p): p is any => !!p);
      }

      if (data.length < PODCASTS_PER_PAGE || offsetToFetch + PODCASTS_PER_PAGE >= idsArray.length) {
        setHasMore(false);
      }
      setPodcasts((prev) => (offsetToFetch === 0 ? data : [...prev, ...data]));
    } catch (error) {
      console.error("Error fetching podcasts, attempting offline fallback:", error);
      try {
        const downloaded = await getDownloadedPodcasts();
        const playlistIds = new Set(idsArray.map(String));
        const filtered = downloaded.filter((p) => playlistIds.has(String(p.id)));
        setPodcasts(filtered);
        setHasMore(false);
        if (filtered.length === 0) setPodcastsError(true);
      } catch (innerError) {
        setPodcastsError(true);
        console.error("Failed to load downloaded podcasts for playlist:", innerError);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleLoadMore = () => {
    if (!isLoading && hasMore) {
      const newOffset = offset + PODCASTS_PER_PAGE;
      setOffset(newOffset);
      fetchPlaylistPodcasts(newOffset);
    }
  };

  // 🎯 Infinite Scroll: Auto-load when user scrolls to bottom
  const loaderRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!hasMore || isLoading) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          handleLoadMore();
        }
      },
      { rootMargin: "200px" } // Start loading 200px before reaching bottom
    );

    if (loaderRef.current) {
      observer.observe(loaderRef.current);
    }

    return () => {
      if (loaderRef.current) {
        observer.unobserve(loaderRef.current);
      }
    };
  }, [hasMore, isLoading]);

  const podcastsInPlaylist = React.useMemo(() => {
    let result = [...podcasts];
    if (searchTerm) {
      result = result.filter((p) =>
        p.title?.toLowerCase().includes(searchTerm.toLowerCase())
      );
    }
    switch (sortOrder) {
      case "custom":
        // Already correct: predefined playlists are fetched ordered by
        // sort_order, user playlists follow their stored podcast_ids order.
        break;
      case "a-z":
        result.sort((a, b) => a.title.localeCompare(b.title));
        break;
      case "z-a":
        result.sort((a, b) => b.title.localeCompare(a.title));
        break;
      case "newest":
        result.sort((a, b) => addedAt(b) - addedAt(a));
        break;
      case "oldest":
      default:
        // Sort by date explicitly. The incoming order is the curated playlist
        // order, not the newest-first order, so it cannot be left as-is.
        result.sort((a, b) => addedAt(a) - addedAt(b));
        break;
    }
    return result;
  }, [podcasts, sortOrder, searchTerm]);

  // The poll below must not clobber an in-flight download: it used to set
  // "downloaded"/"idle" every 3s, which re-enabled the button mid-download
  // and, once a few files landed, routed the next click to the "delete all"
  // confirmation.
  const downloadInFlightRef = React.useRef(false);

  React.useEffect(() => {
    const checkDownloads = async () => {
      const ids = await getDownloadedPodcastIds();
      if (downloadInFlightRef.current) return;
      if (podcastsInPlaylist.length > 0 && podcastsInPlaylist.every(p => ids.includes(p.id))) {
        setDownloadState("downloaded");
      } else {
        setDownloadState("idle");
      }
    };
    checkDownloads();
    // Downloads announce themselves; no polling needed.
    // Runs once on mount and again whenever an audio file is added or
    // removed anywhere in the app, including another tab.
    return subscribeToDownloads(() => {}, checkDownloads);
  }, [podcastsInPlaylist]);

  const handlePlayAll = () => {
    if (podcastsInPlaylist.length > 0) {
      play(podcastsInPlaylist[0].id, podcastsInPlaylist, { expand: true });
    }
  };

  const handleToggleFavorite = () => {
    if (playlist) {
      toggleFavorite(playlist.id);
      setPlaylist((prev: any) =>
        prev ? { ...prev, isFavorite: !prev.isFavorite } : prev
      );
      toast({
        title: playlist.isFavorite ? "Removed from Saved" : "Added to Saved",
        description: `"${playlist.name}" has been ${
          playlist.isFavorite ? "removed from" : "added to"
        } your saved playlists.`,
      });
    }
  };

  const handleShare = () => {
    const shareUrl = `${window.location.origin}/playlists/${playlistId}`;
    navigator.clipboard.writeText(shareUrl);
    toast({
      title: "Link Copied",
      description: "Playlist link has been copied to your clipboard.",
    });
  };

  const handleDownloadToggle = async () => {
    if (downloadState === "downloaded") {
      setIsDeleteAlertOpen(true);
      return;
    }
    if (podcastsInPlaylist.length === 0 || downloadState === "downloading") return;

    downloadInFlightRef.current = true;
    setDownloadState("downloading");
    toast({
      title: "Starting Download",
      description: `Downloading ${podcastsInPlaylist.length} audios. This may take a while.`,
    });

    // Cache playlist cover art offline as Base64 in localStorage cache
    const coverUrl = playlist.cover || playlist.coverArt || (playlist as any).cover_art;
    if (coverUrl && !coverUrl.startsWith("data:")) {
      try {
        const coverResponse = await fetch(coverUrl);
        if (coverResponse.ok) {
          const coverBlob = await coverResponse.blob();
          const base64Cover = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(reader.result as string);
            reader.readAsDataURL(coverBlob);
          });
          
          // Update the cache in localStorage
          const cached = readJson<any[]>("podcast_playlists_all_offline_cache", []);
          if (Array.isArray(cached)) {
            const parsed = cached;
            const updated = parsed.map((p: any) => {
              if (String(p.id) === String(playlist.id)) {
                return { ...p, cover: base64Cover, coverArt: base64Cover, cover_art: base64Cover };
              }
              return p;
            });
            writeJson("podcast_playlists_all_offline_cache", updated);
          }
        }
      } catch (err) {
        console.error("Failed to cache playlist cover art offline:", err);
      }
    }

    downloadInFlightRef.current = true;
    setFailedTitles([]);
    try {
      // The shared hook owns the loop, the progress reporting and the cancel
      // button. This used to be a hand-rolled loop that ran to completion with
      // no way to stop it, showing one toast per episode along the way.
      const result = await startDownload(podcastsInPlaylist);
      if (!result) return;

      // Out of room has to be named before "failed", or the listener reads a
      // number and never learns the device is the problem.
      if (result.outOfSpace) {
        setDownloadState(result.completed > 0 ? "downloaded" : "idle");
        toast({
          title: "ফোনের জায়গা শেষ",
          description: `${result.completed}টি সংরক্ষিত হয়েছে। স্টোরেজ থেকে কিছু মুছে আবার চেষ্টা করুন।`,
          action: (
            <ToastAction altText="স্টোরেজ খুলুন" onClick={() => navigate("/downloads?tab=storage")}>
              স্টোরেজ খুলুন
            </ToastAction>
          ),
        });
        return;
      }

      if (result.cancelled) {
        setDownloadState("idle");
        toast({
          title: "ডাউনলোড বাতিল হয়েছে",
          description: `${result.completed}টি অডিও সংরক্ষিত হয়েছে।`,
        });
        return;
      }

      if (result.failed > 0) {
        setDownloadState(result.completed + result.skipped > 0 ? "downloaded" : "idle");
        return;
      }

      setDownloadState("downloaded");
    } finally {
      downloadInFlightRef.current = false;
    }
  };

  const handleDeleteAll = async () => {
    if (podcastsInPlaylist.length === 0) return;
    try {
        const idsToDelete = podcastsInPlaylist.map(p => p.id);
        await deleteAudios(idsToDelete);
        setDownloadState('idle');
        toast({
            title: "Downloads Deleted",
            description: `All downloaded audios have been removed.`,
        });
    } catch(e) {
        toast({
            variant: 'destructive',
            title: 'Deletion Failed',
            description: 'Could not delete all downloaded audios.',
        });
    }
    setIsDeleteAlertOpen(false);
  }

  if (isPlaylistLoading) {
    return (
      <SidebarProvider>
        <div className="flex h-screen flex-col bg-background">
          <MobileHeader />
          <div className="flex flex-1 overflow-hidden">
            <AppSidebar />
            <SidebarInset className="flex flex-1 flex-col">
              <ScrollArea className="h-full">
                <PlaylistDetailsSkeleton />
              </ScrollArea>
            </SidebarInset>
          </div>
          <BottomNavBar />
        </div>
      </SidebarProvider>
    );
  }

  if (!playlist && playlistError) {
    return (
      <SidebarProvider>
        <div className="flex h-screen flex-col bg-background">
          <MobileHeader />
          <div className="flex flex-1 overflow-hidden">
            <AppSidebar />
            <SidebarInset className="flex flex-1 flex-col items-center justify-center p-4">
              <CatalogueErrorState
                title="Could not load this playlist"
                message="The server did not answer in time. Check your connection and try again."
                onRetry={() => {
                  setPlaylistError(false);
                  setPlaylistRetry((value) => value + 1);
                }}
              />
            </SidebarInset>
          </div>
          <AnimatePresence>
            <Player />
          </AnimatePresence>
          <ResumePlayButton />
          {!isExpanded && <BottomNavBar />}
        </div>
      </SidebarProvider>
    );
  }

  if (!playlist) {
    return (
      <SidebarProvider>
        <div className="flex h-screen flex-col bg-background">
          <MobileHeader />
          <div className="flex flex-1 overflow-hidden">
            <AppSidebar />
            <SidebarInset className="flex flex-1 flex-col items-center justify-center">
              <h1 className="font-headline text-3xl font-bold tracking-tight">
                Playlist not found
              </h1>
              <p className="text-muted-foreground">
                This playlist may have been deleted or does not exist.
              </p>
            </SidebarInset>
          </div>
          <AnimatePresence>
            <Player />
          </AnimatePresence>
          <ResumePlayButton />
          {!isExpanded && <BottomNavBar />}
        </div>
      </SidebarProvider>
    );
  }

  return (
    <SidebarProvider>
      <div className="flex h-screen flex-col bg-background">
        <MobileHeader />
        <div className="flex flex-1 overflow-hidden">
          <AppSidebar />
          <SidebarInset className="flex flex-1 flex-col">
            <ScrollArea className="h-full">
              <main className="p-4 sm:p-6 lg:p-8">
                <hr className="h-20 border-transparent md:hidden" />
                <div className="mb-6 flex flex-col items-start justify-between gap-4 md:flex-row md:items-center">
                  <div className="flex-1">
                    <h1 className="font-headline text-3xl font-bold tracking-tight">
                      {playlist.name}
                    </h1>
                    <p className="text-sm text-muted-foreground">
                      {podcastsInPlaylist.length} episodes
                    </p>
                    <div className="mt-4 flex items-center gap-4">
                      {podcastsInPlaylist.length > 0 && (
                        <Button
                          onClick={handlePlayAll}
                          className="h-12 rounded-full px-8 text-lg"
                        >
                          <Play className="mr-2 h-5 w-5 fill-current" />
                          Play all
                        </Button>
                      )}
                      <div className="flex gap-2">
                        {isPredefined && (
                           <Button
                            variant="ghost"
                            size="icon"
                            onClick={handleToggleFavorite}
                          >
                            <Heart
                              className={cn(
                                "h-6 w-6",
                                playlist.isFavorite &&
                                  "fill-primary text-primary",
                              )}
                            />
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={handleShare}
                        >
                          <Share2 className="h-6 w-6" />
                        </Button>
                        {podcastsInPlaylist.length > 0 && (
                           <Button
                            variant="ghost"
                            size="icon"
                            onClick={handleDownloadToggle}
                            disabled={downloadState === "downloading"}
                          >
                            {downloadState === "downloading" ? (
                              <Loader2 className="h-6 w-6 animate-spin" />
                            ) : downloadState === "downloaded" ? (
                              <Trash2 className="h-6 w-6 text-destructive" />
                            ) : (
                              <Download className="h-6 w-6" />
                            )}
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex w-full gap-2 md:w-auto">
                    <Input
                      placeholder="Filter in this playlist..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="w-full md:w-48"
                    />
                    <Select value={sortOrder} onValueChange={setSortOrder}>
                      <SelectTrigger className="w-full md:w-32">
                        <SelectValue placeholder="Sort by" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="custom">Custom Order</SelectItem>
                        <SelectItem value="oldest">Oldest Added</SelectItem>
                        <SelectItem value="newest">Newest Added</SelectItem>
                        <SelectItem value="a-z">A-Z</SelectItem>
                        <SelectItem value="z-a">Z-A</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                {isLoading && podcasts.length === 0 ? (
                  <PodcastGridSkeleton count={12} className="pb-4 md:pb-8" />
                ) : podcastsError && podcasts.length === 0 ? (
                  <CatalogueErrorState
                    title="Could not load these audios"
                    onRetry={() => void fetchPlaylistPodcasts(0)}
                  />
                ) : podcastsInPlaylist.length > 0 ? (
                  <>
                    {sortOrder === "custom" && !isPredefined ? (
                      <PlaylistAudioGrid
                        podcasts={podcastsInPlaylist}
                        playlistId={playlist.id}
                        canReorder={!searchTerm.trim()}
                        onRemove={
                          !isPredefined ? (pid) => onRemove(pid, playlist.id) : undefined
                        }
                        onReorder={(orderedIds) => reorderUserPlaylist(playlist.id, orderedIds)}
                      />
                    ) : (
                      <div className="grid grid-cols-2 gap-4 pb-4 sm:grid-cols-3 md:grid-cols-4 md:pb-8 lg:grid-cols-5 xl:grid-cols-6">
                        {podcastsInPlaylist.map((podcast) => (
                          <PodcastCard
                            key={podcast.id}
                            podcast={podcast}
                            playlist={podcastsInPlaylist}
                            playlistId={playlist.id}
                            onRemove={
                              !isPredefined ? () => onRemove(podcast.id, playlist.id) : undefined
                            }
                          />
                        ))}
                      </div>
                    )}

                    {/* 🎯 Infinite Scroll Loader */}
                    <div ref={loaderRef} className="flex justify-center py-8">
                      {isLoading && hasMore && (
                        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                      )}
                    </div>

                    {!hasMore && podcastsInPlaylist.length > 0 && (
                      <p className="mt-4 text-center text-sm text-muted-foreground pb-24">
                        No more podcasts to load
                      </p>
                    )}
                  </>
                ) : (
                  <div className="flex h-48 items-center justify-center rounded-md border border-dashed">
                    <p className="text-muted-foreground">
                      This playlist is empty. Add some podcasts to get started.
                    </p>
                  </div>
                )}
                 <hr className="h-20 border-transparent md:hidden" />
              </main>
            </ScrollArea>
          </SidebarInset>
        </div>
        <AnimatePresence>
          <Player />
        </AnimatePresence>
        <ResumePlayButton />
        {!isExpanded && <BottomNavBar />}
      </div>
      <DownloadProgressDialog
        progress={bulkProgress}
        title={playlist?.name ?? "ডাউনলোড"}
        onCancel={cancelDownload}
        onClose={() => {
          resetDownload();
          setFailedTitles([]);
        }}
        failedTitles={failedTitles}
      />
      <AlertDialog open={isDeleteAlertOpen} onOpenChange={setIsDeleteAlertOpen}>
        <AlertDialogContent>
            <AlertDialogHeader>
                <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
                <AlertDialogDescription>
                    This will delete all {podcastsInPlaylist.length} downloaded audios in &quot;{playlist.name}&quot; from this device. This action cannot be undone.
                </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={handleDeleteAll} className="bg-destructive hover:bg-destructive/90">Delete</AlertDialogAction>
            </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SidebarProvider>
  );
};

export default PlaylistPage;
