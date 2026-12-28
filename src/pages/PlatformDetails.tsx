import { AnimatePresence } from "framer-motion";
import AppSidebar from "@/components/layout/AppSidebar";
import BottomNavBar from "@/components/layout/BottomNavBar";
import Player from "@/components/layout/Player";
import PodcastCard from "@/components/podcasts/PodcastCard";
import PlatformAvatar from "@/components/platforms/PlatformAvatar";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { ScrollArea } from "@/components/ui/scroll-area";
import MobileHeader from "@/components/layout/MobileHeader";
import { cn } from "@/lib/utils";
import { Link, useParams } from "react-router-dom";
import { useEffect, useState } from "react";
import { ArrowLeft, Play } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { usePlayer } from "@/context/PlayerContext";
import CatalogueErrorState from "@/components/CatalogueErrorState";
import PodcastGridSkeleton from "@/components/skeletons/PodcastGridSkeleton";
import ResumePlayButton from "@/components/player/ResumePlayButton";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { Platform } from "@/lib/types";

type PlatformFetchError = "not_found" | "failed" | null;

const PlatformDetailsPage = () => {
  const { platformName: encodedPlatformName } = useParams();
  const platformName = decodeURIComponent(encodedPlatformName || "");
  const { isExpanded, play } = usePlayer();

  const [platform, setPlatform] = useState<Platform | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<PlatformFetchError>(null);

  const fetchPlatform = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await apiClient.get("platforms.php", { action: "list" });
      const platforms = Array.isArray(data) ? (data as Platform[]) : [];
      const normalizedParam = platformName.trim().toLowerCase();
      const matchedPlatform = normalizedParam
        ? platforms.find(
            (item) => item.name.trim().toLowerCase() === normalizedParam,
          ) ??
          platforms.find(
            (item) => item.uuid.trim().toLowerCase() === normalizedParam,
          ) ??
          null
        : null;

      setPlatform(matchedPlatform);
      if (!matchedPlatform) {
        setError("not_found");
      }
    } catch (err) {
      console.error("Error fetching platform:", err);
      setError("failed");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void fetchPlatform();
  }, [platformName]);

  const podcasts = platform?.podcasts ?? [];
  const description = platform?.description?.trim() ?? "";

  const handlePlayAll = () => {
    if (podcasts.length > 0) {
      play(podcasts[0].id, podcasts, { expand: true });
    }
  };

  return (
    <SidebarProvider>
      <div className="flex h-screen flex-col bg-background">
        <MobileHeader />
        <div className="flex flex-1 overflow-hidden">
          <AppSidebar />
          <SidebarInset className="flex flex-1 flex-col">
            <ScrollArea className="h-full">
              <main className={cn("p-4 sm:p-6 lg:p-8", "pb-24 md:pb-8")}>
                <hr className="h-20 border-transparent md:hidden" />
                <Link
                  to="/artists?tab=platforms"
                  className="mb-6 inline-flex items-center gap-2 text-sm font-medium text-muted-foreground transition-colors hover:text-primary"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  Back to Platforms
                </Link>

                {isLoading ? (
                  <>
                    <div className="mb-8 flex flex-col gap-5 sm:flex-row sm:items-center">
                      <Skeleton className="h-24 w-24 shrink-0 rounded-full sm:h-28 sm:w-28" />
                      <div className="w-full max-w-xl space-y-3">
                        <Skeleton className="h-8 w-2/3" />
                        <Skeleton className="h-4 w-full" />
                        <Skeleton className="h-4 w-4/5" />
                        <Skeleton className="h-3 w-24" />
                      </div>
                    </div>
                    <PodcastGridSkeleton count={12} />
                  </>
                ) : error ? (
                  <CatalogueErrorState
                    title={
                      error === "not_found"
                        ? "Platform not found"
                        : "Could not load the platform"
                    }
                    message={
                      error === "not_found"
                        ? "This platform may have been removed or is not available yet."
                        : undefined
                    }
                    onRetry={() => void fetchPlatform()}
                  />
                ) : platform ? (
                  <>
                    <div className="mb-8 flex flex-col gap-5 sm:flex-row sm:items-center">
                      <PlatformAvatar
                        src={platform.image_url}
                        className="h-24 w-24 sm:h-28 sm:w-28"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-3">
                          <h1 className="font-headline text-3xl font-bold tracking-tight">
                            {platform.name}
                          </h1>
                          {podcasts.length > 0 && (
                            <Button
                              onClick={handlePlayAll}
                              size="sm"
                              className="rounded-full"
                            >
                              <Play className="mr-2 h-4 w-4 fill-current" />
                              Play all
                            </Button>
                          )}
                        </div>
                        {description ? (
                          <p className="mt-2 max-w-2xl whitespace-pre-line text-sm text-muted-foreground sm:text-base">
                            {description}
                          </p>
                        ) : null}
                        <p className="mt-2 text-sm text-muted-foreground">
                          {podcasts.length}{" "}
                          {podcasts.length === 1 ? "podcast" : "podcasts"}
                        </p>
                      </div>
                    </div>

                    <h2 className="mb-4 text-xl font-semibold tracking-tight">
                      Podcasts
                    </h2>

                    {podcasts.length > 0 ? (
                      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                        {podcasts.map((podcast, index) => (
                          <PodcastCard
                            key={podcast.id}
                            podcast={podcast}
                            playlist={podcasts}
                            priority={index === 0}
                          />
                        ))}
                      </div>
                    ) : (
                      <div className="flex h-48 items-center justify-center rounded-md border border-dashed">
                        <p className="text-muted-foreground">
                          No podcasts found for this platform.
                        </p>
                      </div>
                    )}
                  </>
                ) : null}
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
    </SidebarProvider>
  );
};

export default PlatformDetailsPage;
