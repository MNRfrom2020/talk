/**
 * localStorage helpers that cannot throw.
 *
 * Every stored value here is a cache of something the app can rebuild — playback
 * positions, volumes, download lists, preference flags. None of it is worth
 * crashing a page over, and a corrupted value is ordinary rather than
 * exceptional: browsers evict localStorage under pressure, users clear site
 * data, another tab can write a partial value, and an older version of the app
 * may have left a different shape behind.
 *
 * A bare JSON.parse throws SyntaxError on any of that, which took the whole
 * page down — blank screen, no error boundary in reach — for one bad value.
 */

/** Parses a stored value, returning `fallback` when it is missing or corrupt. */
export const safeParse = <T,>(raw: string | null | undefined, fallback: T): T => {
  if (raw === null || raw === undefined) return fallback;
  try {
    const parsed = JSON.parse(raw);
    // JSON can legitimately parse to null ("null", "123"), which is not what
    // any caller means, so only real objects/arrays/primitives pass through as
    // a usable value for the field being read.
    return parsed === null ? fallback : (parsed as T);
  } catch {
    return fallback;
  }
};

/** Reads and parses a key. */
export const readJson = <T,>(key: string, fallback: T): T => {
  try {
    return safeParse<T>(localStorage.getItem(key), fallback);
  } catch {
    // Storage can be entirely unavailable, e.g. in a locked-down browser or
    // when the quota is already exhausted.
    return fallback;
  }
};

/**
 * Writes a key. Returns false when storage refused it, which is the only signal
 * a caller gets that a preference was not remembered.
 */
export const writeJson = (key: string, value: unknown): boolean => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
};

/** Reads a plain string key. */
export const readRaw = (key: string, fallback = ""): string => {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
};

/** Writes a plain string key. */
export const writeRaw = (key: string, value: string): boolean => {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
};

/** Removes a key, ignoring storage being unavailable. */
export const removeKey = (key: string): void => {
  try {
    localStorage.removeItem(key);
  } catch {
    // Nothing to do; the value goes away with the page either way.
  }
};

/**
 * Repairs a stored value rather than discarding it: if a key does not parse,
 * the broken text is dropped so the next load is clean. Call this once at
 * startup for the keys the app reads.
 */
export const sanitizeJsonKey = (key: string): boolean => {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return false;
    try {
      JSON.parse(raw);
      return false;
    } catch {
      localStorage.removeItem(key);
      return true;
    }
  } catch {
    return false;
  }
};
