import { Suspense, lazy, type ReactNode } from "react";
import { Routes, Route, Link } from "react-router-dom";
import { Toaster } from "@/components/ui/toaster";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import InstallPrompt from "@/components/pwa/InstallPrompt";
import PlayerAnnouncer from "@/components/player/PlayerAnnouncer";
import { PodcastProvider } from "@/context/PodcastContext";
import { PlayerProvider, usePlayer } from "@/context/PlayerContext";
import { PlaylistProvider } from "@/context/PlaylistContext";
import { UserProvider } from "@/context/UserContext";

// Home is eager because it is the landing page. Everything else is split so
// a visitor only downloads what they actually open — the admin panel and the
// chart library alone were ~370 KB that every visitor was paying for.
import Home from "@/pages/Home";

const Login = lazy(() => import("@/pages/Login"));
const Library = lazy(() => import("@/pages/Library"));
const Profile = lazy(() => import("@/pages/Profile"));
const Downloads = lazy(() => import("@/pages/Downloads"));
const Artists = lazy(() => import("@/pages/Artists"));
const ArtistDetails = lazy(() => import("@/pages/ArtistDetails"));
const PlatformDetails = lazy(() => import("@/pages/PlatformDetails"));
const Categories = lazy(() => import("@/pages/Categories"));
const CategoryDetails = lazy(() => import("@/pages/CategoryDetails"));
const PlaylistDetails = lazy(() => import("@/pages/PlaylistDetails"));
const PodcastDetails = lazy(() => import("@/pages/PodcastDetails"));
const AuthCallback = lazy(() => import("@/pages/AuthCallback"));
const AdminApp = lazy(() => import("@/admin/App"));
import OfflineRedirect from "@/components/layout/OfflineRedirect";
import { useIsMobile } from "@/hooks/use-mobile";

const RouteFallback = () => (
  <div className="flex min-h-[40vh] items-center justify-center">
    <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
  </div>
);

/**
 * Keeps a crash in one page from taking down the whole app — the player,
 * sidebar and navigation survive, and only the broken page is replaced.
 */
/**
 * Page shell.
 *
 * The player is fixed to the bottom of the window, so a page that ends exactly
 * at the viewport would have its last row hidden behind it. The padding is only
 * applied while something is playing, so a page with no player keeps the full
 * height.
 */
const RoutePage = ({ children }: { children: ReactNode }) => {
  const { currentTrack } = usePlayer();
  const isMobile = useIsMobile();

  return (
    <ErrorBoundary>
      <div
        className={currentTrack ? "pb-24" : undefined}
        // Only when nothing is playing does the bottom navigation need clearing,
        // and it is taller than a plain 64px on a notched phone. Mobile-only
        // (the bar itself is md:hidden): useIsMobile rather than a responsive
        // class, because the rule applies only while there is no player.
        style={!currentTrack && isMobile ? { paddingBottom: "var(--bottom-nav-height)" } : undefined}
      >
        <Suspense fallback={<RouteFallback />}>{children}</Suspense>
      </div>
    </ErrorBoundary>
  );
};

const NotFound = () => (
  <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
    <h1 className="font-headline text-3xl font-bold tracking-tight">৪০৪</h1>
    <p className="text-sm text-muted-foreground">এই পেজটি খুঁজে পাওয়া যায়নি।</p>
    <Link
      to="/"
      className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
    >
      হোমে ফিরে যান
    </Link>
  </main>
);

export default function App() {
  return (
    <UserProvider>
        <PodcastProvider>
          <PlaylistProvider>
            <PlayerProvider>
              <OfflineRedirect />
              <Routes>
                <Route path="/" element={<RoutePage><Home /></RoutePage>} />
                <Route path="/login" element={<RoutePage><Login /></RoutePage>} />
                <Route path="/library" element={<RoutePage><Library /></RoutePage>} />
                <Route path="/profile" element={<RoutePage><Profile /></RoutePage>} />
                <Route path="/downloads" element={<RoutePage><Downloads /></RoutePage>} />
                <Route path="/artists" element={<RoutePage><Artists /></RoutePage>} />
                <Route path="/artists/:artistName" element={<RoutePage><ArtistDetails /></RoutePage>} />
                <Route path="/platforms/:platformName" element={<RoutePage><PlatformDetails /></RoutePage>} />
                <Route path="/categories" element={<RoutePage><Categories /></RoutePage>} />
                <Route path="/categories/:categoryName" element={<RoutePage><CategoryDetails /></RoutePage>} />
                <Route path="/playlists/:playlistId" element={<RoutePage><PlaylistDetails /></RoutePage>} />
                <Route path="/podcasts/:podcastId" element={<RoutePage><PodcastDetails /></RoutePage>} />
                <Route path="/auth/callback" element={<RoutePage><AuthCallback /></RoutePage>} />
                <Route path="/antro/admin/*" element={<RoutePage><AdminApp /></RoutePage>} />
                {/* Without this an unknown URL rendered a blank screen. */}
                <Route path="*" element={<NotFound />} />
              </Routes>
              <Toaster />
              <PlayerAnnouncer />
              <InstallPrompt />
            </PlayerProvider>
          </PlaylistProvider>
        </PodcastProvider>
      </UserProvider>
  );
}
