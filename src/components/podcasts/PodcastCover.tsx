import { useEffect, useMemo, useRef, useState } from "react";
import { coverCandidates } from "@/lib/media-sources";
import { cacheBustingUrl, claimImageRetry, purgeCachedImage } from "@/lib/image-cache";

/**
 * Cover art with automatic failover.
 *
 * An episode may list alternate cover URLs. If one image 404s or the host is
 * unreachable, the next candidate is tried instead of leaving a broken card on
 * screen. The first URL that loads is also the one the browser caches, so the
 * retry cost is paid once.
 *
 * Drop-in replacement for a plain `<img src={podcast.coverArt}>`.
 */
type PodcastCoverProps = {
  podcast: {
    coverArt?: string | null;
    coverArtSources?: string[] | null;
  } | null;
  alt: string;
  className?: string;
  width?: number;
  height?: number;
  "data-ai-hint"?: string;
  /** Set on the one cover that is the page's largest contentful paint. */
  priority?: boolean;
};

/**
 * What is known about an episode's cover after a first attempt.
 *
 * Remembering only the successes was not enough: when every mirror failed the
 * next render started the whole walk again, and a card that remounts (scrolling,
 * switching tabs, React re-rendering the grid) re-requested the dead first
 * mirror each time. With a long list of episodes that adds up to a wall of
 * failed requests.
 *
 * So the *outcome* is remembered, good or bad:
 *   - the URL that rendered, or
 *   - EXHAUSTED when none of them worked.
 *
 * Shared across every instance, so one attempt settles the question for the
 * whole page. Each mirror is therefore fetched at most once per page load.
 */
const EXHAUSTED = "";

const coverOutcomeByKey = new Map<string, string>();

const hostOf = (url: string): string => {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return "";
  }
};

/**
 * Hosts confirmed to have no Access-Control-Allow-Origin.
 *
 * A `crossorigin="anonymous"` load of a cover from such a host fails even when
 * the image itself is perfectly servable, and `onError` cannot tell that apart
 * from a genuine 404 — both arrive as a bare error event. So every cover has to
 * discover it by failing.
 *
 * Remembering the verdict per host means that discovery costs one wasted request
 * per host for the whole page, not one per cover. archive.org covers roughly
 * half this catalogue and a grid can show twenty of them at once; without this
 * the page would fire twenty doomed CORS requests on the way to the same answer.
 *
 * The verdict is persisted, because a memo that lives only for one page load
 * pays that cost again on every visit — and a grid that mounts all its covers at
 * once fires them all before the first verdict comes back. Both seeded hosts
 * were verified to send no ACAO on any hop; a host we learn about is remembered
 * for a month. Erring towards "no CORS" is the safe direction: the cover still
 * loads, it just cannot be stored by the service worker.
 */
const SEEDED_NO_CORS_HOSTS = ["archive.org", "gitlab.com"];
const NO_CORS_HOSTS_KEY = "cover-hosts-no-cors-v1";
const NO_CORS_HOST_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const hostsWithoutCors = new Set<string>(SEEDED_NO_CORS_HOSTS);

try {
  const stored = JSON.parse(
    localStorage.getItem(NO_CORS_HOSTS_KEY) ?? "{}",
  ) as Record<string, number>;
  const cutoff = Date.now() - NO_CORS_HOST_TTL_MS;
  for (const [host, seenAt] of Object.entries(stored)) {
    if (typeof seenAt === "number" && seenAt > cutoff) hostsWithoutCors.add(host);
  }
} catch {
  /* No storage, or a blob from an older version; the seed still applies. */
}

/**
 * True when the host, or any domain it sits under, is known to refuse CORS.
 * archive.org is the reason the suffix walk exists: the catalogue uses both
 * archive.org and its dn711007.ca.archive.org node, and the parent's verdict
 * covers every subdomain.
 */
const isHostWithoutCors = (host: string): boolean => {
  if (!host) return false;
  let candidate = host;
  for (;;) {
    if (hostsWithoutCors.has(candidate)) return true;
    const dot = candidate.indexOf(".");
    if (dot === -1) return false;
    candidate = candidate.slice(dot + 1);
  }
};

const rememberHostWithoutCors = (host: string): void => {
  if (!host || isHostWithoutCors(host)) return;
  hostsWithoutCors.add(host);
  try {
    const stored = JSON.parse(
      localStorage.getItem(NO_CORS_HOSTS_KEY) ?? "{}",
    ) as Record<string, number>;
    stored[host] = Date.now();
    localStorage.setItem(NO_CORS_HOSTS_KEY, JSON.stringify(stored));
  } catch {
    /* The in-memory verdict still covers this page load. */
  }
};

const allowsCors = (url: string): boolean => !isHostWithoutCors(hostOf(url));

const FALLBACK_SRC =
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#1c1917"/><text x="50" y="56" font-size="42" text-anchor="middle" fill="#57534e">♪</text></svg>`,
  );

const PodcastCover = ({
  podcast,
  alt,
  className,
  width,
  height,
  priority = false,
  "data-ai-hint": dataAiHint,
}: PodcastCoverProps) => {
  const sources = coverCandidates(podcast);
  const sourceKey = `${podcast?.coverArt ?? ""}|${sources.join("|")}`;

  // Where to start: a mirror that is known to work, or 0 the first time.
  const startAt = useMemo(() => {
    const known = coverOutcomeByKey.get(sourceKey);
    if (known === EXHAUSTED) return sources.length;
    const remembered = known ? sources.indexOf(known) : -1;
    return remembered >= 0 ? remembered : 0;
  }, [sourceKey, sources]);

  const [index, setIndex] = useState(startAt);

  /**
   * The one URL whose CORS request this instance has already watched fail.
   *
   * Deliberately a URL and not a component-wide boolean. The same component
   * instance is reused for a different episode in several places — Player
   * renders `<PodcastCover podcast={currentTrack} />`, so skipping a track hands
   * this component a new `podcast` prop without remounting it. A boolean would
   * then carry "give up on CORS" from an archive.org cover over to a
   * raw.githubusercontent.com one, which would make that cover load opaquely and
   * — because onLoad treats a successful opaque load as proof — poison the
   * host memo against the one big host that does support CORS. Scoping the
   * marker to the URL means a different episode, or the next mirror, simply
   * does not match it and is tried with CORS again.
   */
  const [corsFailedUrl, setCorsFailedUrl] = useState<string | null>(null);

  /**
   * Set only while a cache-busted attempt is in flight. It is a separate slot
   * from `index` because the retry targets the mirror that just failed rather
   * than the next one in the list.
   *
   * Tagged with the episode key and validated during render: on a track change
   * the reset effect runs only after the commit, so an untagged URL would let
   * Player paint the previous episode's cover for a frame.
   */
  const [retry, setRetry] = useState<{ key: string; url: string } | null>(null);
  const retryUrl = retry?.key === sourceKey ? retry.url : null;

  // A different episode means a different mirror list, so the walk resets.
  //
  // The guard is what keeps `startAt` from driving the reset even though the
  // effect reads it. `startAt` is derived from `coverOutcomeByKey`, which this
  // component itself writes on every successful load, so resetting whenever it
  // moved made the walk reset itself: a successful cache-busted repair recorded
  // the winning mirror, startAt moved to it, this effect ran and cleared
  // `retryUrl`, dropping the element back to the original URL that the bust
  // existed to escape — which failed again and ended on the placeholder after
  // nine requests. Only a new episode should rewind the walk. `startAt` stays in
  // the dependency list because it is read on the one run that does reset.
  const resetFor = useRef(sourceKey);
  useEffect(() => {
    if (resetFor.current === sourceKey) return;
    resetFor.current = sourceKey;
    setIndex(startAt);
    setCorsFailedUrl(null);
    setRetry(null);
  }, [sourceKey, startAt]);

  const current = retryUrl ?? sources[index];

  // A host-level verdict outranks the per-instance marker, so a cover that
  // mounts after its host was already found to lack CORS goes straight to an
  // opaque load instead of burning the first request on discovering it again.
  // Derived during render rather than reset in the effect because `sources` is
  // a fresh array on every render and cannot be a dependency.
  const cors =
    Boolean(current) &&
    current !== corsFailedUrl &&
    allowsCors(current) &&
    !current.startsWith("data:");

  // React 18.3 does not know the camelCase `fetchPriority` prop and warns about
  // it. A lowercase `fetchpriority` attribute is passed through to the DOM
  // without a warning, but the React 18 types only declare the camelCase form,
  // so the lowercase attribute is spread through a plain string map.
  const fetchPriorityAttr: Record<string, string> = {
    fetchpriority: priority ? "high" : "auto",
  };

  if (!current) {
    return (
      <img
        src={FALLBACK_SRC}
        alt={alt}
        className={className}
        width={width}
        height={height}
        data-ai-hint={dataAiHint}
        {...fetchPriorityAttr}
      />
    );
  }

  return (
    <img
      // Changing `crossorigin` on its own does not make the browser re-request
      // an image that has already settled — the element only re-runs its fetch
      // when the URL changes. The key is what forces a fresh element, and so a
      // fresh request in the new mode, when the fallback flips this flag.
      key={`${index}|${cors ? "cors" : "opaque"}|${retryUrl ?? ""}`}
      src={current}
      crossOrigin={cors ? "anonymous" : undefined}
      alt={alt}
      className={className}
      width={width}
      height={height}
      data-ai-hint={dataAiHint}
      // The first visible cover is what the page waits on before it looks
      // painted. Lazy-loading it competes with the code that renders the page,
      // so it is fetched eagerly and the browser is told it matters most.
      loading={priority ? "eager" : "lazy"}
      {...fetchPriorityAttr}
      decoding={priority ? "sync" : "async"}
      onError={() => {
        // A CORS failure always gets exactly one opaque retry of the very same
        // URL, cache-busted or not. This has to be checked before the `retryUrl`
        // bail-out below: the busted URL is requested with CORS first like any
        // other URL, and archive.org and gitlab.com will refuse it. Bailing out
        // there would abandon a repair that the opaque retry would have finished
        // — the busted URL exists precisely to escape a bad cached body, and the
        // opaque request is the one that can read it.
        //
        // The host is not marked as refusing CORS yet: this failure on its own
        // proves nothing, because a missing image fails the same way. The verdict
        // is confirmed in onLoad, where the opaque retry succeeded and the host
        // is therefore known to have rejected the CORS request.
        if (cors && current) {
          setCorsFailedUrl(current);
          return;
        }

        // The cache-busted attempt is the last one. Failing it means the host
        // really is serving nothing for this mirror.
        if (retryUrl) {
          coverOutcomeByKey.set(sourceKey, EXHAUSTED);
          setRetry(null);
          setIndex(sources.length);
          return;
        }

        const next = index + 1;
        if (next < sources.length) {
          // No CORS state to reset: the marker holds the previous URL, so the
          // next mirror — a different URL — is tried with CORS automatically.
          setIndex(next);
          return;
        }

        // Every mirror failed. Before accepting that, drop the copy the browser
        // is replaying and ask once more through a URL it has never cached — a
        // throttled or errored response can outlive the outage by days
        // otherwise, and the whole catalogue stays broken that long.
        if (current && claimImageRetry(sourceKey)) {
          const busted = cacheBustingUrl(current);
          void purgeCachedImage(current).then(() => setRetry({ key: sourceKey, url: busted }));
          return;
        }

        coverOutcomeByKey.set(sourceKey, EXHAUSTED);
        setIndex(sources.length);
      }}
      onLoad={() => {
        // The CORS request failed and this opaque one succeeded, so the host
        // refused the cross-origin read rather than the image being missing.
        // Recording it here is what makes the next cover from this host skip the
        // doomed CORS attempt. A data: URL was never cross-origin to begin with.
        if (!cors && current && !current.startsWith("data:")) {
          rememberHostWithoutCors(hostOf(current));
        }

        // Remember the mirror that worked. The index is deliberately left
        // alone: moving back to the first source here restarted the walk on
        // every successful load and looped forever.
        coverOutcomeByKey.set(sourceKey, sources[index]);

        // `retryUrl` is deliberately not cleared here. If this load came from a
        // cache-busted URL, clearing it swaps the element straight back to the
        // original URL — the one the bust exists to escape — and re-issues a
        // request that can fail again, replacing a cover that had just rendered
        // with the placeholder. Leaving it set keeps the working URL on screen
        // for the life of this mount; the effect above clears it when the
        // episode changes.
      }}
    />
  );
};

export default PodcastCover;
