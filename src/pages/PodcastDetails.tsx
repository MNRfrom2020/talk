

import { AnimatePresence } from "framer-motion";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import * as React from "react";
import { Play, Share2 } from "lucide-react";

import { usePlayer } from "@/context/PlayerContext";
import { useToast } from "@/hooks/use-toast";
import AppSidebar from "@/components/layout/AppSidebar";
import BottomNavBar from "@/components/layout/BottomNavBar";
import Player from "@/components/layout/Player";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { ScrollArea } from "@/components/ui/scroll-area";
import MobileHeader from "@/components/layout/MobileHeader";
import { Button } from "@/components/ui/button";
import { formatPodcastCredits, formatPodcastLanguage } from "@/lib/format";
import { formatDuration } from "@/lib/utils";
import { apiClient } from "@/lib/api-client";
import type { Podcast } from "@/lib/types";
import { usePodcast } from "@/context/PodcastContext";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import ResumePlayButton from "@/components/player/ResumePlayButton";
import PodcastCover from "@/components/podcasts/PodcastCover";
import PodcastCard from "@/components/podcasts/PodcastCard";


const PodcastPage = () => {
  const { podcastId = "" } = useParams();
  const { play, isExpanded } = usePlayer();
  const { toast } = useToast();
  const { podcasts: allPodcasts, isLoading: podcastsLoading } = usePodcast();
  const navigate = useNavigate();

  const [searchParams] = useSearchParams();
  const isEmbedView = searchParams.get("embed") === "true";
  const startTimeRaw = Number(searchParams.get("t"));
  const startTime = Number.isFinite(startTimeRaw) && startTimeRaw > 0 ? Math.floor(startTimeRaw) : undefined;
  const isLongStartTime = startTime !== undefined && startTime >= 3600;

  const cachedPodcast = allPodcasts.find((p) => p.id === podcastId);
  const [fetchedPodcast, setFetchedPodcast] = React.useState<Podcast | null>(null);
  const [fallbackFetched, setFallbackFetched] = React.useState(false);
  const podcast = cachedPodcast ?? fetchedPodcast;

  const relatedPodcasts = React.useMemo(() => {
    if (!podcast) return [];
    
    const podcastArtists = Array.isArray(podcast.artist) ? podcast.artist : [podcast.artist];

    const related = allPodcasts.filter(p => {
      if (p.id === podcast.id) return false;
      const pArtists = Array.isArray(p.artist) ? p.artist : [p.artist];

      const hasCommonArtist = pArtists.some(artist => podcastArtists.includes(artist));
      const hasCommonCategory = p.categories.some(category => podcast.categories.includes(category));
      
      return hasCommonArtist || hasCommonCategory;
    });

    // Simple scoring to rank related podcasts
    related.sort((a, b) => {
      let scoreA = 0;
      let scoreB = 0;

      const aArtists = Array.isArray(a.artist) ? a.artist : [a.artist];
      const bArtists = Array.isArray(b.artist) ? b.artist : [b.artist];

      if (aArtists.some(artist => podcastArtists.includes(artist))) scoreA += 2;
      if (bArtists.some(artist => podcastArtists.includes(artist))) scoreB += 2;
      
      scoreA += a.categories.filter(category => podcast.categories.includes(category)).length;
      scoreB += b.categories.filter(category => podcast.categories.includes(category)).length;

      return scoreB - scoreA;
    });
    
    return related.slice(0, 12); // Limit to 12 related podcasts
  }, [podcast, allPodcasts]);


  React.useEffect(() => {
    if (isEmbedView || cachedPodcast || podcastsLoading) return;
    if (podcastId === "") return;

    setFallbackFetched(false);

    let cancelled = false;
    (async () => {
      try {
        const fetched = await apiClient.get("podcasts.php", {
          action: "get",
          id: podcastId,
        });
        if (cancelled) return;
        setFetchedPodcast(fetched);
      } catch {
        if (!cancelled) setFetchedPodcast(null);
      } finally {
        if (!cancelled) setFallbackFetched(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [podcastId, cachedPodcast, podcastsLoading, isEmbedView]);

  const [displayedRelatedCount, setDisplayedRelatedCount] = React.useState(8);
  const relatedSentinelRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const sentinel = relatedSentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && displayedRelatedCount < relatedPodcasts.length) {
          setDisplayedRelatedCount((prev) => Math.min(prev + 8, relatedPodcasts.length));
        }
      },
      { threshold: 0.1, rootMargin: "200px" }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [displayedRelatedCount, relatedPodcasts.length]);

  const isLoadingFallback =
    podcastsLoading ||
    (!isEmbedView && podcastId !== "" && !cachedPodcast && !fetchedPodcast && !fallbackFetched);

  if (isLoadingFallback) {
    return (
      <SidebarProvider>
        <div className="flex h-screen w-full flex-col bg-background">
          <MobileHeader />
          <div className="flex flex-1 overflow-hidden">
            <AppSidebar />
            <SidebarInset className="flex flex-1 flex-col">
              <ScrollArea className="h-full">
                <main className="space-y-8 p-4 sm:p-6 lg:p-8 pt-24 sm:pt-6 lg:pt-8 pb-24 md:pb-8">
                  <div className="mx-auto max-w-4xl space-y-8">
                    {/* Hero skeleton matching PodcastCover + info column layout */}
                    <div className="flex flex-col items-center gap-8 md:flex-row md:items-center">
                      <div className="relative aspect-square w-full max-w-xs shrink-0">
                        <Skeleton className="h-full w-full rounded-xl" />
                      </div>
                      <div className="flex flex-col items-center text-center md:items-start md:text-left gap-4">
                        <Skeleton className="h-8 w-3/4" />
                        <Skeleton className="h-4 w-48" />
                        <Skeleton className="h-6 w-20 rounded-full" />
                        <div className="flex flex-wrap items-center gap-3">
                          <Skeleton className="h-11 w-40 rounded-full" />
                          <Skeleton className="h-11 w-24 rounded-full" />
                        </div>
                      </div>
                    </div>

                    {/* Related Audios row skeleton */}
                    <div className="space-y-8">
                      <Skeleton className="h-6 w-36" />
                      <div className="grid grid-cols-2 gap-4 sm:gap-6 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
                        {[...Array(6)].map((_, index) => (
                          <Skeleton key={index} className="aspect-[4/5] w-full rounded-lg" />
                        ))}
                      </div>
                    </div>
                  </div>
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
      </SidebarProvider>
    );
  }

  if (!podcast) {
    return (
      <SidebarProvider>
        <div className="flex h-screen w-full flex-col bg-background">
          <MobileHeader />
          <div className="flex flex-1 overflow-hidden">
            <AppSidebar />
            <SidebarInset className="flex flex-1 flex-col items-center justify-center">
              <h1 className="font-headline text-3xl font-bold tracking-tight">
                Podcast not found
              </h1>
              <p className="text-muted-foreground">
                This podcast may have been deleted or does not exist.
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
  
  const creditsText = formatPodcastCredits(podcast.artist, podcast.platforms);
  const languageLabel = formatPodcastLanguage(podcast.language);
  // Ensure the active podcast is in the queue passed to play(): when the
  // podcast was loaded via fallback API fetch (not in the cached first 50),
  // prepend it so `playInternal` can find it.
  const playQueue = cachedPodcast ? allPodcasts : [podcast, ...allPodcasts];

  if (isEmbedView) {
    return (
      <div className="relative flex h-screen flex-col bg-background">
        <div className="flex flex-1 flex-col items-center justify-center gap-8 overflow-hidden p-8">
          <div className="relative w-full max-w-sm shrink-0 aspect-square">
            <PodcastCover
              podcast={podcast}
              alt={podcast.title}
              className="rounded-md object-cover w-full h-full"
            />
            {languageLabel && (
              <span className="absolute bottom-2 right-2 z-10 pointer-events-none rounded-full bg-black/65 px-2 py-0.5 text-[11px] font-medium leading-none text-white/95 backdrop-blur-sm border border-white/10">
                {languageLabel}
              </span>
            )}
          </div>
          <div className="w-full max-w-sm text-center">
            <h3 className="text-2xl font-bold">{podcast.title}</h3>
            {creditsText ? (
              <p className="text-base text-muted-foreground">{creditsText}</p>
            ) : null}
          </div>
           <Button
              asChild
              className="mt-8 h-12 rounded-full px-8 text-lg"
            >
              <a 
                href={window.location.origin} 
                target="_blank" 
                rel="noopener noreferrer"
                onClick={() => {
                  // We don't prevent default, so the new tab opens.
                  // We just trigger the local play action.
                  play(podcast.id, playQueue, { expand: true, startTime });
                }}
              >
                <Play className="mr-2 h-5 w-5 fill-current" />
                {startTime ? `Play from ${formatDuration(startTime)}` : "Play"}
              </a>
            </Button>
        </div>
        <AnimatePresence>
          <Player />
        </AnimatePresence>
      </div>
    );
  }

  return (
    <SidebarProvider>
      <div className="flex h-screen w-full flex-col bg-background">
        <MobileHeader />
        <div className="flex flex-1 overflow-hidden">
          <AppSidebar />
          <SidebarInset className="flex flex-1 flex-col">
            <ScrollArea className="h-full">
              <main className="space-y-8 p-4 sm:p-6 lg:p-8 pt-24 sm:pt-6 lg:pt-8 pb-24 md:pb-8">
                <div className="mx-auto flex max-w-4xl flex-col items-center gap-8 md:flex-row md:items-center">
                  <div className="relative aspect-square w-full max-w-xs shrink-0">
            <PodcastCover
              podcast={podcast}
              alt={podcast.title}
              className="rounded-lg object-cover w-full h-full"
            />
            {languageLabel && (
              <span className="absolute bottom-2 right-2 z-10 pointer-events-none rounded-full bg-black/65 px-2 py-0.5 text-[11px] font-medium leading-none text-white/95 backdrop-blur-sm border border-white/10">
                {languageLabel}
              </span>
            )}
          </div>
                  <div className="flex flex-col items-center text-center md:items-start md:text-left">
                    <h1 className="mt-2 font-headline text-xl sm:text-2xl lg:text-3xl font-bold leading-snug tracking-tight">
                      {podcast.title}
                    </h1>
                    {creditsText ? (
                      <h2 className="mt-4 text-sm sm:text-base font-medium text-muted-foreground">
                        {podcast.artist.map((artist, i) => (
                          <React.Fragment key={`artist-${i}`}>
                            <Link
                              to={`/artists/${encodeURIComponent(artist)}`}
                              className="hover:text-foreground hover:underline transition-colors"
                            >
                              {artist}
                            </Link>
                            {i < podcast.artist.length - 1 && ", "}
                          </React.Fragment>
                        ))}
                        {podcast.artist.length > 0 && (podcast.platforms?.length ?? 0) > 0 && " • "}
                        {(podcast.platforms ?? []).map((platform, i) => (
                          <React.Fragment key={`platform-${i}`}>
                            <Link
                              to={`/platforms/${encodeURIComponent(platform)}`}
                              className="hover:text-foreground hover:underline transition-colors"
                            >
                              {platform}
                            </Link>
                            {i < (podcast.platforms ?? []).length - 1 && ", "}
                          </React.Fragment>
                        ))}
                      </h2>
                    ) : null}
                    <div className="mt-6 flex flex-wrap justify-center gap-2 md:justify-start">
                      {podcast.categories.map((category) => (
                        <Link
                          key={category}
                          to={`/categories/${encodeURIComponent(category)}`}
                          className="rounded-full bg-secondary px-3 py-1 text-sm text-secondary-foreground hover:bg-secondary/80 transition-colors cursor-pointer"
                        >
                          {category}
                        </Link>
                      ))}
                    </div>
                    <div className="mt-8 flex flex-wrap items-center gap-3 justify-center md:justify-start">
                      <Button
                        onClick={() => {
                          play(podcast.id, playQueue, { expand: true, startTime });
                          navigate("/");
                        }}
                        className="h-12 rounded-full px-8 text-lg whitespace-nowrap"
                      >
                        <Play className="mr-2 h-5 w-5 fill-current" />
                        {startTime ? `Play from ${formatDuration(startTime)}` : "Play"}
                      </Button>
                      <Button
                        variant="outline"
                        className={isLongStartTime ? "h-12 rounded-full shrink-0 w-12 px-0 sm:w-auto sm:px-4" : "h-12 rounded-full shrink-0 px-4"}
                        aria-label="Share"
                        onClick={(e) => {
                          e.stopPropagation();
                          const shareUrl = startTime
                            ? `${window.location.origin}/podcasts/${podcast.id}?t=${startTime}`
                            : `${window.location.origin}/podcasts/${podcast.id}`;
                          navigator.clipboard.writeText(shareUrl);
                          toast({
                            title: "Link Copied",
                            description: "A shareable link has been copied to your clipboard.",
                          });
                        }}
                      >
                        <Share2 className="h-4 w-4 mr-2" />
                        <span className={isLongStartTime ? "hidden sm:inline" : ""}>Share</span>
                      </Button>
                    </div>
                  </div>
                </div>

                {relatedPodcasts.length > 0 && (
                   <div className="mx-auto max-w-6xl">
                     <Separator className="my-8"/>
                     <h2 className="text-xl font-headline font-bold tracking-tight mb-4">
                      Related Audios
                    </h2>
                    <div className="grid grid-cols-2 gap-4 sm:gap-6 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
                      {relatedPodcasts.slice(0, displayedRelatedCount).map((relatedPodcast) => (
                        <PodcastCard
                          key={relatedPodcast.id}
                          podcast={relatedPodcast}
                        />
                      ))}
                    </div>
                    {displayedRelatedCount < relatedPodcasts.length && (
                      <div ref={relatedSentinelRef} className="h-4 w-full" />
                    )}
                   </div>
                )}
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
    </SidebarProvider>
  );
};

export default PodcastPage;
