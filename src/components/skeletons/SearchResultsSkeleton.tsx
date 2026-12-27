import { Skeleton } from "@/components/ui/skeleton";

/** Row list matching the search dialog result item (56px cover + 2 text lines). */
export default function SearchResultsSkeleton({ count = 5 }: { count?: number }) {
  return (
    <ul className="space-y-2" aria-busy="true" aria-label="Loading search results">
      {Array.from({ length: count }).map((_, index) => (
        <li key={index} className="flex items-center gap-4 rounded-md p-2">
          <Skeleton className="h-14 w-14 shrink-0 rounded-md" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-3.5 w-1/3" />
          </div>
        </li>
      ))}
    </ul>
  );
}
