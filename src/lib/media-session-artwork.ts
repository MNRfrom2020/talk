/**
 * Cover art for the lock screen and the headset buttons.
 *
 * `MediaMetadata.artwork` is not a hint, it is a promise: each entry declares
 * the size and the MIME type of the image at that URL so the platform can pick
 * the smallest one that fits the surface it is drawing on. Declaring one URL as
 * 96x96, 128x128 and 512x512 at once — which is what a loop over sizes
 * produces — describes an image that does not exist, and browsers are entitled
 * to discard the entries that fail to load.
 */

/** The app's own icon, used when an episode has no cover. */
const APP_ICON = import.meta.env.VITE_APP_PWA_512_URL || import.meta.env.VITE_APP_FAVICON_URL || "/icons/astory/pwa-512x512.png";

/**
 * One declared size. A cover is a single file at a single resolution, so the
 * same URL is declared once at the resolution it actually has; inventing
 * smaller variants would be a lie the platform can catch.
 */
const LOCK_SCREEN_SIZE = 512;

/** Fills in the declared type from the URL, since the file has no extension. */
const mimeFromUrl = (url: string, fallback: string): string => {
  try {
    const path = new URL(url, "https://localhost").pathname.toLowerCase();
    if (path.endsWith(".png")) return "image/png";
    if (path.endsWith(".jpg") || path.endsWith(".jpeg")) return "image/jpeg";
    if (path.endsWith(".webp")) return "image/webp";
    if (path.endsWith(".avif")) return "image/avif";
    if (path.endsWith(".gif")) return "image/gif";
    if (path.endsWith(".svg")) return "image/svg+xml";
  } catch {
    /* fall through to the caller's default */
  }
  return fallback;
};

export type MediaSessionArtwork = {
  src: string;
  sizes: string;
  type: string;
};

type ArtworkSource = {
  coverArt?: string | null;
  coverArtSources?: string[] | null;
};

/**
 * Picks the cover to show outside the page.
 *
 * A downloaded episode stores its cover as a base64 data: URL, which is the
 * better choice here: it is already on the device, so the lock screen works
 * with no network at all. Remote URLs are used as they are — the platform
 * caches them itself — and the app icon stands in when nothing else is left.
 */
export const buildMediaArtwork = (track: ArtworkSource | null | undefined): MediaSessionArtwork[] => {
  const candidates: string[] = [];

  const primary = track?.coverArt?.trim();
  if (primary) candidates.push(primary);

  for (const alternate of track?.coverArtSources ?? []) {
    const trimmed = alternate?.trim();
    if (trimmed) candidates.push(trimmed);
  }

  for (const candidate of candidates) {
    if (candidate.startsWith("data:image/")) {
      // A data: URL carries its own type, and the media type is part of the
      // prefix, so nothing has to be guessed.
      const type = candidate.slice(5, candidate.indexOf(";") > 0 ? candidate.indexOf(";") : undefined);
      return [{ src: candidate, sizes: `${LOCK_SCREEN_SIZE}x${LOCK_SCREEN_SIZE}`, type }];
    }
    if (candidate.startsWith("http://") || candidate.startsWith("https://")) {
      return [
        {
          src: candidate,
          sizes: `${LOCK_SCREEN_SIZE}x${LOCK_SCREEN_SIZE}`,
          type: mimeFromUrl(candidate, "image/jpeg"),
        },
      ];
    }
    // Resolve protocol-relative (//host/...) and path-relative (/covers/x.jpg)
    // URLs against the current origin so the lock screen can load them.
    if (typeof window !== "undefined" && !candidate.startsWith("data:")) {
      try {
        const absolute = new URL(candidate, window.location.origin).href;
        return [
          {
            src: absolute,
            sizes: `${LOCK_SCREEN_SIZE}x${LOCK_SCREEN_SIZE}`,
            type: mimeFromUrl(absolute, "image/jpeg"),
          },
        ];
      } catch {
        // Invalid relative URL: fall through to the app icon fallback.
      }
    }
  }

  return [{ src: APP_ICON, sizes: "512x512", type: "image/png" }];
};

/** The subtitle under the title: the category, falling back to the app name. */
export const buildMediaAlbum = (
  track: { categories?: string[] | null } | null | undefined,
  appName: string,
): string => {
  const category = track?.categories?.find((entry) => typeof entry === "string" && entry.trim());
  return category?.trim() || appName;
};