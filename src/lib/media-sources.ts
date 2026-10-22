/**
 * One place that knows how a podcast's media can be reached.
 *
 * Every episode has a primary URL, and may carry alternates in
 * `audio_sources` / `cover_art_sources`. When the primary cannot be used —
 * dead link, host that refuses cross-origin reads, slow mirror — the next
 * candidate is tried instead of giving up. The primary is always first, so a
 * podcast with no alternates behaves exactly as it did before.
 */

const hostOf = (url: string): string => {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return "";
  }
};

const isUsableUrl = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

/**
 * Splits one stored entry into the URLs it actually contains.
 *
 * Rows written straight into the database sometimes hold two links joined by a
 * comma, left over from a spreadsheet copy-paste. That whole string then looks
 * like one URL that no host can serve, so the real link after the comma was
 * never tried and the download simply failed. Splitting on the separators that
 * pasted lists actually use makes an existing bad row work without editing it.
 */
const expandEntry = (value: unknown): string[] => {
  if (!isUsableUrl(value)) return [];
  return value
    .split(/[\s,]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);
};

const isFetchableUrl = (value: string): boolean => {
  try {
    const parsed = new URL(value);
    // Only http(s) is reachable from a page; anything else is a mistake that
    // would only surface as a confusing network error.
    return (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      parsed.hostname.includes(".");
  } catch {
    return false;
  }
};

/**
 * Cover art additionally allows a data: URL.
 *
 * A downloaded episode stores its cover as base64 inside the same record as the
 * audio, so it renders with no network at all. That data: URL was being rejected
 * by the http/https filter, which left the episode with no candidates and a
 * placeholder — on every episode whose cover has no alternate mirror, even
 * though the image itself was sitting right there in IndexedDB.
 *
 * Audio deliberately keeps the stricter rule: a data: URL is never stored for
 * audio, and letting one through would only hide a bad row.
 */
const isRenderableImageUrl = (value: string): boolean => {
  if (value.startsWith("data:image/")) return true;
  return isFetchableUrl(value);
};

/** Collapses duplicates while keeping the order they were given in. */
const uniqueInOrder = (values: string[]): string[] => {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    if (seen.has(value)) continue;
    seen.add(value);
    result.push(value);
  }
  return result;
};

type SourceCarrier = {
  audioUrl?: string | null;
  audioSources?: string[] | null;
  coverArt?: string | null;
  coverArtSources?: string[] | null;
};

/** Audio URLs in try order: primary first, then each alternate. */
export const audioCandidates = (podcast: SourceCarrier | null | undefined): string[] => {
  if (!podcast) return [];
  const primary = isUsableUrl(podcast.audioUrl) ? podcast.audioUrl.trim() : "";
  const alternates = Array.isArray(podcast.audioSources)
    ? podcast.audioSources.flatMap(expandEntry)
    : [];
  return uniqueInOrder([primary, ...alternates]).filter(isFetchableUrl);
};

/** Cover image URLs in try order: primary first, then each alternate. */
export const coverCandidates = (podcast: SourceCarrier | null | undefined): string[] => {
  if (!podcast) return [];
  const primary = isUsableUrl(podcast.coverArt) ? podcast.coverArt.trim() : "";
  const alternates = Array.isArray(podcast.coverArtSources)
    ? podcast.coverArtSources.flatMap(expandEntry)
    : [];
  return uniqueInOrder([primary, ...alternates]).filter(isRenderableImageUrl);
};

/**
 * archive.org is slow by nature: it answers with a 302 to a specific node and
 * then streams from there. Cutting it off early would throw away a working
 * mirror, so it gets a much longer window than a CDN that has gone quiet.
 */
export const isSlowHost = (url: string): boolean => hostOf(url).includes("archive.org");

/** Milliseconds to wait for a source before moving on to the next one. */
export const timeoutForSource = (url: string): number =>
  isSlowHost(url) ? 60_000 : 12_000;
