

import { usePlayer } from "@/context/PlayerContext";
import CategorySection from "./CategorySection";

type SectionLayout = "grid" | "row";

export default function HistoryList({ layout = "grid" }: { layout?: SectionLayout }) {
  const { history } = usePlayer();

  if (history.length === 0) {
    return (
      <section>
        <h2 className="font-headline mb-4 text-2xl font-bold tracking-tight">
          Recently Played
        </h2>
        <div className="flex h-32 items-center justify-center rounded-md border border-dashed">
          <p className="text-muted-foreground">
            Your listening history is empty.
          </p>
        </div>
      </section>
    );
  }

  // The history is already complete in memory, so a scrolling row must not
  // arm its paging sentinel — it would query for a category named after this
  // section and append nothing.
  return (
    <CategorySection
      title="Recently Played"
      podcasts={history}
      layout={layout}
      rowPaging={false}
    />
  );
}
