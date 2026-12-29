import { AnimatePresence } from "framer-motion";
import PlatformHeader from "@/components/platforms/PlatformHeader";
import HomeTab from "@/components/platforms/HomeTab";
import AudioTab from "@/components/platforms/AudioTab";
import PlaylistTab from "@/components/platforms/PlaylistTab";
import { Link, useParams } from "react-router-dom";
import { useEffect, useState } from "react";
import { apiClient } from "@/lib/api-client";
import type { Platform } from "@/lib/types";

type PlatformFetchError = "not_found" | "failed" | null;

const PlatformDetailsPage = () => {
  const { platformName: encodedPlatformName } = useParams();
  const platformName = decodeURIComponent(encodedPlatformName || "");

  const [platform, setPlatform] = useState<Platform | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<PlatformFetchError>(null);

  const fetchPlatform = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await apiClient.get("platforms.php", { action: "list" });
      const platforms = Array.isArray(data) ? (data as Platform[]) : [];
      const normalizedParam = platformName.trim().toLowerCase();
      const matchedPlatform = normalizedParam
        ? platforms.find(
            (item) => item.name.trim().toLowerCase() === normalizedParam,
          ) ??
          platforms.find(
            (item) => item.uuid.trim().toLowerCase() === normalizedParam,
          ) ??
          null
        : null;

      setPlatform(matchedPlatform);
      if (!matchedPlatform) {
        setError("not_found");
      }
    } catch (err) {
      console.error("Error fetching platform:", err);
      setError("failed");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void fetchPlatform();
  }, [platformName]);

  const podcasts = platform?.podcasts ?? [];

  return (
    <div
      className="page-scroll h-full min-h-0 min-w-0 overflow-x-hidden overflow-y-auto pb-20 md:pb-8"
    >
      {isLoading ? (
        <div className="mb-8 flex flex-col gap-5 sm:flex-row sm:items-center">
          <div className="w-full max-w-xl space-y-3">
            <div className="h-8 w-2/3" />
            <div className="h-4 w-full" />
            <div className="h-4 w-4/5" />
            <div className="h-3 w-24" />
          </div>
        </div>
      ) : error ? (
        <div>
          <h2 className="text-xl font-semibold tracking-tight">
            {error === "not_found" ? "Platform not found" : "Could not load the platform"}
          </h2>
          {error === "not_found"
            ? "This platform may have been removed or is not available yet."
            : undefined}
        </div>
      ) : platform ? (
        <>
          <PlatformHeader
            platform={platform}
            onPlayAll={() => {
              if (podcasts.length > 0) {
                // play(podcasts[0].id, podcasts, { expand: true });
              }
            }}
          />
          <HomeTab platformName={platformName} />
          <AudioTab platformName={platformName} />
          <PlaylistTab platformName={platformName} />
        </>
      ) : null}
    </div>
  );
};

export default PlatformDetailsPage;