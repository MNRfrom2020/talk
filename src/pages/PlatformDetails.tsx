import { AnimatePresence } from "framer-motion";
import BottomNavBar from "@/components/layout/BottomNavBar";
import Player from "@/components/layout/Player";
import AppSidebar from "@/components/layout/AppSidebar";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import MobileHeader from "@/components/layout/MobileHeader";
import ResumePlayButton from "@/components/player/ResumePlayButton";
import PlatformHeader from "@/components/platforms/PlatformHeader";
import HomeTab from "@/components/platforms/HomeTab";
import AudioTab from "@/components/platforms/AudioTab";
import PlaylistTab from "@/components/platforms/PlaylistTab";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useParams, useSearchParams } from "react-router-dom";
import { useEffect, useState } from "react";
import { usePlayer } from "@/context/PlayerContext";
import { apiClient } from "@/lib/api-client";
import type { Platform } from "@/lib/types";
import { Skeleton } from "@/components/ui/skeleton";

type PlatformFetchError = "not_found" | "failed" | null;

type PlatformTab = "home" | "audio" | "playlist";

function parseTab(raw: string | null): PlatformTab {
  return raw === "audio" || raw === "playlist" ? raw : "home";
}

const PlatformDetailsPage = () => {
  const { isExpanded, play } = usePlayer();
  const { platformName: encodedPlatformName } = useParams();
  const platformName = decodeURIComponent(encodedPlatformName || "");

  const [searchParams, setSearchParams] = useSearchParams();
  const tab = parseTab(searchParams.get("tab"));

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

  // The active tab lives in ?tab= so a refresh, a deep link, or the back
  // button all land on the same section.
  const selectTab = (next: string) => {
    const params = new URLSearchParams(searchParams);
    if (next === "home") {
      params.delete("tab");
    } else {
      params.set("tab", next);
    }
    setSearchParams(params);
  };

  const podcasts = platform?.podcasts ?? [];

  return (
    <SidebarProvider>
      <div className="flex h-screen w-full min-w-0 flex-col bg-background">
        <MobileHeader />
        <div className="flex flex-1 overflow-hidden">
          <AppSidebar />
          <SidebarInset className="flex flex-1 flex-col">
            {/*
              Native overflow, not ScrollArea: Radix wraps its content in a
              `display: table` box that sizes to its content, which breaks the
              horizontal rows and their `<` `>` carousel arrows.
            */}
            <div className="page-scroll h-full min-h-0 min-w-0 overflow-x-hidden overflow-y-auto">
              <main className="p-4 sm:p-6 lg:p-8 pb-20 md:pb-8">
                {/* Clears the fixed MobileHeader, which is hidden from md up. */}
                <hr className="h-20 border-transparent md:hidden" />
                {isLoading ? (
                  <>
                    <div className="mb-8 flex flex-col gap-5 sm:flex-row sm:items-center">
                      <Skeleton
                        className="h-20 w-20 shrink-0 rounded-lg sm:h-28 sm:w-28"
                      />
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <div className="h-8 w-56 sm:w-72" />
                        <div className="mt-1 h-4 w-full max-w-sm" />
                        <div className="mt-1 h-3 w-24" />
                      </div>
                    </div>
                    <div className="flex w-full gap-1">
                      <Skeleton className="h-9 w-20 rounded-md" />
                      <Skeleton className="h-9 w-16 rounded-md" />
                      <Skeleton className="h-9 w-12 rounded-md" />
                    </div>
                  </>
                ) : error ? (
                  <div>
                    <h2 className="text-xl font-semibold tracking-tight">
                      {error === "not_found"
                        ? "Platform not found"
                        : "Could not load the platform"}
                    </h2>
                    {error === "not_found"
                      ? "This platform may have been removed or is not available yet."
                      : undefined}
                  </div>
                ) : platform ? (
                  <>
                    <PlatformHeader
                      entity={platform}
                      onPlayAll={() => {
                        if (podcasts.length > 0) {
                          play(podcasts[0].id, podcasts, { expand: true });
                        }
                      }}
                    />
                    <Tabs value={tab} onValueChange={selectTab} className="w-full">
                      <TabsList>
                        <TabsTrigger value="home">Home</TabsTrigger>
                        <TabsTrigger value="audio">Audio</TabsTrigger>
                        <TabsTrigger value="playlist">Playlist</TabsTrigger>
                      </TabsList>
                      <TabsContent className="mt-10" value="home">
                        <HomeTab kind="platform" name={platformName} />
                      </TabsContent>
                      <TabsContent className="mt-8" value="audio">
                        <AudioTab kind="platform" name={platformName} />
                      </TabsContent>
                      <TabsContent className="mt-8" value="playlist">
                        <PlaylistTab kind="platform" name={platformName} />
                      </TabsContent>
                    </Tabs>
                  </>
                ) : null}
              </main>
            </div>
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
