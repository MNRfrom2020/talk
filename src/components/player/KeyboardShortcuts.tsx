import React from "react";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SHORTCUT_REFERENCE, type ShortcutAction } from "@/hooks/use-player-shortcuts";

/**
 * Lists every keyboard shortcut. Reachable from a button in the expanded player
 * and from "?", so the shortcuts can be discovered without being remembered.
 */

const GROUPS: { title: string; actions: ShortcutAction[] }[] = [
  { title: "প্লে", actions: ["togglePlay", "seekForward", "seekBackward", "nextTrack", "previousTrack"] },
  { title: "শব্দ", actions: ["volumeUp", "volumeDown", "volumeUpLarge", "volumeDownLarge", "toggleMute"] },
  { title: "অন্যান্য", actions: ["toggleQueue", "download"] },
];

export interface ShortcutsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function KeyboardShortcutsDialog({ open, onOpenChange }: ShortcutsDialogProps) {
  const byAction = new Map(SHORTCUT_REFERENCE.map((entry) => [entry.action, entry]));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-headline">কিবোর্ড শর্টকাট</DialogTitle>
          <DialogDescription>
            অডিও চলাকালীন যেকোনো সময় ব্যবহার করতে পারবেন।
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          {GROUPS.map((group) => (
            <section key={group.title}>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {group.title}
              </h3>
              <ul className="space-y-1">
                {group.actions.map((action) => {
                  const entry = byAction.get(action);
                  if (!entry) return null;
                  return (
                    <li
                      key={action}
                      className="flex items-center justify-between gap-4 rounded-md px-2 py-1.5 text-sm"
                    >
                      <span className="text-muted-foreground">{entry.description}</span>
                      <ShortcutKeys keys={entry.keys} />
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** "Ctrl + →" renders as separate key caps, which is how shortcuts are shown. */
export function ShortcutKeys({ keys, className }: { keys: string; className?: string }) {
  const parts = keys.split(/\s*\+\s*/);
  return (
    <span className={cn("flex shrink-0 items-center gap-1", className)}>
      {parts.map((part, index) => (
        <React.Fragment key={`${part}-${index}`}>
          {index > 0 && <span className="text-xs text-muted-foreground">+</span>}
          <kbd className="inline-flex h-6 min-w-6 items-center justify-center rounded border border-border bg-muted px-1.5 text-xs font-medium">
            {part}
          </kbd>
        </React.Fragment>
      ))}
    </span>
  );
}

/** The small "?" trigger that opens the dialog. */
export function ShortcutsButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      aria-label="কিবোর্ড শর্টকাট দেখুন"
      title="কিবোর্ড শর্টকাট"
      className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-border text-sm font-semibold text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
    >
      ?
    </button>
  );
}