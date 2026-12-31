


import * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { AnimatePresence } from "framer-motion";
import { Camera, Clapperboard, Download, Mic, Upload, User, ExternalLink, Edit3, TrendingUp } from "lucide-react";

import { useForm } from "react-hook-form";
import { z } from "zod";
import { useNavigate } from "react-router-dom";
import { exportBackup, importBackup, type ImportMode } from "@/lib/user-data-backup";


import AppSidebar from "@/components/layout/AppSidebar";
import BottomNavBar from "@/components/layout/BottomNavBar";
import Player from "@/components/layout/Player";
import PodcastCard from "@/components/podcasts/PodcastCard";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { usePlayer } from "@/context/PlayerContext";
import { useUser } from "@/context/UserContext";
import { useToast } from "@/hooks/use-toast";
import MobileHeader from "@/components/layout/MobileHeader";
import { cn } from "@/lib/utils";
import type { Podcast } from "@/lib/types";
import ListeningChart from "@/components/podcasts/ListeningChart";
import { usePlaylist } from "@/context/PlaylistContext";
import { usePodcast } from "@/context/PodcastContext";
import { useEffect } from "react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import RoleBadge from "@/components/RoleBadge";
import GoogleDriveBackupCard from "@/components/profile/GoogleDriveBackupCard";

const guestFormSchema = z.object({
  name: z.string().min(2, { message: "Name must be at least 2 characters." }),
  avatar: z.string().nullable(),
});


const StatCard = ({
  title,
  value,
  icon,
}: {
  title: string;
  value: string | number;
  icon: React.ReactNode;
}) => (
  <Card className="p-3.5 sm:p-5">
    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
      <CardTitle className="text-sm font-medium">{title}</CardTitle>
      {icon}
    </CardHeader>
    <CardContent>
      <div className="text-2xl font-bold">{value}</div>
    </CardContent>
  </Card>
);

export default function ProfilePage() {
  const { user, updateUser, logout, loading: userLoading } = useUser();
  const { isExpanded, history, loadListeningHistory, pause } = usePlayer();
  const { podcasts, fetchPodcasts } = usePodcast();
  const { getPodcastsForPlaylist, FAVORITES_PLAYLIST_ID } = usePlaylist();
  const [avatarPreview, setAvatarPreview] = React.useState<string | null>(
    user.avatar,
  );
  const importFileInputRef = React.useRef<HTMLInputElement>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const { toast } = useToast();
  const navigate = useNavigate();
  const [importMode, setImportMode] = React.useState<ImportMode>("merge");

  // 🎯 Load listening history only when Profile page mounts (on-demand)
  useEffect(() => {
    loadListeningHistory();
  }, []);


  const form = useForm<any>({
    resolver: zodResolver(guestFormSchema) as any,
    defaultValues: { name: user.name, avatar: user.avatar },
  });

  const favoritePodcasts = React.useMemo(() => {
    if (!FAVORITES_PLAYLIST_ID) return [];
    return getPodcastsForPlaylist(FAVORITES_PLAYLIST_ID, podcasts)
  }, [getPodcastsForPlaylist, FAVORITES_PLAYLIST_ID, podcasts]);

  // 🎯 Manage rows display for Favorite Audios
  const [isFavoritesExpanded, setIsFavoritesExpanded] = React.useState(false);
  const [itemsPerRow, setItemsPerRow] = React.useState(2); // Default to mobile (2 cols)

  React.useEffect(() => {
    const handleResize = () => setItemsPerRow(window.innerWidth >= 768 ? 3 : 2);
    handleResize(); // Set initial value
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);
  
  const stats = React.useMemo(() => {
    if (history.length === 0) {
      return { totalPlayed: 0, favoriteArtist: "N/A", favoriteCategory: "N/A" };
    }

    const artistCounts = new Map<string, number>();
    const categoryCounts = new Map<string, number>();

    history.forEach((podcast) => {
      const artists = Array.isArray(podcast.artist) ? podcast.artist : [podcast.artist];
      artists.forEach(artist => {
        if(artist) artistCounts.set(artist, (artistCounts.get(artist) || 0) + 1);
      });

      podcast.categories.forEach((category) => {
        if(category) categoryCounts.set(category, (categoryCounts.get(category) || 0) + 1);
      });
    });

    const favoriteArtist = [...artistCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "N/A";
    const favoriteCategory = [...categoryCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "N/A";

    return {
      totalPlayed: new Set(history.map(p => p.id)).size,
      favoriteArtist,
      favoriteCategory,
    };
  }, [history]);

  React.useEffect(() => {
    form.reset({ name: user.name, avatar: user.avatar });
    setAvatarPreview(user.avatar);
  }, [user, form]);
  
   React.useEffect(() => {
    if (!userLoading && !user.isLoggedIn) {
      navigate("/");
    }
  }, [user, userLoading, navigate]);
  
   const handleAvatarChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = reader.result as string;
        setAvatarPreview(result);
        if (user.isGuest) {
            form.setValue('avatar', result);
        } else {
            form.setValue('image', result);
        }
      };
      reader.readAsDataURL(file);
    }
  };


  async function onSubmit(values: any) {
    try {
      await updateUser({
        name: values.name ?? user.name,
        avatar: avatarPreview,
      });
      toast({
        title: "Profile Updated",
        description: "Your changes have been saved.",
      });
    } catch (error: any) {
         toast({
            variant: "destructive",
            title: "Update Failed",
            description: error.message || "Could not update profile.",
        });
    }
  }

  async function handleLogout() {
    await logout();
    toast({
      title: "Logged Out",
      description: "You have been logged out.",
    });
    navigate('/');
  }

  const handleExport = async () => {
    try {
      const result = await exportBackup({
        name: user.name,
        avatar: user.avatar,
        isGuest: user.isGuest,
        isLoggedIn: user.isLoggedIn,
      });
      if (!result.ok) {
        throw new Error(result.error);
      }

      const url = URL.createObjectURL(result.blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = result.fileName;
      link.click();
      URL.revokeObjectURL(url);

      toast({
        title: "Data Exported",
        description: "Your data has been successfully exported.",
      });
    } catch (error) {
      console.error("Failed to export data", error);
      toast({
        variant: "destructive",
        title: "Export Failed",
        description: error instanceof Error ? error.message : "There was an error while exporting your data.",
      });
    }
  };

  const handleImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    // Replace-all clears targeted collections first, so it needs a confirm
    // step so deleted favourites/playlists do not resurrect by accident.
    if (importMode === "replace") {
      const confirmed = window.confirm(
        "Replace-all will clear your current favourites, playlists, history and listening log before importing. Deleted data cannot be recovered from this device. Continue?",
      );
      if (!confirmed) {
        if (importFileInputRef.current) {
          importFileInputRef.current.value = "";
        }
        return;
      }
    }

    try {
      const result = await importBackup(file, importMode, {
        resolvePodcasts: async (ids) => {
          const data = await fetchPodcasts({
            podcast_ids: ids.join(","),
            limit: ids.length,
            offset: 0,
          });
          const map = new Map<string, Podcast>();
          for (const p of data) {
            map.set(p.id, p);
          }
          return map;
        },
        pausePlayer: pause,
        onReload: () => {
          window.location.reload();
        },
        currentUser: {
          name: user.name,
          avatar: user.avatar,
          isGuest: user.isGuest,
          isLoggedIn: user.isLoggedIn,
        },
        updateUser,
      });

      if (!result.ok) {
        throw new Error(result.error);
      }

      const { summary } = result;
      const parts: string[] = [];
      if (summary.profileApplied) parts.push("profile");
      if (summary.settingsApplied) parts.push("playback rate");
      if (summary.dailySecondsApplied) parts.push("listening log");
      if (summary.restoredCounts.history > 0) {
        parts.push(`${summary.restoredCounts.history} history entries`);
      }
      if (summary.restoredCounts.progress > 0) {
        parts.push(`${summary.restoredCounts.progress} progress entries`);
      }
      if (summary.restoredCounts.playlists > 0) {
        parts.push(`${summary.restoredCounts.playlists} playlists`);
      }
      if (summary.restoredCounts.favoritesEpisodes > 0) {
        parts.push(`${summary.restoredCounts.favoritesEpisodes} favourite episodes`);
      }
      if (summary.restoredCounts.favoritesCollections > 0) {
        parts.push(`${summary.restoredCounts.favoritesCollections} favourite collections`);
      }
      if (summary.skippedHistoryIds.length > 0) {
        parts.push(`${summary.skippedHistoryIds.length} history IDs skipped (not in catalogue)`);
      }
      if (summary.ignoredLegacyKeys.length > 0) {
        parts.push(`ignored legacy keys: ${summary.ignoredLegacyKeys.join(", ")}`);
      }

      toast({
        title: "Import Successful",
        description: parts.length > 0 ? parts.join(" • ") : "Nothing was restored.",
      });
    } catch (error) {
      console.error("Failed to import data", error);
      toast({
        variant: "destructive",
        title: "Import Failed",
        description: error instanceof Error ? error.message : "The selected file is not valid or is corrupted.",
      });
    } finally {
      // Always reset the input so the same file can be re-selected.
      if (importFileInputRef.current) {
        importFileInputRef.current.value = "";
      }
    }
  };
  
  const renderGuestForm = () => (
     <FormField
        control={form.control}
        name="name"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Display Name</FormLabel>
            <FormControl>
              <Input placeholder="Your Name" {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
  );



  if (userLoading || !user.isLoggedIn) {
    return (
      <div className="flex h-screen w-full flex-col bg-background">
        <MobileHeader />
        <div className="flex flex-1 overflow-hidden">
          <AppSidebar />
          <SidebarInset className="flex flex-1 flex-col">
            <ScrollArea className="h-full">
              <main
                className={cn(
                  "p-4 sm:p-6 lg:p-8",
                  "pt-20 md:pt-8",
                  "pb-24 md:pb-8",
                )}
              >
                <div className="mx-auto max-w-2xl space-y-8">
                  {/* Header skeleton */}
                  <div className="flex flex-col items-center space-y-6">
                    <div className="relative">
                      <Skeleton className="h-32 w-32 rounded-full" />
                    </div>
                    <div className="text-center space-y-2">
                      <Skeleton className="h-7 w-32" />
                      <Skeleton className="h-10 w-full max-w-xs rounded-md" />
                    </div>
                  </div>

                  {/* Stats section skeleton */}
                  <div className="space-y-6">
                    <Skeleton className="h-6 w-44" />
                    <div className="w-full grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <Skeleton className="h-24 rounded-xl" />
                      <Skeleton className="h-24 rounded-xl" />
                      <Skeleton className="h-24 rounded-xl" />
                    </div>
                  </div>

                  {/* Weekly Activity card skeleton */}
                  <Skeleton className="h-56 w-full rounded-xl" />

                  {/* Data Management card skeleton */}
                  <Skeleton className="h-44 w-full rounded-xl" />
                </div>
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
    );
  }
  
  return (
    <SidebarProvider>
       <div className="relative flex h-screen w-full flex-col bg-background">
        <MobileHeader />
        <div className="flex flex-1 overflow-hidden">
          <AppSidebar />
          <SidebarInset className="flex flex-1 flex-col">
            <ScrollArea className="h-full">
              <main
                className={cn(
                  "p-4 sm:p-6 lg:p-8",
                  "pt-20 md:pt-8",
                  "pb-24 md:pb-8",
                )}
              >
               <div className="mx-auto max-w-2xl">
                
                {/* Profile Header Section */}
                <div className="space-y-8">
                  {/* Guest Profile Display */}
                  {user.isGuest ? (
                    <div className="flex flex-col items-center space-y-6">
                      {/* Avatar with Edit Button */}
                      <div className="relative">
                        <div className="relative">
                          <Avatar className="h-24 w-24 sm:h-32 sm:w-32 ring-4 ring-primary/20 ring-offset-2 ring-offset-background">
                            <AvatarImage
                              src={avatarPreview ?? undefined}
                              alt={user.name}
                            />
                            <AvatarFallback className="bg-primary/10 text-4xl">
                              <User className="h-10 w-10 sm:h-16 sm:w-16" />
                            </AvatarFallback>
                          </Avatar>
                          {user.isGuest && (
                            <>
                              <Button
                                variant="outline"
                                size="icon"
                                className="absolute bottom-1 right-1 rounded-full border-2 border-background shadow-lg"
                                onClick={() => fileInputRef.current?.click()}
                              >
                                <Camera className="h-5 w-5" />
                                <span className="sr-only">Change avatar</span>
                              </Button>
                              <input
                                type="file"
                                ref={fileInputRef}
                                className="hidden"
                                accept="image/*"
                                onChange={handleAvatarChange}
                              />
                            </>
                          )}
                        </div>
                      </div>

                      {/* Name Display */}
                      <div className="text-center space-y-2">
                        <h1 className="text-3xl font-bold tracking-tight">
                          {user.name || user.guest_name}
                        </h1>
                      </div>

                      {/* Edit Profile Button for Guests */}
                      <Accordion type="single" collapsible className="w-full max-w-md">
                        <AccordionItem value="edit-profile">
                          <AccordionTrigger
                            className={cn(
                              buttonVariants({ variant: "outline" }),
                              "w-full justify-between gap-2",
                            )}
                          >
                            <span className="flex items-center gap-2">
                              <Edit3 className="h-4 w-4" />
                              Edit Profile
                            </span>
                          </AccordionTrigger>
                          <AccordionContent className="pt-4">
                            <div>
                              <Form {...form}>
                                <form
                                  id="profile-form"
                                  onSubmit={form.handleSubmit(onSubmit)}
                                  className="w-full space-y-6"
                                >
                                  {renderGuestForm()}
                                  <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
                                    {form.formState.isSubmitting ? "Saving..." : "Save Changes"}
                                  </Button>
                                </form>
                              </Form>
                            </div>
                          </AccordionContent>
                        </AccordionItem>
                      </Accordion>
                    </div>
                  ) : (
                    /* MNR ID Profile Display */
                    <div className="flex flex-col items-center space-y-6">
                      {/* Avatar */}
                      <div className="relative">
                        <Avatar className="h-24 w-24 sm:h-32 sm:w-32 ring-4 ring-primary/20 ring-offset-2 ring-offset-background">
                          <AvatarImage
                            src={user.avatar ?? undefined}
                            alt={user.name}
                          />
                          <AvatarFallback className="bg-primary/10 text-4xl">
                            <User className="h-10 w-10 sm:h-16 sm:w-16" />
                          </AvatarFallback>
                        </Avatar>
                      </div>

                      {/* Profile Info */}
                      <div className="text-center space-y-3">
                        {/* Name with Role Badge */}
                        <div className="flex items-center justify-center gap-1">
                          <h1 className="text-3xl font-bold tracking-tight">
                            {user.name}
                          </h1>
                          {user.role && <RoleBadge roles={user.role} />}
                        </div>

                        {/* Username */}
                        {user.username && (
                          <div className="text-muted-foreground text-sm font-medium">
                            @{user.username.toUpperCase()}
                          </div>
                        )}

                        {/* Email */}
                        {user.email && (
                          <div className="text-muted-foreground text-sm">
                            {user.email}
                          </div>
                        )}
                      </div>

                      {/* Edit Profile on MNR ID Button */}
                      <Button
                        variant="outline"
                        className="w-full max-w-md gap-2"
                        onClick={() => window.open("https://id.mnr.bd/dashboard", "_blank")}
                      >
                        <ExternalLink className="h-4 w-4" />
                        Edit Profile on MNR ID
                      </Button>
                    </div>
                  )}

                  {/* Stats Section */}
                  <div className="space-y-6">
                    <h2 className="text-left text-lg font-medium">Your Stats (Last 30 Days)</h2>
                    {stats.totalPlayed > 0 ? (
                       <div className="w-full grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <StatCard
                          title="Audio Played"
                          value={stats.totalPlayed.toString()}
                          icon={<Clapperboard className="h-4 w-4 text-muted-foreground" />}
                        />
                        <StatCard
                          title="Favorite Artist"
                          value={stats.favoriteArtist}
                          icon={<Mic className="h-4 w-4 text-muted-foreground" />}
                        />
                        <StatCard
                          title="Top Category"
                          value={stats.favoriteCategory}
                          icon={<TrendingUp className="h-4 w-4 text-muted-foreground" />}
                        />
                      </div>
                    ) : (
                      <p className="text-center text-sm text-muted-foreground">Start listening to see your stats here!</p>
                    )}
                  </div>

                  <ListeningChart />

                  {/* Favorite Audios Section */}
                  {favoritePodcasts.length > 0 && (
                      <section>
                        {/* Header with "See all" button */}
                        <div className="flex items-center justify-between mb-4">
                          <h2 className="font-headline text-2xl font-bold tracking-tight">
                            Favorite Audios
                          </h2>
                          {favoritePodcasts.length > itemsPerRow && (
                            <Button
                              variant="link"
                              onClick={() => setIsFavoritesExpanded(!isFavoritesExpanded)}
                              className="text-primary"
                            >
                              {isFavoritesExpanded ? "Show less" : "See all"}
                            </Button>
                          )}
                        </div>

                        {/* Grid Layout: Mobile 2 cols, Desktop 3 cols */}
                        <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
                          {(isFavoritesExpanded ? favoritePodcasts : favoritePodcasts.slice(0, itemsPerRow)).map(
                            (podcast) => (
                              <PodcastCard
                                key={podcast.id}
                                podcast={podcast}
                                playlist={favoritePodcasts}
                              />
                            )
                          )}
                        </div>
                      </section>
                    )}

                    {/* Data Management */}
                  <div className="w-full space-y-6">
                    <Card className="w-full rounded-xl border border-border bg-card overflow-hidden">
                      <div className="p-4 sm:p-5">
                        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 sm:gap-4">
                          <div>
                            <h3 className="text-base font-semibold leading-none">Data Management</h3>
                            <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                              Back up or restore your playlists, history, and progress.
                            </p>
                          </div>
                        </div>

                        {/* Export row */}
                        <div className="border-t border-border p-4 mt-4 sm:mt-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                          <div>
                            <p className="text-sm font-medium">Export backup</p>
                            <p className="text-xs text-muted-foreground">Download a compact JSON file of your data.</p>
                          </div>
                          <Button
                            variant="outline"
                            size="sm"
                            className="w-full sm:w-28 shrink-0"
                            onClick={handleExport}
                          >
                            <Download className="mr-2 h-4 w-4" /> Export
                          </Button>
                        </div>

                        {/* Import row */}
                        <div className="border-t border-border p-4 space-y-3">
                          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                            <div className="flex-1">
                              <p className="text-sm font-medium">Import backup</p>
                              <p className="text-xs text-muted-foreground">
                                {importMode === "merge"
                                  ? "Keeps existing data and merges updates."
                                  : "Overwrites existing local data."}
                              </p>
                              <div className="mt-3 grid grid-cols-2 gap-2 w-full">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className={`h-9 w-full rounded-md border text-sm font-medium transition-colors ${
                                    importMode === "merge"
                                      ? "border-foreground/25 bg-secondary text-foreground"
                                      : "border-border bg-transparent text-muted-foreground hover:text-foreground"
                                  }`}
                                  aria-pressed={importMode === "merge"}
                                  onClick={() => setImportMode("merge")}
                                >
                                  Merge
                                </Button>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className={`h-9 w-full rounded-md border text-sm font-medium transition-colors ${
                                    importMode === "replace"
                                      ? "border-destructive/40 bg-destructive/15 text-destructive"
                                      : "border-border bg-transparent text-muted-foreground hover:text-foreground"
                                  }`}
                                  aria-pressed={importMode === "replace"}
                                  onClick={() => setImportMode("replace")}
                                >
                                  Replace all
                                </Button>
                              </div>
                            </div>
                            <Button
                              variant="secondary"
                              size="sm"
                              className="w-full sm:w-28 shrink-0"
                              onClick={() => importFileInputRef.current?.click()}
                            >
                              <Upload className="mr-2 h-4 w-4" /> Import
                            </Button>
                          </div>
                        </div>
                      </div>

                      <input
                        type="file"
                        ref={importFileInputRef}
                        className="hidden"
                        accept=".json"
                        onChange={handleImport}
                      />
                    </Card>
                    {!user.isGuest && <GoogleDriveBackupCard />}
                  </div>

                  {/* Logout Section */}
                  <div className="w-full space-y-6">
                    <Button
                      variant="outline"
                      className="w-full sm:w-auto sm:min-w-[160px] mx-auto hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
                      onClick={handleLogout}
                    >
                      Logout
                    </Button>
                  </div>

                </div>
                </div>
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
