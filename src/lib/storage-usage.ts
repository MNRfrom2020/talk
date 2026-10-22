/**
 * Reads what the browser will and will not let us keep.
 *
 * Two separate questions, kept separate on purpose:
 *
 *   - How much have the *downloads* used?  Answered from our own records, by
 *     summing sizes we measured ourselves. Accurate, and it never includes
 *     anyone else's bytes.
 *   - How much room is left on the device?  The only source is
 *     navigator.storage.estimate(), which counts the whole origin: audio, cover
 *     art cache, service worker caches, and anything else stored under this
 *     site. It is an upper bound, not a measurement of the downloads.
 *
 * Mixing the two produces a number that is wrong in a way nobody can debug, so
 * the UI shows them as different things.
 */

export type StoragePersisted = "granted" | "denied" | "unsupported";

export interface StorageQuota {
  /** Bytes this origin may use in total, including everything not ours. */
  quotaBytes: number | null;
  /** Bytes this origin is using in total. */
  usageBytes: number | null;
  /** Fraction of quota in use, 0–1, or null when the browser will not say. */
  usedFraction: number | null;
  persisted: StoragePersisted;
}

/**
 * Firefox is the one engine here that shows a permission prompt for persist().
 * Calling it on someone's first download, with no explanation on screen, gets
 * the request dismissed — and then the button looks broken when it is pressed
 * later. Everywhere else the call is silent or already decided.
 *
 * Checked by user agent rather than by feature detection: Firefox does
 * implement navigator.storage.estimate(), so its presence proves nothing, and
 * the absence of userAgentData would also catch Safari, which does not need the
 * exclusion.
 */
const isFirefox = (): boolean => {
  if (typeof navigator === "undefined") return false;
  return /\b(firefox|fxios)\/|\bfirefox\b|\bfxiOS\b/i.test(navigator.userAgent ?? "");
};

/**
 * Asks the browser to stop clearing our data when space runs short.
 *
 * Without it, a browser under pressure deletes the downloads silently — and,
 * because the quota is shared with caches, it can take the offline copies while
 * leaving the catalogue itself intact, which looks to a listener like the app
 * forgot their files.
 */
export const requestPersistentStorage = async (): Promise<StoragePersisted> => {
  if (typeof navigator === "undefined" || !navigator.storage?.persist) return "unsupported";

  try {
    const already = await navigator.storage.persisted();
    if (already) return "granted";
    const granted = await navigator.storage.persist();
    return granted ? "granted" : "denied";
  } catch (error) {
    console.error("Could not request persistent storage:", error);
    return "denied";
  }
};

export const readStorageQuota = async (): Promise<StorageQuota> => {
  const empty: StorageQuota = {
    quotaBytes: null,
    usageBytes: null,
    usedFraction: null,
    persisted: "unsupported",
  };
  if (typeof navigator === "undefined" || !navigator.storage?.estimate) return empty;

  try {
    const estimate = await navigator.storage.estimate();
    const quota = estimate.quota ?? null;
    const usage = estimate.usage ?? null;

    let persisted: StoragePersisted = "unsupported";
    if (typeof navigator.storage.persisted === "function") {
      persisted = (await navigator.storage.persisted()) ? "granted" : "denied";
    }

    return {
      quotaBytes: quota,
      usageBytes: usage,
      usedFraction: quota && usage != null ? Math.min(usage / quota, 1) : null,
      persisted,
    };
  } catch (error) {
    console.error("Could not read the storage estimate:", error);
    return empty;
  }
};

/**
 * Whether to ask for persistence without being prompted, called right after a
 * successful download. Firefox is left alone and keeps the button.
 */
export const mayPersistSilently = (): boolean => !isFirefox();

/**
 * True when the write failed because the device is full.
 *
 * The name matters: QuotaExceededError is what the browser throws when it has
 * no room, and it is the one storage failure the listener can actually do
 * something about.
 */
export const isQuotaExceeded = (error: unknown): boolean => {
  if (!error) return false;
  const candidate = error as { name?: string; code?: number; message?: string };
  return (
    candidate.name === "QuotaExceededError" ||
    candidate.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    candidate.code === 22 ||
    candidate.code === 1014 ||
    /quota/i.test(candidate.message ?? "")
  );
};