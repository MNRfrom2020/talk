import { useEffect, useRef } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import PodcastCover from "@/components/podcasts/PodcastCover";
import {
  formatBytes,
  formatPodcastCredits,
  formatRelativeTime,
  toBengaliDigits,
} from "@/lib/format";
import type { DownloadedAudioRecord } from "@/lib/idb";

/**
 * The list of downloads, as a table on a wide screen and as cards on a phone.
 *
 * The keyboard shortcuts are here rather than on the page because they must not
 * fire while someone is typing in a field, and a list that owns its own
 * selection can scope the keys to itself.
 */

interface StorageListProps {
  records: DownloadedAudioRecord[];
  selected: Set<string>;
  onToggle: (id: string) => void;
  onSelectAll: () => void;
  onRequestDelete: (ids: string[]) => void;
  deleting: boolean;
  selectedBytes: number;
}

const isMac = () =>
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

export function StorageList({
  records,
  selected,
  onToggle,
  onSelectAll,
  onRequestDelete,
  deleting,
  selectedBytes,
}: StorageListProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      // Never steal Ctrl+A from a text field, and never act while the listener
      // is typing a name into a form elsewhere on the page.
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      const accel = isMac() ? event.metaKey : event.ctrlKey;
      if (accel && event.key.toLowerCase() === "a") {
        event.preventDefault();
        onSelectAll();
        return;
      }
      if (event.key === "Escape" && selected.size) {
        event.preventDefault();
        onSelectAll();
        return;
      }
      if ((event.key === "Delete" || event.key === "Backspace") && selected.size) {
        event.preventDefault();
        if (!deleting) onRequestDelete([...selected]);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onSelectAll, onRequestDelete, selected, deleting]);

  if (!records.length) {
    return (
      <p className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
        কোনো ডাউনলোড নেই।
      </p>
    );
  }

  const allSelected = selected.size === records.length;
  const headerCheckbox = (
    <Checkbox
      checked={allSelected}
      aria-label="সব নির্বাচন করুন"
      onCheckedChange={onSelectAll}
      className="mt-0.5"
    />
  );

  return (
    <div ref={containerRef}>
      {selected.size > 0 && (
        <output
          className="sticky top-0 z-10 mb-3 flex flex-wrap items-center justify-between gap-3 rounded-md border border-primary/30 bg-primary/10 px-3 py-2"
        >
          <p className="text-sm">
            <span className="font-semibold tabular-nums">{toBengaliDigits(selected.size)}</span>টি নির্বাচিত ·{" "}
            <span className="tabular-nums">{formatBytes(selectedBytes)}</span>
          </p>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" onClick={onSelectAll}>
              বাতিল
            </Button>
            <Button size="sm" variant="destructive" onClick={() => onRequestDelete([...selected])} disabled={deleting}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              মুছে ফেলুন
            </Button>
          </div>
        </output>
      )}

      {/* Phone: one card per file, because a six-column table cannot shrink
          into a 360px screen without either scrolling sideways or hiding the
          column that matters. */}
      <ul className="space-y-2 md:hidden">
        {records.map((record) => {
          const id = record.podcast.id;
          const isSelected = selected.has(id);
          return (
            <li
              key={id}
              className={`flex gap-3 rounded-lg border p-3 ${
                isSelected ? "border-primary bg-primary/5" : "border-border"
              }`}
            >
              <Checkbox
                checked={isSelected}
                aria-label={`${record.podcast.title} নির্বাচন করুন`}
                onCheckedChange={() => onToggle(id)}
                className="mt-1"
              />
              <PodcastCover podcast={record.podcast} alt={record.podcast.title} className="h-14 w-14 shrink-0 rounded" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{record.podcast.title}</p>
                <p className="min-w-0 truncate text-xs text-muted-foreground">
                  {formatPodcastCredits(
                    record.podcast.artist,
                    record.podcast.platforms,
                  ) || "—"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                  {formatBytes(record.sizeBytes)} ·{" "}
                  {record.completed
                    ? "শুনা শেষ"
                    : record.lastPlayedAt !== null
                      ? `শেষ শোনা ${formatRelativeTime(record.lastPlayedAt)}`
                      : "কখনো শোনা হয়নি"}
                </p>
              </div>
              <Button
                size="icon"
                variant="ghost"
                aria-label={`${record.podcast.title} মুছে ফেলুন`}
                disabled={deleting}
                onClick={() => onRequestDelete([id])}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </Button>
            </li>
          );
        })}
      </ul>

      {/* Desktop: a real table, so the columns line up and a screen reader can
          read a row across. */}
      <div className="hidden overflow-hidden rounded-lg border border-border md:block">
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">ডাউনলোড করা অডিও, সাইজ ও শোনার সময় অনুযায়ী</caption>
          <thead className="bg-muted/50">
            <tr>
              <th scope="col" className="w-10 p-3">
                {headerCheckbox}
              </th>
              <th scope="col" className="p-3 text-left font-medium">
                অডিও
              </th>
              <th scope="col" className="w-24 p-3 text-right font-medium">
                সাইজ
              </th>
              <th scope="col" className="w-36 p-3 text-left font-medium">
                ডাউনলোড
              </th>
              <th scope="col" className="w-40 p-3 text-left font-medium">
                শেষ শোনা
              </th>
              <th scope="col" className="w-12 p-3">
                <span className="sr-only">মুছুন</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {records.map((record) => {
              const id = record.podcast.id;
              const isSelected = selected.has(id);
              return (
                <tr
                  key={id}
                  className={isSelected ? "bg-primary/5" : "hover:bg-muted/30"}
                >
                  <td className="p-3">
                    <Checkbox
                      checked={isSelected}
                      aria-label={`${record.podcast.title} নির্বাচন করুন`}
                      onCheckedChange={() => onToggle(id)}
                    />
                  </td>
                  <td className="p-3">
                    <div className="flex items-center gap-3">
                      <PodcastCover podcast={record.podcast} alt={record.podcast.title} className="h-10 w-10 shrink-0 rounded" />
                      <div className="min-w-0">
                        <p className="truncate font-medium">{record.podcast.title}</p>
                        <p className="min-w-0 truncate text-xs text-muted-foreground">
                          {formatPodcastCredits(
                            record.podcast.artist,
                            record.podcast.platforms,
                          ) || "—"}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="p-3 text-right tabular-nums">{formatBytes(record.sizeBytes)}</td>
                  <td className="p-3 text-muted-foreground">
                    {formatRelativeTime(record.downloadedAt)}
                  </td>
                  <td className="p-3">
                    {record.completed ? (
                      <span className="text-emerald-600 dark:text-emerald-400">শুনা শেষ</span>
                    ) : record.lastPlayedAt !== null ? (
                      formatRelativeTime(record.lastPlayedAt)
                    ) : (
                      <span className="text-muted-foreground">শোনা হয়নি</span>
                    )}
                  </td>
                  <td className="p-3">
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`${record.podcast.title} মুছে ফেলুন`}
                      disabled={deleting}
                      onClick={() => onRequestDelete([id])}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}