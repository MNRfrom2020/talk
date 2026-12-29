import { useSearchParams } from "react-router-dom";
import { AnimatePresence } from "framer-motion";
import { Card } from "@/components/ui/card";
import AppSidebar from "@/components/layout/AppSidebar";
import BottomNavBar from "@/components/layout/BottomNavBar";
import Player from "@/components/layout/Player";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { ScrollArea } from "@/components/ui/scroll-area";
import MobileHeader from "@/components/layout/MobileHeader";
import { cn } from "@/lib/utils";
import { usePlayer } from "@/context/PlayerContext";
import { useEffect, useState } from "react";
import { apiClient } from "@/lib/api-client";
import CatalogueGridSkeleton from "@/components/catalogue/CatalogueGridSkeleton";
import CatalogueCard from "@/components/catalogue/CatalogueCard";
import CatalogueErrorState from "@/components/CatalogueErrorState";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { Mic, Radio } from "lucide-react";
import type { Platform } from "@/lib/types";

type CatalogueTab = "artists" | "platforms";

/** Row shape returned by the public artists/categories endpoints. */
type CatalogueRow = {
  name: string;
  image_url?: string | null;
  podcast_count?: number | null;
};

const ArtistsPage = () => {
  const { isExpanded } = usePlayer();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab: CatalogueTab =
    searchParams.get("tab") === "platforms" ? "platforms" : "artists";

  const [artists, setArtists] = useState<string[]>([]);
  const [artistRows, setArtistRows] = useState<CatalogueRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(false);

  const [platforms, setPlatforms] = useState<Platform[]>([]);
  const [platformsLoading, setPlatformsLoading] = useState(
    activeTab === "platforms",
  );
  const [platformsError, setPlatformsError] = useState(false);

  const fetchArtists = async () => {
    setIsLoading(true);
    setError(false);
    try {
      const meta = await apiClient.get("podcasts.php", { action: "meta" });
      setArtists(meta.artists || []);
      setArtistRows(Array.isArray(meta.artistRows) ? meta.artistRows : []);
    } catch (err) {
      console.error("Error fetching artists:", err);
      setError(true);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchPlatforms = async () => {
    setPlatformsLoading(true);
    setPlatformsError(false);
    try {
      const data = await apiClient.get("platforms.php", { action: "list" });
      setPlatforms(Array.isArray(data) ? (data as Platform[]) : []);
    } catch (err) {
      console.error("Error fetching platforms:", err);
      setPlatformsError(true);
    } finally {
      setPlatformsLoading(false);
    }
  };

  useEffect(() => {
    void fetchArtists();
  }, []);

  useEffect(() => {
    if (activeTab === "platforms") {
      void fetchPlatforms();
    }
  }, [activeTab]);

  const handleTabChange = (value: string) => {
    const nextTab: CatalogueTab =
      value === "platforms" ? "platforms" : "artists";
    if (nextTab === activeTab) return;

    if (nextTab === "platforms") {
      setPlatformsLoading(true);
      setPlatformsError(false);
    }

    const nextParams = new URLSearchParams(searchParams);
    if (nextTab === "platforms") {
      nextParams.set("tab", "platforms");
    } else {
      nextParams.delete("tab");
    }
    setSearchParams(nextParams);
  };

  return (
    <SidebarProvider>
      <div className="flex h-screen w-full min-w-0 flex-col bg-background">
        <MobileHeader />
        <div className="flex flex-1 overflow-hidden">
          <AppSidebar />
          <SidebarInset className="flex flex-1 flex-col">
            <ScrollArea className="h-full w-full [&_[data-radix-scroll-area-viewport]>div]:!block [&_[data-radix-scroll-area-viewport]>div]:!w-full">
              <main
                className={cn(
                  "w-full space-y-8 p-4 sm:p-6 lg:p-8",
                  "pb-24 md:pb-8",
                )}
              >
                <hr className="h-10 border-transparent md:hidden" />
                <Tabs
                  value={activeTab}
                  onValueChange={handleTabChange}
                  className="w-full"
                >
                  <div className="mb-6 flex flex-col items-start gap-4">
                    <h1 className="font-headline text-3xl font-bold tracking-tight">
                      {activeTab === "platforms" ? "Platforms" : "Artists"}
                    </h1>
                    <TabsList aria-label="Browse by">
                      <TabsTrigger value="artists">Artists</TabsTrigger>
                      <TabsTrigger value="platforms">Platforms</TabsTrigger>
                    </TabsList>
                  </div>

                  <TabsContent value="artists" className="mt-0">
                    {isLoading ? (
                      <CatalogueGridSkeleton count={12} />
                    ) : error ? (
                      <CatalogueErrorState
                        onRetry={() => void fetchArtists()}
                      />
                    ) : artists.length > 0 ? (
                      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                        {artists.map((artist) => {
                          const row = artistRows.find(
                            (item) => item?.name === artist,
                          );
                          return (
                            <CatalogueCard
                              key={artist}
                              to={`/artists/${encodeURIComponent(artist)}`}
                              name={artist}
                              imageUrl={row?.image_url}
                              icon={Mic}
                              podcastCount={row?.podcast_count}
                            />
                          );
                        })}
                      </div>
                    ) : (
                      <div className="flex h-48 items-center justify-center rounded-md border border-dashed">
                        <p className="text-muted-foreground">
                          No artists available.
                        </p>
                      </div>
                    )}
                  </TabsContent>

                  <TabsContent value="platforms" className="mt-0">
                    {platformsLoading ? (
                      <div
                        className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6"
                        aria-busy="true"
                        aria-label="Loading platforms"
                      >
                        {Array.from({ length: 12 }).map((_, index) => (
                          <Card
                            key={index}
                            className="flex h-full min-h-[8.5rem] flex-col items-center justify-center gap-3 bg-card p-4"
                            aria-hidden="true"
                          >
                            <Skeleton className="h-12 w-12 rounded-full" />
                            <div className="flex w-full flex-col items-center gap-2">
                              <Skeleton className="h-4 w-3/4" />
                              <Skeleton className="h-3 w-1/2" />
                            </div>
                          </Card>
                        ))}
                      </div>
                    ) : platformsError ? (
                      <CatalogueErrorState
                        title="Could not load platforms"
                        onRetry={() => void fetchPlatforms()}
                      />
                    ) : platforms.length > 0 ? (
                      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                        {platforms.map((platform) => (
                          <CatalogueCard
                            key={platform.uuid}
                            to={`/platforms/${encodeURIComponent(platform.name)}`}
                            name={platform.name}
                            imageUrl={platform.image_url}
                            icon={Radio}
                            podcastCount={platform.podcast_count}
                          />
                        ))}
                      </div>
                    ) : (
                      <div className="flex h-48 items-center justify-center rounded-md border border-dashed">
                        <p className="text-muted-foreground">
                          No platforms available.
                        </p>
                      </div>
                    )}
                  </TabsContent>
                </Tabs>
                <hr className="h-10 border-transparent md:hidden" />
              </main>
            </ScrollArea>
          </SidebarInset>
        </div>
        <AnimatePresence>
          <Player />
        </AnimatePresence>
        {!isExpanded && <BottomNavBar />}
      </div>
    </SidebarProvider>
  );
};

export default ArtistsPage;
