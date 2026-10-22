import { usePlayerAnnouncer } from "@/hooks/use-player-announcer";

/**
 * A single polite live region for playback events.
 *
 * One region for everything, rather than one per control, because several
 * regions updating at once makes a screen reader talk over itself. `atomic` is
 * set so the whole sentence is read rather than the changed word alone, and
 * `assertive` is avoided so a new track never interrupts a sentence in progress.
 */
export default function PlayerAnnouncer() {
  const announcement = usePlayerAnnouncer();

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className="sr-only"
    >
      {announcement}
    </div>
  );
}
