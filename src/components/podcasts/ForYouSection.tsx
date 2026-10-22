
import { useEffect, useState, useMemo } from "react";
import { usePlayer } from "@/context/PlayerContext";
import { usePodcast } from "@/context/PodcastContext";
import { cn } from "@/lib/utils";
import type { Podcast } from "@/lib/types";
import CategorySection from "./CategorySection";
import { ROW_ITEM } from "./PodcastRow";

export default function ForYouSection() {
  const { history } = usePlayer();
  const { fetchPodcasts } = usePodcast();
  const [suggestions, setSuggestions] = useState<Podcast[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  const topInterests = useMemo(() => {
    if (history.length === 0) return null;

    const categoryCounts: Record<string, number> = {};
    const artistCounts: Record<string, number> = {};

    history.forEach((p) => {
      p.categories.forEach((cat) => {
        if (cat === "Quran") return; // Skip Quran as it has its own fixed section
        categoryCounts[cat] = (categoryCounts[cat] || 0) + 1;
      });
      p.artist.forEach((art) => {
        artistCounts[art] = (artistCounts[art] || 0) + 1;
      });
    });

    // Sort and get top interests
    const sortedCats = Object.entries(categoryCounts).sort((a, b) => b[1] - a[1]);
    const sortedArts = Object.entries(artistCounts).sort((a, b) => b[1] - a[1]);

    return {
      categories: sortedCats.slice(0, 2).map(([name]) => name),
      artists: sortedArts.slice(0, 2).map(([name]) => name),
    };
  }, [history]);

  useEffect(() => {
    if (!topInterests || history.length === 0) return;

    const loadSuggestions = async () => {
      setIsLoading(true);
      try {
        const allSuggestions: Podcast[] = [];
        const seenIds = new Set(history.map(p => p.id));

        // Fetch from top categories
        for (const cat of topInterests.categories) {
          const items = await fetchPodcasts({ action: "list", category: cat, limit: 10 });
          items.forEach(item => {
            if (!seenIds.has(item.id)) {
              allSuggestions.push(item);
              seenIds.add(item.id);
            }
          });
        }

        // Fetch from top artists
        for (const art of topInterests.artists) {
          const items = await fetchPodcasts({ action: "list", artist: art, limit: 10 });
          items.forEach(item => {
            if (!seenIds.has(item.id)) {
              allSuggestions.push(item);
              seenIds.add(item.id);
            }
          });
        }

        // Shuffle and limit to 12
        const shuffled = allSuggestions.sort(() => Math.random() - 0.5).slice(0, 12);
        setSuggestions(shuffled);
      } catch (error) {
        console.error("Error loading 'For You' suggestions:", error);
      } finally {
        setIsLoading(false);
      }
    };

    loadSuggestions();
  }, [topInterests, history, fetchPodcasts]);

  // Keep rendering while loading, otherwise the first paint happens before
  // setIsLoading(true) has taken effect and the section unmounts itself —
  // taking the in-flight fetch with it.
  if (history.length === 0) {
    return null;
  }

  if (suggestions.length === 0) {
    return isLoading ? <ForYouSkeleton /> : null;
  }

  return (
    <CategorySection
      title="For You"
      podcasts={suggestions}
      layout="row"
    />
  );
}

const ForYouSkeleton = () => (
  <section>
    <div className="mb-4 flex items-center justify-between">
      <h2 className="font-headline text-2xl font-bold tracking-tight">For You</h2>
    </div>
    <div className="no-scrollbar -mx-4 snap-x snap-proximity flex gap-4 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:gap-6 sm:px-6 lg:-mx-8 lg:px-8">
      {Array.from({ length: 8 }).map((_, index) => (
        <div key={index} className={cn(ROW_ITEM, "space-y-2 shrink-0")}>
          <div className="aspect-square w-full animate-pulse rounded-md bg-muted" />
          <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
        </div>
      ))}
    </div>
  </section>
);
