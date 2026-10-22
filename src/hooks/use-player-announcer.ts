import { useEffect, useRef, useState } from "react";
import { usePlayer } from "@/context/PlayerContext";

/**
 * Tells a screen reader what the player is doing.
 *
 * A sighted listener sees the artwork, the title and the pause button, so a
 * track change is obvious. A screen-reader user hears none of that: the whole
 * page is silent, and without this they have no idea an episode started, ended
 * or failed. Everything here goes through one polite live region.
 *
 * `polite` rather than `assertive` on purpose — an assertive region interrupts
 * whatever is being read, and a new track arriving while someone is mid
 * sentence should wait its turn.
 *
 * The messages are written for listening rather than for display, so they name
 * the state in words: "playing", "paused", "loading".
 */

export function usePlayerAnnouncer() {
  const { currentTrack, isPlaying, isBuffering, playbackError } = usePlayer();
  const [announcement, setAnnouncement] = useState("");
  // Tracks what was said last so the same message is not re-announced. Without
  // this, React would rewrite identical text on every render and some screen
  // readers would repeat it.
  const lastSpoken = useRef("");

  useEffect(() => {
    // An error is the most urgent thing that can happen, so it goes first.
    if (playbackError) {
      const message = `ত্রুটি। ${playbackError}`;
      if (message !== lastSpoken.current) {
        lastSpoken.current = message;
        setAnnouncement(message);
      }
      return;
    }

    if (!currentTrack) {
      if (lastSpoken.current !== "") {
        lastSpoken.current = "";
        setAnnouncement("");
      }
      return;
    }

    // The position is deliberately left out. Announcing it would repeat the
    // title every second and drown out everything else on the page. A listener
    // who wants the position can ask for it, or read it from the visible
    // readout which is in the accessibility tree.
    const message = isBuffering
      ? `${currentTrack.title} লোড হচ্ছে`
      : isPlaying
        ? `এখন চলছে: ${currentTrack.title}`
        : `বন্ধ: ${currentTrack.title}`;

    if (message !== lastSpoken.current) {
      lastSpoken.current = message;
      setAnnouncement(message);
    }
  }, [currentTrack, isPlaying, isBuffering, playbackError]);

  return announcement;
}
