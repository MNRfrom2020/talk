/**
 * One place that announces when the device's audio library changes.
 *
 * Four components used to poll IndexedDB every three seconds to notice this,
 * and one of them also called the playlists API each time — a network request
 * every three seconds for as long as the Downloads page stayed open. Polling
 * cannot know *why* something changed, so it had to keep looking.
 *
 * saveAudio and deleteAudio already know. They publish here instead, and the
 * interested components subscribe. The change is delivered the moment it
 * happens, and nothing happens at all when nothing changed.
 */

/** Bumped whenever the stored shape changes, so subscribers can reset. */
const CHANNEL = "astory-downloads";

export type DownloadChange =
  | { type: "added"; podcastId: string }
  | { type: "removed"; podcastId: string }
  | { type: "cleared" }
  | { type: "invalidated" };

type Subscriber = (change: DownloadChange) => void;

const subscribers = new Set<Subscriber>();

// BroadcastChannel keeps two open tabs in step, which the polling used to do
// by accident.
let channel: BroadcastChannel | null = null;
if (typeof BroadcastChannel !== "undefined") {
  channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (event) => {
    const change = event.data as DownloadChange;
    if (change) subscribers.forEach((subscriber) => subscriber(change));
  };
}

/** Announces a change to this tab and to any other open tab. */
export const announceDownloadChange = (change: DownloadChange) => {
  subscribers.forEach((subscriber) => subscriber(change));
  try {
    channel?.postMessage(change);
  } catch {
    // A closed channel throws; the local subscribers have already been told.
  }
};

/**
 * Runs `onChange` whenever the audio library changes. Returns an unsubscribe
 * function.
 *
 * `run` is called once immediately so a newly mounted component shows the
 * current state without waiting for the next download.
 */
export const subscribeToDownloads = (
  onChange: (change: DownloadChange) => void,
  run: () => void,
): (() => void) => {
  const wrapped: Subscriber = (change) => {
    run();
    onChange(change);
  };

  subscribers.add(wrapped);
  run();

  return () => {
    subscribers.delete(wrapped);
  };
};
