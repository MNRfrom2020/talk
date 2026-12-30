


import { AnimatePresence } from "framer-motion";
import BottomNavBar from "@/components/layout/BottomNavBar";
import Player from "@/components/layout/Player";
import PodcastLibrary from "@/components/podcasts/PodcastLibrary";
import AppSidebar from "@/components/layout/AppSidebar";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import MobileHeader from "@/components/layout/MobileHeader";
import { usePlayer } from "@/context/PlayerContext";
import ResumePlayButton from "@/components/player/ResumePlayButton";

export default function Home() {
  const { isExpanded } = usePlayer();
  return (
    <SidebarProvider>
      <div className="flex h-screen w-full min-w-0 flex-col bg-background">
        <MobileHeader />
        <div className="flex flex-1 overflow-hidden">
          <AppSidebar />
          <SidebarInset className="flex flex-1 flex-col">
            {/*
              Native overflow, not ScrollArea. Radix wraps its content in a
              `display: table` box, and a table sizes to its content instead of
              to the space available — so every row here was widened to its full
              content, had nothing of its own to scroll, and dragging sideways
              moved all of them together through the one shared viewport.

              `overflow-x-hidden` is explicit because an axis that is not
              `visible` forces the other to compute to `auto`, which would let a
              stray wide child scroll the whole page.
            */}
            <div className="page-scroll h-full min-h-0 min-w-0 overflow-x-hidden overflow-y-auto">
              <PodcastLibrary showTitle={false} />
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
