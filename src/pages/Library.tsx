


import { AnimatePresence } from "framer-motion";
import BottomNavBar from "@/components/layout/BottomNavBar";
import Player from "@/components/layout/Player";
import AppSidebar from "@/components/layout/AppSidebar";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import HistoryList from "@/components/podcasts/HistoryList";
import MobileHeader from "@/components/layout/MobileHeader";
import { CreatePlaylistDialog } from "@/components/playlists/CreatePlaylistDialog";
import { Button } from "@/components/ui/button";
import { Plus } from "lucide-react";
import PlaylistList from "@/components/playlists/PlaylistList";
import PredefinedPlaylistSection from "@/components/playlists/PredefinedPlaylistSection";
import { cn } from "@/lib/utils";
import { usePlayer } from "@/context/PlayerContext";
import { usePlaylist } from "@/context/PlaylistContext";
import DownloadedList from "@/components/podcasts/DownloadedList";
import DownloadedPlaylistSection from "@/components/playlists/DownloadedPlaylistSection";
import ResumePlayButton from "@/components/player/ResumePlayButton";
import HorizontalSectionSkeleton from "@/components/skeletons/HorizontalSectionSkeleton";
import PlaylistCardSkeleton from "@/components/skeletons/PlaylistCardSkeleton";

export default function LibraryPage() {
  const { isExpanded } = usePlayer();
  const { isLoading: playlistLoading } = usePlaylist();

  if (playlistLoading) {
    return (
      <SidebarProvider>
        <div className="flex h-screen w-full min-w-0 flex-col bg-background">
          <MobileHeader />
          <div className="flex flex-1 overflow-hidden">
            <AppSidebar />
            <div className="page-scroll h-full min-h-0 min-w-0 overflow-x-hidden overflow-y-auto">
              <main
                className={cn(
                  "p-4 sm:p-6 lg:p-8",
                  "pb-24 md:pb-8",
                )}
              >
                <hr className="h-20 border-transparent md:hidden" />
                <div className="space-y-8">
                  <div className="flex items-center justify-between">
                    <h1 className="font-headline text-3xl font-bold tracking-tight">
                      Your Library
                    </h1>
                    <CreatePlaylistDialog>
                      <Button>
                        <Plus className="mr-2 h-4 w-4" /> New Playlist
                      </Button>
                    </CreatePlaylistDialog>
                  </div>

                  <HorizontalSectionSkeleton title="Recently Played" kind="podcast" />
                  <HorizontalSectionSkeleton title="Downloads" kind="podcast" />
                  <HorizontalSectionSkeleton title="Downloaded Playlists" kind="playlist" />
                  <HorizontalSectionSkeleton title="Predefined Playlists" kind="playlist" />

                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                    <PlaylistCardSkeleton />
                    <PlaylistCardSkeleton />
                    <PlaylistCardSkeleton />
                    <PlaylistCardSkeleton />
                    <PlaylistCardSkeleton />
                    <PlaylistCardSkeleton />
                  </div>
                </div>
              </main>
            </div>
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
      <div className="flex h-screen w-full min-w-0 flex-col bg-background">
        <MobileHeader />
        <div className="flex flex-1 overflow-hidden">
          <AppSidebar />
          <SidebarInset className="flex flex-1 flex-col">
            {/*
              Native overflow, not ScrollArea: Radix wraps its content in a
              `display: table` box that sizes to its content, which widens the
              horizontal rows past the viewport and leaves them nothing of
              their own to scroll.
            */}
            <div className="page-scroll h-full min-h-0 min-w-0 overflow-x-hidden overflow-y-auto">
              <main
                className={cn(
                  "p-4 sm:p-6 lg:p-8",
                  "pb-24 md:pb-8",
                )}
              >
                <hr className="h-20 border-transparent md:hidden" />
                <div className="space-y-8">
                  <div className="flex items-center justify-between">
                    <h1 className="font-headline text-3xl font-bold tracking-tight">
                      Your Library
                    </h1>
                    <CreatePlaylistDialog>
                      <Button>
                        <Plus className="mr-2 h-4 w-4" /> New Playlist
                      </Button>
                    </CreatePlaylistDialog>
                  </div>

                  {/* 1. Recently Played */}
                  <HistoryList layout="row" />

                  {/* 2. Your Downloads */}
                  <DownloadedList layout="row" />

                  {/* 3. Downloaded Playlists */}
                  <DownloadedPlaylistSection layout="row" />

                  {/* 4. Saved Playlists (Predefined/Favorites) */}
                  <PredefinedPlaylistSection layout="row" />

                  {/* 5. Your Playlists (User-created) */}
                  <PlaylistList />
                </div>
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
}
