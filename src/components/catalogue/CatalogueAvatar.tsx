import { useState } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface CatalogueAvatarProps {
  src?: string | null;
  icon: LucideIcon;
  className?: string;
  iconClassName?: string;
}

/**
 * Circular catalogue artwork with a themed icon fallback when the image URL is
 * missing or fails to load. Shared by platforms, artists, and categories.
 */
export default function CatalogueAvatar({
  src,
  icon: Icon,
  className,
  iconClassName,
}: CatalogueAvatarProps) {
  const imageSrc = typeof src === "string" ? src.trim() : "";
  // Track the URL that failed instead of a boolean so a new image can load
  // even when the component instance is reused.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = imageSrc.length > 0 && failedSrc !== imageSrc;

  return (
    <div
      className={cn(
        "flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-card text-muted-foreground ring-1 ring-border",
        className,
      )}
    >
      {showImage ? (
        <img
          src={imageSrc}
          alt=""
          className="h-full w-full object-cover"
          decoding="async"
          onError={() => setFailedSrc(imageSrc)}
        />
      ) : (
        <Icon
          className={cn("h-2/5 w-2/5 text-primary", iconClassName)}
          aria-hidden="true"
        />
      )}
    </div>
  );
}
