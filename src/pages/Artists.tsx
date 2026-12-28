import { Link, useSearchParams } from "react-router-dom";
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
import TileGridSkeleton from "@/components/skeletons/TileGridSkeleton";
import CatalogueErrorState from "@/components/CatalogueErrorState";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import PlatformAvatar from "@/components/platforms/PlatformAvatar";
import type { Platform } from "@/lib/types";

type CatalogueTab = "artists" | "platforms";

const tabTriggerClassName =
  "rounded-md px-4 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-[#171717] hover:text-neutral-200 data-[state=active]:bg-[#146321] data-[state=active]:text-[#4AD94C] data-[state=active]:shadow-none";

const ArtistsPage = () => {
  const { isExpanded } = usePlayer();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab: CatalogueTab =
    searchParams.get("tab") === "platforms" ? "platforms" : "artists";

  const [artists, setArtists] = useState<string[]>([]);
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
      <div className="flex h-screen flex-col bg-background">
        <MobileHeader />
        <div className="flex flex-1 overflow-hidden">
          <AppSidebar />
          <SidebarInset className="flex flex-1 flex-col">
            <ScrollArea className="h-full">
              <main
                className={cn(
                  "space-y-8 p-4 sm:p-6 lg:p-8",
                  "pb-24 md:pb-8",
                )}
              >
                <hr className="h-10 border-transparent md:hidden" />
                <Tabs
                  value={activeTab}
                  onValueChange={handleTabChange}
                  className="w-full"
                >
                  <div className="mb-6 flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <h1 className="font-headline text-3xl font-bold tracking-tight">
                      {activeTab === "platforms" ? "Platforms" : "Artists"}
                    </h1>
                    <TabsList
                      aria-label="Browse by"
                      className="inline-flex h-auto items-center justify-start gap-1 rounded-lg border border-[#146321]/70 bg-[#0F0F0F] p-1 text-muted-foreground"
                    >
                      <TabsTrigger
                        value="artists"
                        className={tabTriggerClassName}
                      >
                        Artists
                      </TabsTrigger>
                      <TabsTrigger
                        value="platforms"
                        className={tabTriggerClassName}
                      >
                        Platforms
                      </TabsTrigger>
                    </TabsList>
                  </div>

                  <TabsContent value="artists" className="mt-0">
                    {isLoading ? (
                      <TileGridSkeleton count={12} className="gap-4" />
                    ) : error ? (
                      <CatalogueErrorState
                        onRetry={() => void fetchArtists()}
                      />
                    ) : artists.length > 0 ? (
                      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                        {artists.map((artist) => (
                          <Link
                            to={`/artists/${encodeURIComponent(artist)}`}
                            key={artist}
                          >
                            <Card className="grid h-full min-h-24 place-items-center bg-secondary p-4 text-center font-semibold text-secondary-foreground transition-colors hover:bg-primary hover:text-primary-foreground">
                              {artist}
                            </Card>
                          </Link>
                        ))}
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
                          <Link
                            to={`/platforms/${encodeURIComponent(platform.name)}`}
                            key={platform.uuid}
                            className="h-full"
                          >
                            <Card className="flex h-full min-h-[8.5rem] flex-col items-center justify-center gap-3 bg-secondary p-4 text-center text-secondary-foreground transition-colors hover:bg-primary hover:text-primary-foreground">
                              <PlatformAvatar
                                src={platform.image_url}
                                className="h-12 w-12"
                              />
                              <div className="min-w-0">
                                <div className="line-clamp-2 font-semibold">
                                  {platform.name}
                                </div>
                                {typeof platform.podcast_count ===
                                "number" ? (
                                  <div className="mt-0.5 text-xs opacity-80">
                                    {platform.podcast_count}{" "}
                                    {platform.podcast_count === 1
                                      ? "podcast"
                                      : "podcasts"}
                                  </div>
                                ) : null}
                              </div>
                            </Card>
                          </Link>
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
