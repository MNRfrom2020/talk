import { Skeleton } from "@/components/ui/skeleton";
import PodcastGridSkeleton from "./PodcastGridSkeleton";

/** Header + card grid shown while playlist details are being fetched. */
export default function PlaylistDetailsSkeleton() {
  return (
    <div className="p-4 sm:p-6 lg:p-8">
      <hr className="h-20 border-transparent md:hidden" />
      <div className="mb-6 flex flex-col items-start justify-between gap-4 md:flex-row md:items-center">
        <div className="w-full flex-1">
          <Skeleton className="h-9 w-2/3 max-w-sm" />
          <Skeleton className="mt-2 h-4 w-24" />
          <div className="mt-4 flex items-center gap-3">
            <Skeleton className="h-12 w-36 rounded-full" />
            <Skeleton className="h-10 w-10 rounded-md" />
            <Skeleton className="h-10 w-10 rounded-md" />
            <Skeleton className="h-10 w-10 rounded-md" />
          </div>
        </div>
        <div className="flex w-full gap-2 md:w-auto">
          <Skeleton className="h-10 w-full md:w-48" />
          <Skeleton className="h-10 w-full md:w-32" />
        </div>
      </div>
      <PodcastGridSkeleton count={12} className="pb-4 md:pb-8" />
      <hr className="h-20 border-transparent md:hidden" />
    </div>
  );
}
