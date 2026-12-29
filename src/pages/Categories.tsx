import { AnimatePresence } from "framer-motion";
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
import { LayoutGrid } from "lucide-react";
import CatalogueGridSkeleton from "@/components/catalogue/CatalogueGridSkeleton";
import CatalogueCard from "@/components/catalogue/CatalogueCard";
import CatalogueErrorState from "@/components/CatalogueErrorState";

/** Row shape returned by the public categories endpoint. */
type CatalogueRow = {
  name: string;
  image_url?: string | null;
  podcast_count?: number | null;
};

const CategoriesPage = () => {
  const { isExpanded } = usePlayer();
  const [categories, setCategories] = useState<string[]>([]);
  const [categoryRows, setCategoryRows] = useState<CatalogueRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(false);

  const fetchCategories = async () => {
    setIsLoading(true);
    setError(false);
    try {
      const meta = await apiClient.get("podcasts.php", { action: "meta" });
      setCategories(meta.categories || []);
      setCategoryRows(
        Array.isArray(meta.categoryRows) ? meta.categoryRows : [],
      );
    } catch (err) {
      console.error("Error fetching categories:", err);
      setError(true);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void fetchCategories();
  }, []);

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
                {/* 🚀 Magic Fix: Added className="w-full" here to override Radix's table display shrink */}
                <div className="w-full">
                  <h1 className="font-headline mb-6 text-3xl font-bold tracking-tight">
                    Categories
                  </h1>
                  
                  {isLoading ? (
                    <CatalogueGridSkeleton count={12} className="gap-3" />
                  ) : error ? (
                    <CatalogueErrorState
                      onRetry={() => void fetchCategories()}
                    />
                  ) : categories.length > 0 ? (
                    <div className="w-full grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                      {categories.map((category) => {
                        const row = categoryRows.find(
                          (item) => item?.name === category,
                        );
                        return (
                          <CatalogueCard
                            key={category}
                            to={`/categories/${encodeURIComponent(category)}`}
                            name={category}
                            imageUrl={row?.image_url}
                            icon={LayoutGrid}
                            podcastCount={row?.podcast_count}
                          />
                        );
                      })}
                    </div>
                  ) : (
                    <div className="flex h-48 items-center justify-center rounded-md border border-dashed">
                      <p className="text-muted-foreground">
                        No categories available.
                      </p>
                    </div>
                  )}
                </div>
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

export default CategoriesPage;