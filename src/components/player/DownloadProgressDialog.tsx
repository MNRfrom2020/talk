import { AlertCircle, CheckCircle2, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import type { BulkDownloadProgress } from "@/hooks/use-bulk-download";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Progress for a multi-episode download, with a way out.
 *
 * A playlist of twenty 30 MB episodes is a long wait with no visible feedback
 * and previously no way to stop, so both are shown here.
 *
 * Deliberately not closable by clicking outside or pressing Escape while the
 * download is running: an accidental dismissal would abandon the run without
 * the listener choosing to. Cancel is an explicit button.
 */

export interface DownloadProgressDialogProps {
  progress: BulkDownloadProgress;
  title: string;
  onCancel: () => void;
  onClose: () => void;
  /** Names the episodes that failed, for the finished state. */
  failedTitles?: string[];
}

export function DownloadProgressDialog({
  progress,
  title,
  onCancel,
  onClose,
  failedTitles = [],
}: DownloadProgressDialogProps) {
  const { status, completed, failed, skipped, total, currentTitle, loadedBytes, totalBytes } =
    progress;

  const finished = status !== "running" && status !== "idle";
  const done = completed + failed;

  // Two bars: one for how many episodes are finished, one for the bytes of the
  // episode in flight. A single bar would jump backwards at every new file.
  const filePercent =
    totalBytes && totalBytes > 0 ? Math.min(100, Math.round((loadedBytes / totalBytes) * 100)) : null;

  const statusLine = (() => {
    if (status === "cancelled") return "বাতিল করা হয়েছে। যা ডাউনলোড হয়েছে তা রাখা হয়েছে।";
    if (status === "failed" && failed > 0) {
      return `${completed}টি সংরক্ষিত, ${failed}টি ব্যর্থ।`;
    }
    if (status === "done") return "সব অডিও ডাউনলোড হয়েছে।";
    if (skipped > 0) return `${skipped}টি আগেই ডাউনলোড করা ছিল, বাদ দেওয়া হচ্ছে।`;
    return "ডাউনলোড চলছে…";
  })();

  return (
    <Dialog
      open={status !== "idle"}
      onOpenChange={(open) => {
        if (!open && finished) onClose();
      }}
    >
      <DialogContent
        // No corner close button: Cancel, or বন্ধ করুন once finished, is the
        // only way out, so a stray click cannot abandon a long download.
        hideCloseButton
        onEscapeKeyDown={(event) => {
          if (!finished) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (!finished) event.preventDefault();
        }}
        onClick={(event) => event.stopPropagation()}
        className="sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-headline">
            {finished ? (
              status === "done" ? (
                <CheckCircle2 className="h-5 w-5 text-primary" aria-hidden="true" />
              ) : (
                <AlertCircle
                  className={cn("h-5 w-5", status === "cancelled" ? "text-muted-foreground" : "text-destructive")}
                  aria-hidden="true"
                />
              )
            ) : null}
            {finished
              ? status === "done"
                ? "ডাউনলোড সম্পন্ন"
                : status === "cancelled"
                  ? "ডাউনলোড বাতিল"
                  : "আংশিক ডাউনলোড"
              : "ডাউনলোড চলছে"}
          </DialogTitle>
          <DialogDescription>{statusLine}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-sm">
              <span className="truncate pr-2 text-muted-foreground">
                {currentTitle ?? title}
              </span>
              <span className="shrink-0 tabular-nums">
                {total > 0 && (
                  <>
                    {done} / {total}
                  </>
                )}
              </span>
            </div>

            <Progress
              value={total > 0 ? Math.round((done / total) * 100) : 0}
              className="h-2"
              aria-label="অডিও ডাউনলোডের অগ্রগতি"
            />
          </div>

          {/* The current file's own progress. Only meaningful while running and
              only when the server sent a Content-Length. */}
          {!finished && filePercent !== null && (
            <div className="space-y-1">
              <Progress value={filePercent} className="h-1" aria-label="বর্তমান ফাইলের অগ্রগতি" />
              <p className="text-right text-xs tabular-nums text-muted-foreground">
                {formatBytes(loadedBytes)}
                {totalBytes ? ` / ${formatBytes(totalBytes)}` : " / অজানা"}
              </p>
            </div>
          )}

          {failedTitles.length > 0 && (
            <div className="max-h-24 overflow-y-auto rounded-md bg-muted/50 p-2 text-xs text-muted-foreground">
              <p className="mb-1 font-medium text-foreground">ডাউনলোড হয়নি:</p>
              <ul className="space-y-0.5">
                {failedTitles.map((name) => (
                  <li key={name} className="truncate">
                    • {name}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex justify-end gap-2">
            {!finished ? (
              <Button variant="outline" onClick={onCancel}>
                বাতিল করুন
              </Button>
            ) : (
              <Button onClick={onClose}>
                <X className="mr-1.5 h-4 w-4" aria-hidden="true" />
                বন্ধ করুন
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
