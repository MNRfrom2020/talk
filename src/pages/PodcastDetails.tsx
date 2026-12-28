

import { AnimatePresence } from "framer-motion";
import { useParams, useSearchParams } from "react-router-dom";
import * as React from "react";
import { Play } from "lucide-react";

import { usePlayer } from "@/context/PlayerContext";
import AppSidebar from "@/components/layout/AppSidebar";
import BottomNavBar from "@/components/layout/BottomNavBar";
import Player from "@/components/layout/Player";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { ScrollArea } from "@/components/ui/scroll-area";
import MobileHeader from "@/components/layout/MobileHeader";
import { Button } from "@/components/ui/button";
import { formatPodcastCredits } from "@/lib/format";
import { usePodcast } from "@/context/PodcastContext";
import CategorySection from "@/components/podcasts/CategorySection";
import { Separator } from "@/components/ui/separator";
import ResumePlayButton from "@/components/player/ResumePlayButton";
import PodcastCover from "@/components/podcasts/PodcastCover";


const PodcastPage = () => {
  const { podcastId = "" } = useParams();
  const { play, autoPlay, isExpanded, currentTrack } = usePlayer();
  const { podcasts: allPodcasts } = usePodcast();
  const podcast = allPodcasts.find((p) => p.id === podcastId);

  const [searchParams] = useSearchParams();
  const isEmbedView = searchParams.get("embed") === "true";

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
    if (!podcast || isEmbedView) return;
    // Already loaded (or playing) — re-running would revoke the audio source
    // and restart the episode from the top.
    if (currentTrack?.id === podcast.id) return;
    autoPlay(podcast.id, allPodcasts);
  }, [podcast, autoPlay, allPodcasts, isEmbedView, currentTrack?.id]);

  if (!podcast) {
    return (
      <SidebarProvider>
        <div className="flex h-screen flex-col bg-background">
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
                  play(podcast.id, allPodcasts, { expand: true });
                }}
              >
                <Play className="mr-2 h-5 w-5 fill-current" />
                Play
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
      <div className="flex h-screen flex-col bg-background">
        <MobileHeader />
        <div className="flex flex-1 overflow-hidden">
          <AppSidebar />
          <SidebarInset className="flex flex-1 flex-col">
            <ScrollArea className="h-full">
              <main className="space-y-8 p-4 sm:p-6 lg:p-8 pb-24 md:pb-8">
                <div className="mx-auto flex max-w-4xl flex-col items-center gap-8 md:flex-row md:items-start">
                  <div className="relative aspect-square w-full max-w-xs shrink-0">
            <PodcastCover
              podcast={podcast}
              alt={podcast.title}
              className="rounded-lg object-cover w-full h-full"
            />
          </div>
                  <div className="flex flex-col items-center text-center md:items-start md:text-left">
                    <p className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                      Podcast
                    </p>
                    <h1 className="mt-2 font-headline text-4xl font-bold tracking-tight">
                      {podcast.title}
                    </h1>
                    {creditsText ? (
                      <h2 className="mt-4 text-xl font-medium text-muted-foreground">
                        {creditsText}
                      </h2>
                    ) : null}
                    <div className="mt-6 flex flex-wrap justify-center gap-2 md:justify-start">
                      {podcast.categories.map((category) => (
                        <div
                          key={category}
                          className="rounded-full bg-secondary px-3 py-1 text-sm text-secondary-foreground"
                        >
                          {category}
                        </div>
                      ))}
                    </div>
                    <Button
                      onClick={() => play(podcast.id, allPodcasts, { expand: true })}
                      className="mt-8 h-12 rounded-full px-8 text-lg"
                    >
                      <Play className="mr-2 h-5 w-5 fill-current" />
                      Play
                    </Button>
                  </div>
                </div>

                {relatedPodcasts.length > 0 && (
                   <div className="mx-auto max-w-6xl">
                     <Separator className="my-8"/>
                     <CategorySection title="Related Audios" podcasts={relatedPodcasts} />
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
