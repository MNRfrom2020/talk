import type { LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { formatPodcastCount } from "@/lib/format";
import CatalogueAvatar from "./CatalogueAvatar";

interface CatalogueCardProps {
  to: string;
  name: string;
  imageUrl?: string | null;
  icon: LucideIcon;
  podcastCount?: number | null;
}

/** Shared grid card for platforms, artists, and categories. */
export default function CatalogueCard({
  to,
  name,
  imageUrl,
  icon,
  podcastCount,
}: CatalogueCardProps) {
  const countLabel = formatPodcastCount(podcastCount);

  return (
    <Link to={to} className="h-full">
      <Card className="flex h-full min-h-[8.5rem] flex-col items-center justify-center gap-3 bg-secondary p-4 text-center text-secondary-foreground group border border-transparent transition-all duration-200 hover:bg-white/[0.07] hover:border-[#4AD94C]/40">
        <CatalogueAvatar src={imageUrl} icon={icon} className="h-12 w-12 rounded-full ring-1 ring-transparent transition-all duration-200 group-hover:scale-105 group-hover:ring-[#4AD94C]/70" />
        <div className="min-w-0">
          <div className="line-clamp-2 font-semibold">{name}</div>
          {countLabel ? (
            <div className="mt-0.5 text-xs opacity-80">{countLabel}</div>
          ) : null}
        </div>
      </Card>
    </Link>
  );
}
