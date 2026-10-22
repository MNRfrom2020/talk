import { useCallback, useEffect, useMemo, useState } from "react";
import {
  deleteAudios,
  getDownloadedRecords,
  type DownloadedAudioRecord,
} from "@/lib/idb";
import { subscribeToDownloads } from "@/lib/download-events";
import {
  readStorageQuota,
  requestPersistentStorage,
  type StorageQuota,
} from "@/lib/storage-usage";

export type StorageSort = "size" | "oldest" | "stale" | "az";

export interface StorageTotals {
  /** Sum of the measured file sizes. Ours only, and exact. */
  downloadBytes: number;
  fileCount: number;
  /** Files whose metadata is still being recovered from the blob. */
  pendingBackfill: number;
  /** Records that cannot say when they were played. */
  unknownLastPlayed: number;
}

const EMPTY_TOTALS: StorageTotals = {
  downloadBytes: 0,
  fileCount: 0,
  pendingBackfill: 0,
  unknownLastPlayed: 0,
};

export function useStorageManager() {
  const [records, setRecords] = useState<DownloadedAudioRecord[]>([]);
  const [quota, setQuota] = useState<StorageQuota | null>(null);
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sort, setSort] = useState<StorageSort>("size");

  const load = useCallback(async () => {
    const [next, nextQuota] = await Promise.all([
      getDownloadedRecords(),
      readStorageQuota(),
    ]);
    setRecords(next);
    setQuota(nextQuota);
    setLoading(false);
  }, []);

  // The events already exist for the downloaded badge, so the totals follow a
  // delete in another tab instead of waiting for a reload. Polling this table
  // would mean reading every blob again, since the sizes live beside them.
  // subscribeToDownloads runs the callback once on mount, which covers the
  // first load, so a separate effect would only double the work.
  useEffect(() => subscribeToDownloads(() => void load(), () => void load()), [load]);

  // A selection can outlive the file it refers to when a file is deleted in
  // another tab, and a stale id would turn into a delete of nothing later.
  useEffect(() => {
    setSelected((prev) => {
      if (!prev.size) return prev;
      const present = new Set(records.map((record) => record.podcast.id));
      const next = new Set([...prev].filter((id) => present.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [records]);

  const totals = useMemo<StorageTotals>(() => {
    if (!records.length) return EMPTY_TOTALS;
    return {
      downloadBytes: records.reduce((sum, record) => sum + record.sizeBytes, 0),
      fileCount: records.length,
      pendingBackfill: records.filter((record) => record.needsBackfill).length,
      unknownLastPlayed: records.filter((record) => record.lastPlayedAt === null).length,
    };
  }, [records]);

  const sorted = useMemo(() => {
    const copy = [...records];
    switch (sort) {
      case "oldest":
        // A file with no date cannot claim to be oldest, so it sorts last
        // rather than to the top.
        copy.sort(
          (a, b) =>
            (a.downloadedAt ?? Number.POSITIVE_INFINITY) -
            (b.downloadedAt ?? Number.POSITIVE_INFINITY),
        );
        break;
      case "stale":
        // Never-played files are the ones most worth clearing, so they lead.
        // Ranking them as infinitely stale would hide them behind everything
        // else and make the "not heard in a while" sort useless.
        copy.sort((a, b) => {
          const rank = (value: number | null) => (value === null ? -1 : 1);
          const byHeard = rank(a.lastPlayedAt) - rank(b.lastPlayedAt);
          if (byHeard !== 0) return byHeard;
          return (a.lastPlayedAt ?? 0) - (b.lastPlayedAt ?? 0);
        });
        break;
      case "az":
        copy.sort((a, b) => a.podcast.title.localeCompare(b.podcast.title));
        break;
      case "size":
        copy.sort((a, b) => b.sizeBytes - a.sizeBytes);
        break;
    }
    return copy;
  }, [records, sort]);

  const toggle = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const selectAll = useCallback(() => {
    setSelected((prev) => (prev.size ? new Set() : new Set(records.map((r) => r.podcast.id))));
  }, [records]);

  const clearSelection = useCallback(() => setSelected(new Set()), []);

  const remove = useCallback(async (ids: string[]) => {
    if (!ids.length) return;
    setDeleting(true);
    try {
      await deleteAudios(ids);
      setSelected((prev) => {
        const next = new Set(prev);
        for (const id of ids) next.delete(id);
        return next;
      });
      // The delete event reloads the list, but the quota is separate state and
      // the browser will not report the freed bytes until the write settles.
      await load();
    } finally {
      setDeleting(false);
    }
  }, [load]);

  const selectedRecords = useMemo(
    () => records.filter((record) => selected.has(record.podcast.id)),
    [records, selected],
  );

  const selectedBytes = useMemo(
    () => selectedRecords.reduce((sum, record) => sum + record.sizeBytes, 0),
    [selectedRecords],
  );

  /** Groups a bulk clean-up needs: heard long ago, or never heard at all. */
  const staleRecords = useCallback(
    (minDays: number) => {
      const cutoff = Date.now() - minDays * 24 * 60 * 60 * 1000;
      return records.filter(
        (record) => record.lastPlayedAt !== null && record.lastPlayedAt < cutoff,
      );
    },
    [records],
  );

  const neverPlayedRecords = useCallback(
    (minDays: number) => {
      const cutoff = Date.now() - minDays * 24 * 60 * 60 * 1000;
      return records.filter(
        (record) =>
          record.lastPlayedAt === null &&
          // A file with no download date cannot be old enough to judge.
          record.downloadedAt !== null &&
          record.downloadedAt < cutoff,
      );
    },
    [records],
  );

  const askForPersistence = useCallback(async () => {
    const next = await requestPersistentStorage();
    setQuota(await readStorageQuota());
    return next;
  }, []);

  return {
    records: sorted,
    totals,
    quota,
    loading,
    deleting,
    selected,
    selectedRecords,
    selectedBytes,
    sort,
    setSort,
    toggle,
    selectAll,
    clearSelection,
    remove,
    reload: load,
    staleRecords,
    neverPlayedRecords,
    askForPersistence,
  };
}