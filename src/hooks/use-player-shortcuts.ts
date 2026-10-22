import { useCallback, useEffect, useRef } from "react";
import { usePlayer } from "@/context/PlayerContext";

/**
 * Desktop keyboard control for the player.
 *
 * Every shortcut here is a standard player convention, so the listener can work
 * without looking anything up. Two rules keep it from fighting the page:
 *
 *  - Typing is never intercepted. A key press inside an input, textarea, select
 *    or contenteditable is left alone, so "d" in a search box searches instead
 *    of downloading.
 *  - Modifier combinations that the browser owns are left alone too. Ctrl+R
 *    reloads, Ctrl+F finds, Ctrl+W closes the tab; hijacking them would be
 *    hostile and would break the page.
 *
 * Held keys are ignored for the arrow shortcuts. Without that, an arrow key
 * held down for a second would fire keydown dozens of times and jump the
 * position to the far end of the episode.
 */

export type ShortcutAction =
  | "togglePlay"
  | "seekForward"
  | "seekBackward"
  | "nextTrack"
  | "previousTrack"
  | "toggleQueue"
  | "toggleMute"
  | "volumeUp"
  | "volumeDown"
  | "volumeUpLarge"
  | "volumeDownLarge"
  | "download";

const SEEK_SECONDS = 10;
const VOLUME_STEP = 0.05;
const VOLUME_STEP_LARGE = 0.25;

const isTypingTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName.toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select";
};

/** Keys the browser gives to the page; Ctrl with these must not be hijacked. */
const BROWSER_RESERVED = new Set([
  "r", "f", "w", "t", "n", "p", "l", "d", "o", "s", "h",
]);

export interface ShortcutHandlers {
  onTogglePlay: () => void;
  onSeekForward: () => void;
  onSeekBackward: () => void;
  onNextTrack: () => void;
  onPreviousTrack: () => void;
  onToggleQueue: () => void;
  onToggleMute: () => void;
  onVolumeChange: (delta: number) => void;
  onDownload: () => void;
  /** Shown when Ctrl+Arrow is pressed with nothing to skip to. */
  onNotify: (message: string) => void;
}

export function usePlayerShortcuts(handlers: ShortcutHandlers, enabled = true) {
  // Kept in a ref so re-renders of the player (every second, while the position
  // updates) do not attach and detach the listener.
  const ref = useRef(handlers);
  ref.current = handlers;

  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) return;

      // A modifier with any other key belongs to the browser or the OS.
      if (event.metaKey || event.altKey) return;

      const key = event.key;
      const lower = key.length === 1 ? key.toLowerCase() : key;

      // Ctrl is meaningful only for the arrow keys here; a bare Ctrl+letter is
      // a browser shortcut (new tab, bookmark, print…) and is left alone.
      if (event.ctrlKey && lower !== "ArrowRight" && lower !== "ArrowLeft" &&
          lower !== "ArrowUp" && lower !== "ArrowDown") {
        return;
      }

      const current = ref.current;
      const ctrl = event.ctrlKey;

      const run = (fn: () => void) => {
        event.preventDefault();
        fn();
      };

      switch (lower) {
        case " ":
        case "Spacebar":
          return run(current.onTogglePlay);
        case "k":
          return run(current.onTogglePlay);

        case "ArrowRight":
          return run(ctrl ? current.onNextTrack : current.onSeekForward);

        case "ArrowLeft":
          return run(ctrl ? current.onPreviousTrack : current.onSeekBackward);

        case "ArrowUp":
          return run(() => current.onVolumeChange(ctrl ? VOLUME_STEP_LARGE : VOLUME_STEP));

        case "ArrowDown":
          return run(() => current.onVolumeChange(ctrl ? -VOLUME_STEP_LARGE : -VOLUME_STEP));

        case "p":
          // Ctrl+P is the browser's print dialog.
          if (ctrl) return;
          return run(current.onToggleQueue);

        case "m":
          if (ctrl || BROWSER_RESERVED.has("m")) return;
          return run(current.onToggleMute);

        case "d":
          // Ctrl+D bookmarks the page.
          if (ctrl) return;
          return run(current.onDownload);

        default:
          break;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [enabled]);
}

/** Human-readable list for the help sheet. */
export const SHORTCUT_REFERENCE: {
  keys: string;
  description: string;
  action: ShortcutAction;
}[] = [
  { keys: "Space", description: "Play / pause", action: "togglePlay" },
  { keys: "K", description: "Play / pause", action: "togglePlay" },
  { keys: "→", description: `Forward ${SEEK_SECONDS} seconds`, action: "seekForward" },
  { keys: "←", description: `Back ${SEEK_SECONDS} seconds`, action: "seekBackward" },
  { keys: "Ctrl + →", description: "Next episode", action: "nextTrack" },
  { keys: "Ctrl + ←", description: "Previous episode", action: "previousTrack" },
  { keys: "↑", description: "Volume up", action: "volumeUp" },
  { keys: "↓", description: "Volume down", action: "volumeDown" },
  { keys: "Ctrl + ↑", description: "Volume up by 5 steps", action: "volumeUpLarge" },
  { keys: "Ctrl + ↓", description: "Volume down by 5 steps", action: "volumeDownLarge" },
  { keys: "M", description: "Mute / unmute", action: "toggleMute" },
  { keys: "P", description: "Open the playlist", action: "toggleQueue" },
  { keys: "D", description: "Download, or delete if already saved", action: "download" },
];

/**
 * Wires the shortcuts to the player. Kept separate from the component so the
 * mapping stays readable and the key handling stays testable.
 */
export function usePlayerShortcutBindings(options: {
  enabled: boolean;
  onDownload: () => void;
  onNotify: (message: string) => void;
}) {
  const {
    togglePlay, seekForward, seekBackward, nextTrack, prevTrack,
    setVolume, volume, toggleMute,
  } = usePlayer();

  const adjustVolume = useCallback(
    (delta: number) => {
      setVolume(Math.min(1, Math.max(0, Number((volume + delta).toFixed(2)))));
    },
    [setVolume, volume],
  );

  // nextTrack/prevTrack report whether they actually started something, which
  // is what lets a dead Ctrl+Arrow say so instead of doing nothing.
  const skipNext = useCallback(() => {
    if (!nextTrack()) options.onNotify("এর পরে আর কোনো অডিও নেই।");
  }, [nextTrack, options]);

  const skipPrevious = useCallback(() => {
    if (!prevTrack()) options.onNotify("এর আগে আর কোনো অডিও নেই।");
  }, [prevTrack, options]);

  return usePlayerShortcuts(
    {
      onTogglePlay: togglePlay,
      onSeekForward: seekForward,
      onSeekBackward: seekBackward,
      onNextTrack: skipNext,
      onPreviousTrack: skipPrevious,
      onToggleQueue: options.onNotify.bind(null, "__toggleQueue__"),
      onToggleMute: toggleMute,
      onVolumeChange: adjustVolume,
      onDownload: options.onDownload,
      onNotify: options.onNotify,
    },
    options.enabled,
  );
}