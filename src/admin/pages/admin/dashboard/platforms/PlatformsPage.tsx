import { useEffect, useState } from "react";
import EntityManager from "@admin/components/admin/taxonomy/EntityManager";
import { getPlatforms } from "@admin/lib/data";
import type { Platform } from "@admin/lib/types";

export default function PlatformsPage() {
  const [platforms, setPlatforms] = useState<Platform[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchData() {
      try {
        const data = await getPlatforms();
        setPlatforms(data);
      } catch (error) {
        console.error("Failed to fetch platforms", error);
      } finally {
        setLoading(false);
      }
    }
    fetchData();
  }, []);

  if (loading) {
    return <div className="p-4 sm:p-6 lg:p-8">লোড হচ্ছে...</div>;
  }

  return (
    <main className="mx-auto max-w-7xl p-4 sm:p-6 lg:p-8">
      <h1 className="font-headline mb-6 text-3xl font-bold tracking-tight">
        প্ল্যাটফর্ম
      </h1>
      <EntityManager type="platform" entities={platforms} />
    </main>
  );
}
