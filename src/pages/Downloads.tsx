

import { useState } from "react";
import { AnimatePresence } from "framer-motion";
import BottomNavBar from "@/components/layout/BottomNavBar";
import Player from "@/components/layout/Player";
import AppSidebar from "@/components/layout/AppSidebar";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import MobileHeader from "@/components/layout/MobileHeader";
import { cn } from "@/lib/utils";
import { usePlayer } from "@/context/PlayerContext";
import DownloadedList from "@/components/podcasts/DownloadedList";
import DownloadedPlaylistSection from "@/components/playlists/DownloadedPlaylistSection";
import { StorageSummary } from "@/components/storage/StorageSummary";
import { StorageManager } from "@/components/storage/StorageManager";
import { useStorageManager } from "@/hooks/use-storage-manager";
import { useSearchParams } from "react-router-dom";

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
  const { totals, quota } = storage;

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
                      <StorageSummary totals={totals} quota={quota} onManageClick={() => setTab("storage")} />
                      <DownloadedPlaylistSection />
                      <DownloadedList />
                    </TabsContent>

                    <TabsContent value="storage">
                      <StorageManager manager={storage} />
                    </TabsContent>
                  </Tabs>
                </div>
                <hr className="h-20 border-transparent md:hidden" />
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
}
