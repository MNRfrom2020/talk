import { useEffect, useRef } from "react";
import { prefetchAudio } from "@/lib/audio-prefetch";
import { audioCandidates } from "@/lib/media-sources";
import type { Podcast } from "@/lib/types";

/**
 * Warms the episode that will play next.
 *
 * Held back until playback has settled, because competing with the very first
 * seconds of the current episode is the worst possible moment to spend the
 * connection — that is when the listener is about to hear something.
 */

const PREFETCH_DELAY_MS = 4_000;

export function useNextTrackPrefetch(
  next: Podcast | null | undefined,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const cancelRef = useRef<(() => void) | null>(null);

  // Stable identity for the effect. A fresh object every render would restart
  // the timer on every progress tick, which happens once a second.
  const url = next?.id ? audioCandidates(next)[0] ?? "" : "";
  const id = next?.id ?? "";

  useEffect(() => {
    cancelRef.current?.();
    cancelRef.current = null;

    if (!enabled || !url) return;
    // Respect the user's data-saver preference: never prefetch on metered
    // connections.
    if (
      typeof navigator !== "undefined" &&
      (navigator as Navigator & { connection?: { saveData?: boolean } })
        .connection?.saveData === true
    ) {
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => {
      cancelRef.current = prefetchAudio(url, controller.signal);
    }, PREFETCH_DELAY_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
      cancelRef.current?.();
      cancelRef.current = null;
    };
    // url is derived from id; including both would be redundant but harmless.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, url, enabled]);
}
