
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  getArtists,
  getCategories,
  getPaginatedPodcasts,
  getPlatforms,
} from "@admin/lib/data";
import { AudiosDataTable } from "@admin/components/admin/audios/DataTable";
import DurationBackfill from "@admin/components/admin/audios/DurationBackfill";
import { columns } from "@admin/components/admin/audios/columns";
import type { Artist, Category, Platform, Podcast } from "@admin/lib/types";

const ITEMS_PER_PAGE = 20;

export default function AudiosPage() {
  const [searchParams] = useSearchParams();
  const currentPage = Number(searchParams.get("page")) || 1;
  const [data, setData] = useState<{ podcasts: Podcast[]; count: number }>({ podcasts: [], count: 0 });
  const [artists, setArtists] = useState<Artist[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [platforms, setPlatforms] = useState<Platform[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchData = async () => {
    try {
      const [podcastResult, artistResult, categoryResult, platformResult] =
        await Promise.all([
          getPaginatedPodcasts(currentPage, ITEMS_PER_PAGE),
          getArtists(),
          getCategories(),
          getPlatforms(),
        ]);
      setData(podcastResult);
      setArtists(artistResult);
      setCategories(categoryResult);
      setPlatforms(platformResult);
    } catch (error) {
      console.error("Failed to fetch podcasts", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [currentPage]);

  const totalPages = Math.ceil((data.count ?? 0) / ITEMS_PER_PAGE);

  if (loading) {
     return <div className="p-4 sm:p-6 lg:p-8">লোড হচ্ছে...</div>;
  }

  return (
    <main className="p-4 sm:p-6 lg:p-8">
      <h1 className="font-headline mb-6 text-3xl font-bold tracking-tight">
        অডিওসমূহ
      </h1>
      <div className="mb-6">
        <DurationBackfill />
      </div>
      <AudiosDataTable
        columns={columns}
        data={data.podcasts}
        artists={artists}
        categories={categories}
        platforms={platforms}
        pageCount={totalPages}
        onRefresh={fetchData}
      />
    </main>
  );
}
