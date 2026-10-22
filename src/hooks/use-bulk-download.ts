import { useCallback, useRef, useState } from "react";
import { fetchAudioBlob } from "@/lib/audio-download";
import { getDownloadedPodcastIds, saveAudio } from "@/lib/idb";
import { isQuotaExceeded, mayPersistSilently, requestPersistentStorage } from "@/lib/storage-usage";
import type { Podcast } from "@/lib/types";

/**
 * Downloads a set of episodes one after another, reporting progress and
 * staying cancellable.
 *
 * Two decisions worth knowing about:
 *
 *  - Sequential, not parallel. Episodes are 25-50 MB each; firing twenty of
 *    them at once would fill the device's connection, thrash memory and make
 *    every one of them fail. One at a time is slower but completes.
 *  - A cancelled run keeps what it already saved. Half an hour of downloading
 *    is not worth discarding because the listener wanted to leave, and each
 *    episode is usable on its own.
 */

export type BulkDownloadStatus = "idle" | "running" | "done" | "cancelled" | "failed";

export interface BulkDownloadProgress {
  status: BulkDownloadStatus;
  /** Finished episodes, saved to the device. */
  completed: number;
  /** Episodes in this run that failed. */
  failed: number;
  /** Episodes skipped because they were already on the device. */
  skipped: number;
  total: number;
  currentTitle: string | null;
  /** Bytes of the current episode, and its total when the server says. */
  loadedBytes: number;
  totalBytes: number | null;
  /**
   * Set once the device reports it is out of room. The run stops rather than
   * failing the remaining twenty episodes one at a time with the same cause,
   * and the caller sends the listener to the storage screen, which is the only
   * place the answer to "what now" lives.
   */
  outOfSpace: boolean;
}

const IDLE: BulkDownloadProgress = {
  status: "idle",
  completed: 0,
  failed: 0,
  skipped: 0,
  total: 0,
  currentTitle: null,
  loadedBytes: 0,
  totalBytes: null,
  outOfSpace: false,
};

export function useBulkDownload() {
  const [progress, setProgress] = useState<BulkDownloadProgress>(IDLE);
  const controllerRef = useRef<AbortController | null>(null);
  // Read inside the async loop; a ref avoids re-creating the callback on every
  // progress tick, which would restart dependent effects.
  const progressRef = useRef(progress);
  progressRef.current = progress;

  const cancel = useCallback(() => {
    controllerRef.current?.abort();
  }, []);

  const reset = useCallback(() => setProgress(IDLE), []);

  // Asked once per run, after the first file lands, so the browser knows the
  // origin is genuinely storing something worth keeping.
  let persistRequested = false;

  const requestPersistenceOnce = () => {
    if (persistRequested) return;
    persistRequested = true;
    if (!mayPersistSilently()) return;
    void requestPersistentStorage();
  };

  const start = useCallback(async (podcasts: Podcast[]) => {
    if (podcasts.length === 0) return null;

    const already = await getDownloadedPodcastIds();
    const pending = podcasts.filter((podcast) => !already.includes(podcast.id));
    const skipped = podcasts.length - pending.length;

    const controller = new AbortController();
    controllerRef.current = controller;

    setProgress({
      status: "running",
      completed: 0,
      failed: 0,
      skipped,
      total: pending.length,
      currentTitle: null,
      loadedBytes: 0,
      totalBytes: null,
      outOfSpace: false,
    });

    let completed = 0;
    let failed = 0;
    let outOfSpace = false;

    for (let index = 0; index < pending.length; index++) {
      const podcast = pending[index];

      if (controller.signal.aborted) break;

      setProgress((prev) => ({
        ...prev,
        currentTitle: podcast.title,
        loadedBytes: 0,
        totalBytes: null,
      }));

      try {
        const blob = await fetchAudioBlob(podcast, {
          signal: controller.signal,
          onProgress: (loadedBytes, totalBytes) => {
            setProgress((prev) =>
              // A tick can arrive after the episode changed or the run ended;
              // ignoring those keeps the readout from flickering backwards.
              prev.status === "running" && prev.currentTitle === podcast.title
                ? { ...prev, loadedBytes, totalBytes }
                : prev,
            );
          },
        });

        // Cancelled midway: saveAudio must not run, or the half-written entry
        // would look like a finished download.
        if (controller.signal.aborted) break;

        await saveAudio(podcast, blob);
        completed++;
        requestPersistenceOnce();
      } catch (error) {
        // A cancellation is not a failure to report back as one.
        if (error instanceof DOMException && error.name === "AbortError") break;

        // Out of room is not a bad file and not a bad mirror, so it must not be
        // counted as one: the remaining episodes would fail identically and the
        // listener would be told the server is at fault.
        if (isQuotaExceeded(error)) {
          outOfSpace = true;
          console.warn("Device is out of storage space:", error);
          break;
        }

        console.error(`Failed to download ${podcast.title}:`, error);
        failed++;
      }

      setProgress((prev) => ({
        ...prev,
        completed,
        failed,
        loadedBytes: 0,
        totalBytes: null,
        currentTitle: null,
      }));
    }

    const cancelled = controller.signal.aborted;
    controllerRef.current = null;

    setProgress((prev) => ({
      ...prev,
      // Running out of room is its own outcome: not a failure, but not a
      // success either, and the UI offers a way out instead of a bare number.
      status: cancelled ? "cancelled" : outOfSpace ? "failed" : failed > 0 ? "failed" : "done",
      currentTitle: null,
      loadedBytes: 0,
      totalBytes: null,
      outOfSpace,
    }));

    return { completed, failed, skipped, cancelled, outOfSpace, total: pending.length };
  }, []);

  return { progress, start, cancel, reset, isRunning: progress.status === "running" };
}

export { formatBytes } from "@/lib/format";
