

import { useState, useEffect, useRef, type ReactNode, type MouseEvent } from "react";

import {
  Play,
  Search,
  ListPlus,
  Plus,
  Heart,
  MoreVertical,
  X,
  Loader2,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

import { apiClient } from "@/lib/api-client";
import { usePlayer } from "@/context/PlayerContext";
import type { Podcast } from "@/lib/types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useToast } from "@/hooks/use-toast";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CreatePlaylistDialog } from "@/components/playlists/CreatePlaylistDialog";
import { usePlaylist } from "@/context/PlaylistContext";
import { cn } from "@/lib/utils";
import { formatPodcastCredits } from "@/lib/format";
import { useUser } from "@/context/UserContext";
import SearchResultsSkeleton from "@/components/skeletons/SearchResultsSkeleton";

const SearchResultItem = ({
  podcast,
  onPlay,
}: {
  podcast: Podcast;
  onPlay: (trackId: string) => void;
}) => {
  const { user } = useUser();
  const { addToQueue } = usePlayer();
  const {
    playlists,
    addPodcastToGuestPlaylist,
    addPodcastToUserPlaylist,
    toggleFavoritePodcast,
    isFavoritePodcast,
    FAVORITES_PLAYLIST_ID,
  } = usePlaylist();
  const { toast } = useToast();

  const isFavorite = isFavoritePodcast(podcast.id);
  const userPlaylists = playlists.filter(
    (p) => !p.isPredefined && p.id !== FAVORITES_PLAYLIST_ID,
  );

  const handleAddToQueue = (e: MouseEvent) => {
    e.stopPropagation();
    addToQueue(podcast);
    toast({
      title: "Added to Queue",
      description: `"${podcast.title}" has been added to your playing queue.`,
    });
  };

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

  const creditsText = formatPodcastCredits(
    podcast.artist,
    podcast.platforms,
  );

  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
      transition={{ duration: 0.2 }}
      className="group flex items-center gap-4 rounded-md p-2 transition-colors hover:bg-secondary"
    >
      <PodcastCover
              alt={podcast.title}
              podcast={podcast}
              className="h-14 w-14 rounded-md object-cover"
              width={56}
              height={56}
            />
      <div className="min-w-0 flex-1 overflow-hidden">
        <h3 className="truncate font-semibold">{podcast.title}</h3>
        {creditsText ? (
          <p className="min-w-0 truncate text-sm text-muted-foreground">
            {creditsText}
          </p>
        ) : null}
      </div>
      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="icon"
          onClick={() => onPlay(podcast.id)}
          className="h-9 w-9 shrink-0 opacity-0 transition-opacity group-hover:opacity-100"
        >
          <Play className="h-5 w-5 fill-current" />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9 shrink-0 opacity-0 transition-opacity group-hover:opacity-100"
              onClick={(e) => e.stopPropagation()}
            >
              <MoreVertical size={20} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            onClick={(e) => e.stopPropagation()}
            align="end"
          >
            <DropdownMenuItem onClick={handleAddToQueue}>
              <ListPlus className="mr-2 h-4 w-4" />
              Add to Queue
            </DropdownMenuItem>
            <DropdownMenuItem onClick={handleToggleFavorite}>
              <Heart
                className={cn(
                  "mr-2 h-4 w-4",
                  isFavorite && "fill-primary text-primary",
                )}
              />
              {isFavorite ? "Remove from Favorites" : "Add to Favorites"}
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
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </motion.li>
  );
};

const Placeholder = () => (
  <div className="flex h-full flex-col items-center justify-center gap-4 py-8 text-center">
    <Search className="h-16 w-16 text-muted-foreground/30" />
    <h3 className="text-lg font-semibold">Search for Audios</h3>
    <p className="max-w-xs text-sm text-muted-foreground">
      Find your favorite audios, artists, categories, and platforms in an
      instant.
    </p>
  </div>
);

const NoResults = ({ query }: { query: string }) => (
  <div className="flex h-full flex-col items-center justify-center gap-4 py-8 text-center">
    <h3 className="text-lg font-semibold">No results found</h3>
    <p className="max-w-xs text-sm text-muted-foreground">
      Sorry, we couldn’t find anything for &quot;{query}&quot;. Try a different
      search.
    </p>
  </div>
);

export function SearchDialog({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Podcast[]>([]);
  const [isSearchLoading, setIsSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMoreResults, setHasMoreResults] = useState(false);
  const requestIdRef = useRef(0);
  const { play } = usePlayer();

  // 300ms debounce on the search input so each keystroke doesn't hit the API.
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchQuery);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Server-side search via the public podcasts endpoint. A request ID counter
  // guards against stale out-of-order responses when the user types quickly.
  useEffect(() => {
    if (debouncedQuery.length < 3) {
      setSearchResults([]);
      setSearchError(false);
      setIsSearchLoading(false);
      setHasMoreResults(false);
      return;
    }

    const currentRequestId = ++requestIdRef.current;
    setIsSearchLoading(true);
    setSearchError(false);

    apiClient
      .get("podcasts.php", {
        action: "list",
        search: debouncedQuery.normalize("NFC"),
        limit: 20,
        offset: 0,
      })
      .then((results) => {
        if (currentRequestId !== requestIdRef.current) return;
        const batch = Array.isArray(results) ? results : [];
        setSearchResults(batch);
        setHasMoreResults(batch.length === 20);
        setIsSearchLoading(false);
      })
      .catch((err) => {
        if (currentRequestId !== requestIdRef.current) return;
        console.error("Search failed:", err);
        setSearchResults([]);
        setSearchError(true);
        setIsSearchLoading(false);
      });
  }, [debouncedQuery]);

  useEffect(() => {
    if (!open) {
      setSearchQuery("");
      setDebouncedQuery("");
      setSearchResults([]);
      setIsSearchLoading(false);
      setSearchError(false);
      setIsLoadingMore(false);
      setHasMoreResults(false);
    }
  }, [open]);

  const handlePlayAndClose = (podcastId: string) => {
    play(podcastId, searchResults);
    setOpen(false);
  };

  const loadMore = () => {
    if (isLoadingMore || !hasMoreResults) return;
    const currentRequestId = ++requestIdRef.current;
    setIsLoadingMore(true);

    apiClient
      .get("podcasts.php", {
        action: "list",
        search: debouncedQuery.normalize("NFC"),
        limit: 20,
        offset: searchResults.length,
      })
      .then((results) => {
        if (currentRequestId !== requestIdRef.current) return;
        const batch = Array.isArray(results) ? results : [];
        setSearchResults((prev) => [...prev, ...batch]);
        setHasMoreResults(batch.length === 20);
        setIsLoadingMore(false);
      })
      .catch((err) => {
        if (currentRequestId !== requestIdRef.current) return;
        console.error("Search load more failed:", err);
        setIsLoadingMore(false);
      });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent hideCloseButton={true} className="top-4 max-w-lg translate-y-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogHeader className="sr-only">
          <DialogTitle>Search Audios</DialogTitle>
          <DialogDescription>
            Search for audios by title, artist, category, or platform.
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-4 border-b p-4">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search for audios, artists, categories, or platforms..."
              className="h-12 pl-10 pr-10 text-lg"
              autoFocus
            />
            {searchQuery && (
              <Button
                variant="ghost"
                size="icon"
                className="absolute right-1 top-1/2 h-8 w-8 -translate-y-1/2 rounded-full"
                onClick={() => setSearchQuery("")}
              >
                <X className="h-4 w-4" />
                <span className="sr-only">Clear search</span>
              </Button>
            )}
          </div>
        </div>

        <ScrollArea className="max-h-[60vh]">
          <div className="p-4">
            {searchQuery.length <= 2 ? (
              <Placeholder />
            ) : searchError ? (
              <section className="flex h-full flex-col items-center justify-center gap-4 py-8 text-center">
                <h3 className="text-lg font-semibold">Search failed</h3>
                <p className="max-w-xs text-sm text-muted-foreground">
                  Could not load search results. Please try again.
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSearchError(false);
                    setIsSearchLoading(true);
                    const currentRequestId = ++requestIdRef.current;
                    apiClient
                      .get("podcasts.php", {
                        action: "list",
                        search: debouncedQuery.normalize("NFC"),
                        limit: 20,
                        offset: 0,
                      })
                      .then((results) => {
                        if (currentRequestId !== requestIdRef.current) return;
                        const batch = Array.isArray(results) ? results : [];
                        setSearchResults(batch);
                        setHasMoreResults(batch.length === 20);
                        setIsSearchLoading(false);
                      })
                      .catch(() => {
                        setSearchError(true);
                        setIsSearchLoading(false);
                      });
                  }}
                >
                  Retry
                </Button>
              </section>
            ) : isSearchLoading ? (
              <SearchResultsSkeleton />
            ) : searchResults.length > 0 ? (
              <>
                <ul className="space-y-2">
                  <AnimatePresence>
                    {searchResults.map((podcast) => (
                      <SearchResultItem
                        key={podcast.id}
                        podcast={podcast}
                        onPlay={handlePlayAndClose}
                      />
                    ))}
                  </AnimatePresence>
                </ul>
                {hasMoreResults && (
                  <div className="flex items-center justify-center py-4">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={isLoadingMore}
                      onClick={loadMore}
                    >
                      {isLoadingMore ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          Loading more…
                        </>
                      ) : (
                        "Load more"
                      )}
                    </Button>
                  </div>
                )}
              </>
            ) : (
              <NoResults query={searchQuery} />
            )}
          </div>
        </ScrollArea>
         <DialogFooter className="p-4 pt-0">
          <Button variant="outline" onClick={() => setOpen(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
import PodcastCover from "@/components/podcasts/PodcastCover";
