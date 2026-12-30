/**
 * Artist and platform credits on one compact line, e.g. "বিমল কর • Mirche Bangla".
 * Empty entries are dropped, so a missing side never leaves a dangling dot.
 */
const normaliseCreditGroup = (value: unknown): string => {
  const entries =
    typeof value === "string"
      ? [value]
      : Array.isArray(value)
        ? value
        : [];
  return entries
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
    .join(", ");
};

export const formatPodcastCredits = (
  artists?: readonly (string | null | undefined)[] | string | null,
  platforms?: readonly (string | null | undefined)[] | string | null,
): string =>
  [normaliseCreditGroup(artists), normaliseCreditGroup(platforms)]
    .filter((group) => group.length > 0)
    .join(" • ");

/** Human-readable byte size. Shared by the download and storage screens. */
export const formatBytes = (bytes: number | null | undefined): string => {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  const rounded = value >= 100 || Number.isInteger(value) ? Math.round(value) : value.toFixed(1);
  return `${rounded} ${units[unit]}`;
};

/**
 * "৩ সপ্তাহ আগে" — how long ago something happened, in the terms a listener
 * would use rather than a date they have to subtract.
 *
 * Bengali numerals throughout, because every other string in these screens is
 * Bengali and "৩ সপ্তাহ আগে" scans where "3 weeks ago" does not.
 */
const BENGALI_DIGITS = "০১২৩৪৫৬৭৮৯";

/**
 * Bengali numerals.
 *
 * Counts and dates in these screens are written out in Bengali words, so a
 * bare "30" or "(12)" in the middle of one reads as a mistake. Exported so
 * every number on the storage screen comes from one place.
 */
export const toBengaliDigits = (value: number | string): string =>
  String(value).replace(/\d/g, (digit) => BENGALI_DIGITS[Number(digit)]);

export const formatRelativeTime = (timestamp: number | null): string => {
  if (timestamp === null || !Number.isFinite(timestamp)) return "অজানা";

  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 60) return "এইমাত্র";

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${toBengaliDigits(minutes)} মিনিট আগে`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${toBengaliDigits(hours)} ঘণ্টা আগে`;

  const days = Math.floor(hours / 24);
  if (days < 7) return `${toBengaliDigits(days)} দিন আগে`;
  if (days < 30) {
    const weeks = Math.floor(days / 7);
    return `${toBengaliDigits(weeks)} সপ্তাহ আগে`;
  }
  if (days < 365) {
    const months = Math.floor(days / 30);
    return `${toBengaliDigits(months)} মাস আগে`;
  }
  const years = Math.floor(days / 365);
  return `${toBengaliDigits(years)} বছর আগে`;
};

export const formatDateTime = (timestamp: number | null): string => {
  if (timestamp === null || !Number.isFinite(timestamp)) return "অজানা";
  return new Date(timestamp).toLocaleDateString("bn-BD", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

/**
 * "1 podcast" / "12 podcasts". Returns an empty string for anything that is
 * not a real positive count so callers can simply omit the line instead of
 * rendering "0 podcasts" or "null podcasts".
 */
export function formatPodcastCount(count?: number | null): string {
  if (typeof count !== "number" || !Number.isFinite(count) || count <= 0) {
    return "";
  }
  return `${count} ${count === 1 ? "podcast" : "podcasts"}`;
}

/**
 * Native-script label for an ISO 639-1 language code.
 * Unknown codes fall back to the uppercased code; missing/empty codes return null.
 */
const LANGUAGE_LABELS: Record<string, string> = {
  mul: "মিশ্র",
  bn: "বাং",
  en: "EN",
  hi: "हि",
  ar: "ع",
  ur: "اردو",
};

export const formatPodcastLanguage = (code?: string | null): string | null => {
  if (!code || typeof code !== "string") return null;
  const normalized = code.trim().toLowerCase();
  if (!normalized) return null;
  return LANGUAGE_LABELS[normalized] ?? normalized.toUpperCase();
};
