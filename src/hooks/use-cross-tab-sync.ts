import { useCallback, useEffect, useRef } from "react";

/**
 * Keeps multiple open tabs of the app in agreement.
 *
 * Without this, two tabs could believe very different things: press play in one
 * and the other keeps showing "paused" and still reports an old position, or
 * the same episode could be told to play twice. The audio element in each tab
 * is independent, so the state has to be broadcast deliberately.
 *
 * BroadcastChannel is the right tool where it exists. The `storage` event is
 * kept as a fallback because it works everywhere, needs no polyfill, and is
 * free of the pitfalls of a WebSocket — there is no server to run, and no
 * extra latency on every play/pause.
 *
 * The sender never receives its own message, so echoing is not a problem.
 */

const CHANNEL = "astory-player";

export interface PlayerSyncMessage {
  type: "track" | "playback" | "progress";
  trackId?: string | null;
  isPlaying?: boolean;
  /** Seconds, for progress. */
  position?: number;
  /** Guards against an older message arriving after a newer one. */
  at: number;
}

export function useCrossTabSync<T>(
  onMessage: (message: T) => void,
  { enabled = true }: { enabled?: boolean } = {},
) {
  // Kept in a ref so the effect never re-subscribes on a new closure.
  const handlerRef = useRef(onMessage);
  handlerRef.current = onMessage;

  const channelRef = useRef<BroadcastChannel | null>(null);
  // Tells the storage fallback which tab sent a message, so it can ignore its
  // own write. A channel already excludes the sender; storage events do not.
  const lastOriginId = useRef<string>("");
  const originId = useRef(
    `${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`,
  );

  useEffect(() => {
    if (!enabled) return;

    const receive = (raw: unknown) => {
      if (!raw || typeof raw !== "object") return;
      handlerRef.current(raw as T);
    };

    // ── BroadcastChannel, where available ──
    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel(CHANNEL);
      channelRef.current = channel;
      channel.onmessage = (event) => receive(event.data);
    }

    // ── storage-event fallback ──
    // Writing then immediately removing leaves the other tabs with the change
    // event while costing nothing persistent. A real key would need its own
    // version counter to avoid replaying stale values.
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== `${CHANNEL}-ping`) return;
      if (!event.newValue) return;
      if (event.newValue === lastOriginId.current) return;
      try {
        receive(JSON.parse(event.newValue));
      } catch {
        // A half-written value is not worth acting on.
      }
    };

    window.addEventListener("storage", handleStorage);

    return () => {
      window.removeEventListener("storage", handleStorage);
      channel?.close();
      channelRef.current = null;
    };
  }, [enabled]);

  /** Broadcasts a message to the other tabs. */
  const post = useCallback((message: T) => {
    lastOriginId.current = originId.current;
    try {
      channelRef.current?.postMessage(message);
    } catch {
      // A closed channel throws; the fallback below still covers us.
    }

    try {
      // The fallback channel is always written, so a browser without
      // BroadcastChannel still reaches the other tabs.
      localStorage.setItem(
        `${CHANNEL}-ping`,
        JSON.stringify({ ...(message as object), __from: originId.current }),
      );
      localStorage.removeItem(`${CHANNEL}-ping`);
    } catch {
      // Storage full or blocked: cross-tab sync is a nicety, not a
      // requirement, so this must never interrupt playback.
    }
  }, []);

  return { post };
}
