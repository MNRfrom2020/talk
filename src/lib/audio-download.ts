import { audioCandidates, timeoutForSource } from "@/lib/media-sources";
import type { Podcast } from "@/lib/types";

/**
 * Downloading an episode has to cope with two kinds of audio host.
 *
 * raw.githubusercontent.com sends `Access-Control-Allow-Origin: *`, so the
 * browser hands over the bytes and a plain fetch works.
 *
 * archive.org sends no CORS header at all, so `fetch` rejects before a single
 * byte arrives ("Cross-Origin Request Blocked") even though the file is
 * perfectly reachable. There used to be an `audio-proxy` Edge Function to read
 * those bytes server-side; it is gone, because an episode listing archive.org
 * always carries a second, directly readable mirror alongside it.
 *
 * That mirror is what makes the proxy unnecessary: archive.org simply fails
 * fast — a CORS rejection costs nothing and takes no time — and the next
 * candidate is downloaded instead. Whether archive.org happens to be the
 * primary or an alternate, the outcome is the same: the listener gets the
 * episode from whichever mirror the browser is actually allowed to read.
 *
 * Every source is tried in order and the first usable one wins.
 */
/** The server answered, so it is a real HTTP problem — another mirror may help. */
class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Nothing usable anywhere: worth a clear, honest message. */
class AllSourcesFailedError extends Error {}

export interface FetchAudioOptions {
  /** Aborting this cancels the transfer, whatever source is in flight. */
  signal?: AbortSignal;
  /** Called repeatedly as bytes arrive, for a progress bar. */
  onProgress?: (loadedBytes: number, totalBytes: number | null) => void;
}

/**
 * Downloads one file, reporting progress as it goes.
 *
 * The body is read through the stream reader rather than response.blob(),
 * because blob() gives no intermediate progress at all — which left a 30 MB
 * episode looking like it had hung.
 */
const fetchDirectly = async (url: string, options: FetchAudioOptions): Promise<Blob> => {
  const controller = new AbortController();
  // archive.org gets a longer window because it is slow by nature.
  const timeout = setTimeout(() => controller.abort(), timeoutForSource(url));

  // A caller cancelling must stop the transfer, not just the wait for it.
  const external = options.signal;
  const onExternalAbort = () => controller.abort();
  if (external) {
    if (external.aborted) controller.abort();
    else external.addEventListener("abort", onExternalAbort);
  }

  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new HttpError(response.status, `Server returned ${response.status}`);

    const totalBytes = Number(response.headers.get("content-length")) || null;
    const body = response.body;

    // No stream support, or nobody is watching: take the simple path.
    if (!body || !options.onProgress) {
      options.onProgress?.(0, totalBytes);
      return response.blob();
    }

    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        loaded += value.byteLength;
        options.onProgress(loaded, totalBytes);
      }
    }

    return new Blob(chunks as BlobPart[], {
      type: response.headers.get("content-type") ?? "application/octet-stream",
    });
  } finally {
    clearTimeout(timeout);
    external?.removeEventListener("abort", onExternalAbort);
  }
};


/**
 * A rejected `fetch` carries no usable detail: the browser reports the same
 * `TypeError: Failed to fetch` whether the host refused the CORS handshake or
 * the site's own Content-Security-Policy `connect-src` stopped the request
 * before it left the page. Blaming CORS sent people to look for broken links
 * when the host was serving files happily, so say what is actually knowable.
 */
const BLOCKED_BY_POLICY = "blocked by browser security policy (CORS or CSP)";

const reasonFor = (error: unknown): string => {
  if (error instanceof HttpError) return `HTTP ${error.status}`;
  if (error instanceof Error) {
    if (error.name === "AbortError") return "timed out";
    if (/failed to fetch|networkerror|load failed|cors/i.test(error.message)) return BLOCKED_BY_POLICY;
    return error.message;
  }
  return "unknown error";
};

/**
 * Returns the episode audio as a Blob, ready to be stored in IndexedDB.
 *
 * Every candidate is tried in turn. The Error it throws is worded for the user.
 */
export const fetchAudioBlob = async (
  podcast: Podcast,
  options: FetchAudioOptions = {},
): Promise<Blob> => {
  const candidates = audioCandidates(podcast);
  if (candidates.length === 0) throw new Error("This episode has no audio file.");

  const failures: string[] = [];

  for (const url of candidates) {
    // A cancelled download must not quietly start trying the next mirror.
    if (options.signal?.aborted) throw new DOMException("Aborted", "AbortError");

    try {
      return await fetchDirectly(url, options);
    } catch (error) {
      // The caller cancelled: stop here, and do not report it as a failure.
      if (error instanceof DOMException && error.name === "AbortError") throw error;

      // archive.org lands here: the browser refuses to hand over its body, so
      // the fetch rejects immediately and we move on to the next mirror. The
      // failure is recorded so the final message can name the real cause.
      failures.push(`${hostLabel(url)} → ${reasonFor(error)}`);
    }
  }

  // When every mirror fails the same way, naming the hosts is more useful than
  // "download failed": it points at the mirrors rather than at the episode.
  const policyBlocked = failures.filter((failure) => failure.includes(BLOCKED_BY_POLICY));
  if (policyBlocked.length === failures.length) {
    throw new AllSourcesFailedError(
      `কোনো কপি থেকেই ফাইল পড়া গেল না। ${policyBlocked
        .map((failure) => failure.split(" → ")[0])
        .join(", ")} — ব্রাউজার এই হোস্টগুলো থেকে ফাইল পড়তে দিচ্ছে না।`,
    );
  }

  throw new AllSourcesFailedError(
    `কোনো কপি থেকেই ফাইল পড়া গেল না: ${failures.slice(0, 2).join("; ")}`,
  );
};

const hostLabel = (url: string): string => {
  try {
    return new URL(url).host;
  } catch {
    return "source";
  }
};