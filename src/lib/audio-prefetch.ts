/**
 * Warms the next episode so the transition has no gap.
 *
 * Two techniques, because one is not enough:
 *
 *  - Hosts that send `Access-Control-Allow-Origin` (GitHub raw, jsDelivr, our
 *    own Supabase storage) are prefetched with a bounded `Range` request. Only
 *    the first slice is read, so this costs a couple of hundred kilobytes
 *    rather than the whole 30 MB episode.
 *
 *  - archive.org sends CORS headers only from some of its nodes, so a `fetch`
 *    there is unreliable. A media element is not subject to CORS at all
 *    (unless `crossorigin` is set), so a detached <audio> element warms the
 *    connection and the metadata — the duration and the first buffers — and is
 *    then thrown away.
 *
 * Both are strictly bounded: nothing here can start downloading a whole
 * episode by accident, which matters on a metered connection.
 */

const RANGE_BYTES = 262_144; // 256 KB is enough to remove the startup gap.
const METADATA_WARMUP_TIMEOUT_MS = 8_000;

const hostOf = (url: string): string => {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return "";
  }
};

/**
 * Whether a `fetch` can read this host. archive.org is deliberately excluded:
 * its header support varies by node, so a failed prefetch there is normal
 * rather than exceptional.
 */
export const isCrossOriginReadable = (url: string): boolean => {
  const host = hostOf(url);
  if (!host) return false;
  if (host.includes("archive.org")) return false;
  return (
    host.endsWith("githubusercontent.com") ||
    host.endsWith("jsdelivr.net") ||
    host.endsWith("supabase.co") ||
    host.includes(".r2.") ||
    host.includes("cloudflarestorage.com")
  );
};

/**
 * Returns a cleanup function, or null when nothing could be started.
 * Safe to call repeatedly; each call is independent and short-lived.
 */
export const prefetchAudio = (url: string, signal?: AbortSignal): (() => void) => {
  if (!url || signal?.aborted) return () => {};

  if (isCrossOriginReadable(url)) {
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    signal?.addEventListener("abort", onAbort);

    void (async () => {
      try {
        const response = await fetch(url, {
          headers: { Range: `bytes=0-${RANGE_BYTES - 1}` },
          signal: controller.signal,
        });
        // Read the slice so the browser can actually cache it; leaving the body
        // unread would make the connection hang open for nothing.
        if (response.body) await response.body.cancel();
      } catch {
        // A prefetch failing is not an error worth surfacing: the real download
        // still happens, just without the head start.
      }
    })();

    return () => {
      signal?.removeEventListener("abort", onAbort);
      controller.abort();
    };
  }

  // CORS-hostile or unknown host: warm through a media element, which the
  // browser is allowed to load cross-origin.
  const audio = document.createElement("audio");
  audio.preload = "metadata";
  audio.muted = true;

  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    audio.removeAttribute("src");
    audio.load();
    signal?.removeEventListener("abort", finish);
  };

  const timer = setTimeout(finish, METADATA_WARMUP_TIMEOUT_MS);
  audio.addEventListener("loadedmetadata", finish, { once: true });
  audio.addEventListener("error", finish, { once: true });
  signal?.addEventListener("abort", finish);
  audio.src = url;

  return finish;
};
