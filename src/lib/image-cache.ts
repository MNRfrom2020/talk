/**
 * Self-healing cache for remote cover art.
 *
 * Cover art is fetched cross-origin, and about half the catalogue — archive.org
 * and gitlab.com — sends no Access-Control-Allow-Origin. Those covers have to be
 * loaded without `crossorigin`, which makes every response opaque: its status
 * reads as 0 and nothing about it can be inspected. A response that opaque could
 * be a real image, a 404, or a 503 error page, and the browser's HTTP cache
 * cannot tell them apart either, so a throttled node can leave every cover on the
 * site rendering the fallback placeholder until its own entry ages out — and a
 * new worker release never cleared it, because the HTTP cache outlives the
 * worker.
 *
 * The service worker used to store those opaque bodies too, which was worse: it
 * could not tell a good image from an error page, so a single outage poisoned
 * the cache and it replayed the error for a week. It no longer stores them at
 * all — the remote route is `statuses: [200]` only (see vite.config.ts), so a
 * status of 0 is passed straight through. Chromium was also padding every
 * opaque entry it stored here with megabytes of synthetic bytes, which is what
 * made /downloads report hundreds of megabytes for a few hundred small covers.
 *
 * So the worker is out of the opaque path, and the page is what repairs what is
 * left: on a failure the cached copy is dropped and the image is requested once
 * more through a URL the browser has never seen. A genuinely missing image still
 * falls back after that single attempt, so this costs one request per broken
 * cover.
 */

const ACTIVE_REMOTE_CACHE = "remote-images-v3";
const REMOTE_IMAGE_CACHE = ACTIVE_REMOTE_CACHE;
const LOCAL_ASSET_CACHE = "local-assets";

/**
 * Drops superseded image caches so a rename actually replaces what is stored.
 *
 * Workbox's own `cleanupOutdatedCaches` only recognises its precache, and this
 * project does not use one, so nothing else would ever remove these: an
 * unversioned runtime cache outlives every deploy, which is exactly how a cache
 * holding error pages outlived the outage that filled it.
 *
 * This is a keep-list, not an allow-list of known names, so raising
 * ACTIVE_REMOTE_CACHE is all the migration a version bump needs: remote-images-v2
 * still matches the prefix and is no longer the active name, so it is deleted
 * on the next page load. That matters more than usual for v2 specifically —
 * its entries are the padded opaque ones inflating the quota on /downloads.
 */
export const pruneStaleImageCaches = async (): Promise<void> => {
  if (typeof caches === "undefined") return;

  try {
    const names = await caches.keys();
    await Promise.all(
      names
        .filter(
          (name) =>
            name !== ACTIVE_REMOTE_CACHE &&
            name !== LOCAL_ASSET_CACHE &&
            (name.startsWith("remote-images") || name.startsWith("local-assets")),
        )
        .map((name) => caches.delete(name)),
    );
  } catch {
    /* Storage unavailable; the active cache still works without this. */
  }
};

/** One cache-busted retry per episode, shared by every card showing it. */
const retriedKeys = new Set<string>();

/**
 * A whole page of covers can fail at once when a host throttles, and retrying
 * each of them would trade a cache of error pages for a burst of requests that
 * gets the browser throttled in turn.
 */
const MAX_RETRIES_PER_PAGE = 24;

let retriesThisPage = 0;

/** True for the first failure of this episode only. */
export const claimImageRetry = (key: string): boolean => {
  if (retriedKeys.has(key)) return false;
  if (retriesThisPage >= MAX_RETRIES_PER_PAGE) return false;
  retriedKeys.add(key);
  retriesThisPage += 1;
  return true;
};

/**
 * Drops a cached copy so the next request reaches the network. Same-origin
 * assets live in a second cache, so both are cleared.
 */
export const purgeCachedImage = async (url: string): Promise<void> => {
  if (typeof caches === "undefined") return;

  await Promise.all(
    [REMOTE_IMAGE_CACHE, LOCAL_ASSET_CACHE].map(async (cacheName) => {
      try {
        const cache = await caches.open(cacheName);
        await cache.delete(url);
      } catch {
        /* Storage can be unavailable or full; the cache-busted retry covers it. */
      }
    }),
  );
};

/**
 * A URL that differs only by a value the worker has never cached, which is what
 * makes it a real network request instead of a replay.
 */
export const cacheBustingUrl = (url: string): string => {
  const separator = url.includes("?") ? "&" : "?";
  return `${url}${separator}__r=${Date.now().toString(36)}`;
};