

import { useState } from "react";
import { AnimatePresence } from "framer-motion";
import BottomNavBar from "@/components/layout/BottomNavBar";
import Player from "@/components/layout/Player";
import AppSidebar from "@/components/layout/AppSidebar";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import MobileHeader from "@/components/layout/MobileHeader";
import { cn } from "@/lib/utils";
import { usePlayer } from "@/context/PlayerContext";
import DownloadedList from "@/components/podcasts/DownloadedList";
import DownloadedPlaylistSection from "@/components/playlists/DownloadedPlaylistSection";
import { StorageSummary } from "@/components/storage/StorageSummary";
import { StorageManager } from "@/components/storage/StorageManager";
import { useStorageManager } from "@/hooks/use-storage-manager";
import { useToast } from "@/hooks/use-toast";
import { useSearchParams } from "react-router-dom";
import { Skeleton } from "@/components/ui/skeleton";
import HorizontalSectionSkeleton from "@/components/skeletons/HorizontalSectionSkeleton";
import PodcastGridSkeleton from "@/components/skeletons/PodcastGridSkeleton";

export default function DownloadsPage() {
  const { isExpanded } = usePlayer();
  const [searchParams] = useSearchParams();
  // A download that runs out of room links straight here with ?tab=storage, so
  // arriving with that parameter must land on the tab that explains why.
  const [tab, setTab] = useState(searchParams.get("tab") === "storage" ? "storage" : "files");

  // The summary bar on the files tab and the table on the storage tab read the
  // same records, so the hook lives here and is passed down. Two instances
  // would mean two reads of every blob and two subscriptions to the same
  // change events.
  const storage = useStorageManager();
  const { totals, quota, loading } = storage;
  const { toast } = useToast();
  const [requesting, setRequesting] = useState(false);

  const onRequestPersistence = async () => {
    setRequesting(true);
    try {
      const result = await storage.askForPersistence();
      toast({
        title: result === "granted" ? "সুরক্ষিত স্টোরেজ চালু হয়েছে" : "চালু করা যায়নি",
        description:
          result === "granted"
            ? "জায়গা কমলেও ব্রাউজার আপনার ডাউনলোড মুছবে না।"
            : "ব্রাউজার অনুমতি দেয়নি। ফাইল মুছে জায়গা ফাঁকা করা যাবে।",
      });
    } finally {
      setRequesting(false);
    }
  };

  if (loading) {
    return (
      <SidebarProvider>
        <div className="flex h-screen w-full min-w-0 flex-col bg-background">
          <MobileHeader />
          <div className="flex flex-1 overflow-hidden">
            <AppSidebar />
            <SidebarInset className="flex flex-1 flex-col">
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
                        Downloads
                      </h1>
                    </div>

                    <Tabs value={tab} onValueChange={setTab}>
                      <TabsList>
                        <TabsTrigger value="files">ফাইল</TabsTrigger>
                        <TabsTrigger value="storage">স্টোরেজ</TabsTrigger>
                      </TabsList>

                      <TabsContent value="files" className="space-y-8">
                        <Skeleton className="h-12 w-full rounded-lg" />
                        <HorizontalSectionSkeleton title="Downloaded Playlists" kind="playlist" />
                        <PodcastGridSkeleton count={12} />
                      </TabsContent>

                      <TabsContent value="storage">
                        <Skeleton className="h-56 w-full rounded-xl" />
                      </TabsContent>
                    </Tabs>
                  </div>
                </main>
              </div>
            </SidebarInset>
          </div>
          <AnimatePresence>
            <Player />
          </AnimatePresence>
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
              horizontal row past the viewport and leaves it nothing of its own
              to scroll. A native scroller is also what the grid's
              IntersectionObserver wants underneath it.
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
                      Downloads
                    </h1>
                  </div>

                  <Tabs value={tab} onValueChange={setTab}>
                    <TabsList>
                      <TabsTrigger value="files">ফাইল</TabsTrigger>
                      <TabsTrigger value="storage">স্টোরেজ</TabsTrigger>
                    </TabsList>

                    <TabsContent value="files" className="space-y-8">
                      <StorageSummary
                        totals={totals}
                        quota={quota}
                        onManageClick={() => setTab("storage")}
                        onRequestPersistence={onRequestPersistence}
                        requesting={requesting}
                      />
                      <DownloadedPlaylistSection layout="row" />
                      <DownloadedList layout="infinite" pageSize={20} />
                    </TabsContent>

                    <TabsContent value="storage">
                      <StorageManager
                        manager={storage}
                        onRequestPersistence={onRequestPersistence}
                        requesting={requesting}
                      />
                    </TabsContent>
                  </Tabs>
                </div>
              </main>
            </div>
          </SidebarInset>
        </div>
        <AnimatePresence>
          <Player />
        </AnimatePresence>
        {!isExpanded && <BottomNavBar />}
      </div>
    </SidebarProvider>
  );
}
