import { useMemo, useState } from "react";
import { Trash2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StorageSummary } from "@/components/storage/StorageSummary";
import { StorageList } from "@/components/storage/StorageList";
import type { useStorageManager } from "@/hooks/use-storage-manager";
import type { StorageSort } from "@/hooks/use-storage-manager";
import type { DownloadedAudioRecord } from "@/lib/idb";
import { useToast } from "@/hooks/use-toast";
import { formatBytes, toBengaliDigits } from "@/lib/format";

/**
 * Where the listener finds out what is on their device, and frees some of it.
 *
 * The screen answers three questions in order: how much am I using, what is it,
 * and what can I do. The quick actions sit above the list because "clear the
 * stuff I have not heard in a month" is what someone opens this page for, and
 * making them select twelve rows to get it would lose them.
 */

const NEVER_PLAYED_DAYS = 30;
const STALE_DAYS = 60;
const CLEANUP_STALE = "cleanup-stale";
const CLEANUP_NEVER = "cleanup-never";

interface PendingDelete {
  records: DownloadedAudioRecord[];
  /** True when the caller used a quick action rather than picking rows. */
  isQuickAction: boolean;
}

interface StorageManagerProps {
  /**
   * Passed in rather than created here: the summary bar on the files tab needs
   * the same records, and a second hook instance would mean a second read of
   * every blob and a second subscription to the same change events.
   */
  manager: ReturnType<typeof useStorageManager>;
  requesting: boolean;
  onRequestPersistence: () => void;
}

export function StorageManager({
  manager,
  requesting,
  onRequestPersistence,
}: StorageManagerProps) {
  const {
    records,
    totals,
    quota,
    loading,
    deleting,
    selected,
    selectedBytes,
    sort,
    setSort,
    toggle,
    selectAll,
    remove,
    staleRecords,
    neverPlayedRecords,
  } = manager;

  const { toast } = useToast();
  const [pending, setPending] = useState<PendingDelete | null>(null);

  const stale = useMemo(() => staleRecords(STALE_DAYS), [staleRecords]);
  const neverPlayed = useMemo(
    () => neverPlayedRecords(NEVER_PLAYED_DAYS),
    [neverPlayedRecords],
  );

  const staleBytes = useMemo(
    () => stale.reduce((sum, record) => sum + record.sizeBytes, 0),
    [stale],
  );
  const neverPlayedBytes = useMemo(
    () => neverPlayed.reduce((sum, record) => sum + record.sizeBytes, 0),
    [neverPlayed],
  );

  const askToDelete = (list: DownloadedAudioRecord[], isQuickAction = false) => {
    if (!list.length) return;
    setPending({ records: list, isQuickAction });
  };

  const confirmDelete = async () => {
    if (!pending) return;
    const count = pending.records.length;
    const bytes = pending.records.reduce((sum, record) => sum + record.sizeBytes, 0);
    const ids = pending.records.map((record) => record.podcast.id);
    setPending(null);

    await remove(ids);

    toast({
      title: `${toBengaliDigits(count)}টি ফাইল মোছা হয়েছে`,
      description: `${formatBytes(bytes)} জায়গা ফাঁকা হয়েছে। অডিওগুলো লাইব্রেরিতে আছে।`,
    });
  };

  const handleSortChange = (value: string) => {
    if (value === CLEANUP_STALE) {
      askToDelete(stale, true);
      return;
    }
    if (value === CLEANUP_NEVER) {
      askToDelete(neverPlayed, true);
      return;
    }
    setSort(value as StorageSort);
  };

  if (loading) {
    return (
      <div className="space-y-3">
        <div className="h-32 animate-pulse rounded-lg bg-muted/40" />
        <div className="h-64 animate-pulse rounded-lg bg-muted/30" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <StorageSummary
        totals={totals}
        quota={quota}
        onRequestPersistence={onRequestPersistence}
        requesting={requesting}
      />

      {totals.pendingBackfill > 0 && (
        <p className="text-xs text-muted-foreground">
          {toBengaliDigits(totals.pendingBackfill)}টি পুরোনো ফাইলের তথ্য এখনও হিসাব হচ্ছে। সাইজ দেখা যাবে,
          তারিখ নাও দেখা যেতে পারে।
        </p>
      )}

      {records.length > 0 && (
        <div className="flex min-w-0 flex-nowrap items-center gap-2">
          <span className="shrink-0 whitespace-nowrap text-sm text-muted-foreground">
            সাজান
          </span>
          <Select value={sort} onValueChange={handleSortChange}>
            <SelectTrigger className="h-9 w-auto min-w-0 flex-1" aria-label="তালিকা সাজান">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="size">সবচেয়ে বড় আগে</SelectItem>
              <SelectItem value="oldest">সবচেয়ে পুরোনো আগে</SelectItem>
              <SelectItem value="stale">অনেকদিন শোনা হয়নি</SelectItem>
              <SelectItem value="az">নাম অনুসারে</SelectItem>
              <SelectSeparator />
              <SelectItem value={CLEANUP_STALE} disabled={!stale.length}>
                {`${toBengaliDigits(STALE_DAYS)} দিনে শোনা হয়নি (${toBengaliDigits(stale.length)})`}
                {staleBytes > 0 ? ` · ${formatBytes(staleBytes)}` : ""}
              </SelectItem>
              <SelectItem value={CLEANUP_NEVER} disabled={!neverPlayed.length}>
                {`${toBengaliDigits(NEVER_PLAYED_DAYS)} দিনে কখনো শোনা হয়নি (${toBengaliDigits(neverPlayed.length)})`}
                {neverPlayedBytes > 0 ? ` · ${formatBytes(neverPlayedBytes)}` : ""}
              </SelectItem>
            </SelectContent>
          </Select>
          <Button
            variant="destructive"
            size="sm"
            className="shrink-0"
            disabled={!records.length || deleting}
            onClick={() => askToDelete(records, true)}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            সব মুছুন
          </Button>
        </div>
      )}

      <StorageList
        records={records}
        selected={selected}
        onToggle={toggle}
        onSelectAll={selectAll}
        onRequestDelete={(ids) =>
          askToDelete(records.filter((record) => ids.includes(record.podcast.id)))
        }
        deleting={deleting}
        selectedBytes={selectedBytes}
      />

      {records.length > 0 && (
        <p className="text-xs text-muted-foreground">
          ফাইল মুছলে শুধু অফলাইন কপি যায় — অডিও লাইব্রেরি, প্লেলিস্ট ও শোনার ইতিহাস অপরিবর্তিত থাকে।
        </p>
      )}

      <ConfirmDeleteDialog
        pending={pending}
        onCancel={() => setPending(null)}
        onConfirm={confirmDelete}
        deleting={deleting}
      />
    </div>
  );
}

function ConfirmDeleteDialog({
  pending,
  onCancel,
  onConfirm,
  deleting,
}: {
  pending: PendingDelete | null;
  onCancel: () => void;
  onConfirm: () => void;
  deleting: boolean;
}) {
  const count = pending?.records.length ?? 0;
  const bytes = pending?.records.reduce((sum, record) => sum + record.sizeBytes, 0) ?? 0;

  return (
    <AlertDialog open={Boolean(pending)} onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {toBengaliDigits(count)}টি ফাইল মুছে ফেলবেন?
          </AlertDialogTitle>
          <AlertDialogDescription>
            {formatBytes(bytes)} জায়গা ফাঁকা হবে।
            <span className="mt-2 block">
              ফাইল মুছলে অডিও লাইব্রেরি, প্লেলিস্ট ও শোনার ইতিহাস থেকে যাবে — শুধু অফলাইন
              কপি চলে যাবে। পরে আবার ডাউনলোড করা যাবে।
            </span>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleting}>বাতিল</AlertDialogCancel>
          <AlertDialogAction disabled={deleting} onClick={onConfirm}>
            {deleting ? "মুছে ফেলছে…" : "মুছে ফেলুন"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}