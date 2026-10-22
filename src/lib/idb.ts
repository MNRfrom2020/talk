
import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Podcast } from "./types";
import { announceDownloadChange } from "./download-events";

const DB_NAME = "audio-db";
const DB_VERSION = 3;
const LEGACY_STORE_NAME = "audios";
const STORE_NAME = "audios_v2";

/**
 * What the storage screen needs to know about a download without opening the
 * file.
 *
 * These four live here rather than being joined in from the playback progress
 * and listening history databases, because both of those lose data: progress
 * expires after 30 days and history is trimmed to the last 50 episodes. An
 * episode downloaded six months ago and never played again would have had no
 * record to answer "when was this last heard" from, which is exactly the
 * question the storage screen is asked to answer.
 */
export interface DownloadMeta {
  /** Blob length at download time. Backfilled for pre-v3 records. */
  sizeBytes: number;
  downloadedAt: number;
  /** Last time this episode was actually played, or null if never. */
  lastPlayedAt: number | null;
  /** Set when playback reached the end, which the progress store cannot say. */
  completed: boolean;
}

/**
 * The stored shape is partial: a record written before v3 has no `meta` at all,
 * and a record mid-backfill has some fields but not others.
 */
interface StoredDownloadMeta {
  sizeBytes?: number;
  downloadedAt?: number | null;
  lastPlayedAt?: number | null;
  completed?: boolean;
}

interface AudioDB extends DBSchema {
  [LEGACY_STORE_NAME]: {
    key: string;
    value: {
      podcast: Podcast;
      blob: Blob;
    };
  };
  [STORE_NAME]: {
    key: string;
    value: {
      id: string;
      podcast: Podcast;
      blob: Blob;
      // Absent on records written before v3; see backfillDownloadMeta.
      meta?: StoredDownloadMeta;
    };
  };
}

let dbPromise: Promise<IDBPDatabase<AudioDB>> | null = null;

const getDb = () => {
  if (typeof window === "undefined") {
    // Return a dummy object or null on the server
    return null;
  }
  if (!dbPromise) {
    dbPromise = openDB<AudioDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "id" });
        }
      },
    });
  }
  return dbPromise;
};

/**
 * Fills in the metadata that v3 added, for downloads made before it existed.
 *
 * The size is the one field that can be recovered exactly and cheaply: the blob
 * is already sitting in the record, so `blob.size` is a property read rather
 * than another download. The other three are unknowable for an old file and are
 * recorded as unknown rather than guessed — `downloadedAt` is left null so the
 * screen can say "unknown" instead of implying the file arrived today.
 *
 * Runs once, lazily, the first time the storage screen asks for a total.
 */
let backfillPromise: Promise<void> | null = null;

export function backfillDownloadMeta(): Promise<void> {
  if (backfillPromise) return backfillPromise;

  backfillPromise = (async () => {
    const db = getDb();
    if (!db) return;
    const dbInstance = await db;

    const openSafeCursor = async (db: IDBPDatabase<AudioDB>) => {
      try {
        return await db.transaction(STORE_NAME, "readwrite").store.openCursor();
      } catch {
        // A read-write cursor can be refused, e.g. when another tab holds the
        // store open. The screen then shows undated rows instead of failing.
        return null;
      }
    };

    const cursor = await openSafeCursor(dbInstance);
    if (!cursor) return;

    // The blob is deliberately left in place: rewriting a record means
    // re-serialising the file, and reading every download back would be slow
    // and could fail on a large library for no gain.
    const stale: string[] = [];
    for await (const record of cursor) {
      if (record?.value.meta?.sizeBytes !== undefined) continue;
      stale.push(record.key);
    }
    if (!stale.length) return;

    const tx = dbInstance.transaction(STORE_NAME, "readwrite");
    await Promise.all(
      stale.map(async (id) => {
        const record = await tx.store.get(id);
        if (!record) return;
        await tx.store.put({
          ...record,
          meta: {
            sizeBytes: record.blob?.size ?? 0,
            downloadedAt: null,
            lastPlayedAt: null,
            completed: false,
            ...record.meta,
          },
        });
      }),
    );
    await tx.done;
  })().catch((error) => {
    console.error("Download metadata backfill failed:", error);
    // Allow a retry on the next visit rather than caching the failure forever.
    backfillPromise = null;
  });

  return backfillPromise;
}

async function fetchAsBase64(url: string): Promise<string | null> {
  if (!url) return null;
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const blob = await response.blob();
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.readAsDataURL(blob);
    });
  } catch (error) {
    console.error("Failed to fetch image as base64", error);
    return null;
  }
}

export interface SaveAudioOptions {
  /** Carried over so a re-download does not reset what is already known. */
  meta?: Partial<StoredDownloadMeta>;
}

export async function saveAudio(podcast: Podcast, blob: Blob, options: SaveAudioOptions = {}) {
  const db = getDb();
  if (!db) return;
  const dbInstance = await db;
  
  // Try to fetch cover art and save it offline inside the podcast metadata
  const updatedPodcast = { ...podcast };
  if (podcast.coverArt && !podcast.coverArt.startsWith('data:')) {
    const base64Cover = await fetchAsBase64(podcast.coverArt);
    if (base64Cover) {
      updatedPodcast.coverArt = base64Cover;
    }
  }

  // blob.size is exact and free, unlike anything measured from a response
  // header, so the storage total never drifts from what is actually stored.
  await dbInstance.put(STORE_NAME, {
    id: podcast.id,
    podcast: updatedPodcast,
    blob,
    meta: {
      sizeBytes: blob.size,
      downloadedAt: Date.now(),
      lastPlayedAt: null,
      completed: false,
      ...options.meta,
    },
  });

  // Everything that shows a downloaded badge subscribes to this instead of
  // polling IndexedDB, so a download is reflected immediately rather than up
  // to three seconds later.
  announceDownloadChange({ type: "added", podcastId: podcast.id });
}

export async function getAudio(podcastId: string): Promise<Blob | null> {
  const db = getDb();
  if (!db) return null;
  const dbInstance = await db;
  const result = await dbInstance.get(STORE_NAME, podcastId);
  if (result?.blob) {
    return result.blob;
  }

  if (dbInstance.objectStoreNames.contains(LEGACY_STORE_NAME)) {
    const legacyResult = await dbInstance.get(LEGACY_STORE_NAME, podcastId);
    return legacyResult?.blob ?? null;
  }

  return null;
}

export async function getDownloadedPodcastIds(): Promise<string[]> {
  const db = getDb();
  if (!db) return [];
  const dbInstance = await db;
  const ids = new Set<string>(
    (await dbInstance.getAllKeys(STORE_NAME)).map((id) => String(id)),
  );

  if (dbInstance.objectStoreNames.contains(LEGACY_STORE_NAME)) {
    const legacyIds = await dbInstance.getAllKeys(LEGACY_STORE_NAME);
    legacyIds.forEach((id) => ids.add(String(id)));
  }

  return [...ids];
}

export async function getDownloadedPodcasts(): Promise<Podcast[]> {
  const db = getDb();
  if (!db) return [];
  const dbInstance = await db;
  const podcasts = new Map<string, Podcast>();

  const results = await dbInstance.getAll(STORE_NAME);
  results.forEach((record) => {
    podcasts.set(record.podcast.id, record.podcast);
  });

  if (dbInstance.objectStoreNames.contains(LEGACY_STORE_NAME)) {
    const legacyResults = await dbInstance.getAll(LEGACY_STORE_NAME);
    legacyResults.forEach((record) => {
      podcasts.set(record.podcast.id, record.podcast);
    });
  }

  return [...podcasts.values()];
}

/**
 * A download as the storage screen needs it: the episode, plus the size and
 * dates it cannot work out for itself.
 *
 * `downloadedAt` and `lastPlayedAt` are nullable because they are genuinely
 * unknown for a file downloaded before v3, and a screen that invents a date
 * there is worse than one that admits it does not know.
 */
export interface DownloadedAudioRecord {
  podcast: Podcast;
  sizeBytes: number;
  downloadedAt: number | null;
  lastPlayedAt: number | null;
  completed: boolean;
  /** True while the record predates the metadata and has not been backfilled. */
  needsBackfill: boolean;
}

/**
 * Reads every download with its metadata, backfilling older records first.
 *
 * Returns the records rather than just the episodes so a caller can total the
 * sizes without a second pass, which on a large library would mean loading
 * every blob into memory a second time.
 */
export async function getDownloadedRecords(): Promise<DownloadedAudioRecord[]> {
  await backfillDownloadMeta();

  const db = getDb();
  if (!db) return [];
  const dbInstance = await db;
  const records: DownloadedAudioRecord[] = [];

  for (const record of await dbInstance.getAll(STORE_NAME)) {
    records.push({
      podcast: record.podcast,
      sizeBytes: record.meta?.sizeBytes ?? record.blob?.size ?? 0,
      downloadedAt: record.meta?.downloadedAt ?? null,
      lastPlayedAt: record.meta?.lastPlayedAt ?? null,
      completed: record.meta?.completed ?? false,
      needsBackfill: record.meta?.sizeBytes === undefined,
    });
  }

  if (dbInstance.objectStoreNames.contains(LEGACY_STORE_NAME)) {
    // v1 rows have no metadata at all; the size still comes from the blob, so
    // they belong in the total even though their dates are unknown.
    for (const record of await dbInstance.getAll(LEGACY_STORE_NAME)) {
      if (records.some((entry) => entry.podcast.id === record.podcast.id)) continue;
      records.push({
        podcast: record.podcast,
        sizeBytes: record.blob?.size ?? 0,
        downloadedAt: null,
        lastPlayedAt: null,
        completed: false,
        needsBackfill: true,
      });
    }
  }

  return records;
}

/**
 * Records that an episode was played, and whether it finished.
 *
 * Only the metadata block is written, never the blob, so this is cheap enough
 * to call on every pause. The `completed` flag is the reason this exists at
 * all: the progress store resets the position to zero near the end, which
 * leaves "finished" and "never started" looking identical.
 */
export async function markDownloadPlayed(
  podcastId: string,
  update: { lastPlayedAt?: number; completed?: boolean } = {},
): Promise<void> {
  const db = getDb();
  if (!db) return;
  const dbInstance = await db;

  const tx = dbInstance.transaction(STORE_NAME, "readwrite");
  const record = await tx.store.get(podcastId);
  if (record) {
    await tx.store.put({
      ...record,
      meta: {
        sizeBytes: record.meta?.sizeBytes ?? record.blob?.size ?? 0,
        downloadedAt: record.meta?.downloadedAt ?? null,
        lastPlayedAt: update.lastPlayedAt ?? Date.now(),
        completed: update.completed ?? record.meta?.completed ?? false,
      },
    });
  }
  await tx.done;
}

/**
 * Removes the downloaded audio file and the cover stored with it.
 *
 * Only the file goes. Playback progress and the listening history record that
 * an episode was heard, not that it was downloaded, so they deliberately
 * survive: deleting a download must not throw away listening history, and the
 * listener can always download the episode again from where they left off.
 */
export async function deleteAudio(podcastId: string) {
  const db = getDb();
  if (!db) return;
  const dbInstance = await db;
  await dbInstance.delete(STORE_NAME, podcastId);

  if (dbInstance.objectStoreNames.contains(LEGACY_STORE_NAME)) {
    await dbInstance.delete(LEGACY_STORE_NAME, podcastId);
  }

  announceDownloadChange({ type: "removed", podcastId });
}

export async function deleteAudios(podcastIds: string[]) {
    const db = getDb();
    if (!db) return;
    const dbInstance = await db;
    const storeNames = [STORE_NAME];

    if (dbInstance.objectStoreNames.contains(LEGACY_STORE_NAME)) {
      storeNames.push(LEGACY_STORE_NAME);
    }

    const tx = dbInstance.transaction(storeNames, 'readwrite');
    await Promise.all(
      podcastIds.flatMap((id) =>
        storeNames.map((storeName) => tx.objectStore(storeName).delete(id)),
      ),
    );
    await tx.done;

  // One event per file, not "cleared". A bulk delete that announces `cleared`
  // tells every listener the whole library is empty, so the other open tabs
  // and the storage totals blanked out over a two-file delete.
  for (const podcastId of podcastIds) {
    announceDownloadChange({ type: "removed", podcastId });
  }
}

export type DownloadedAudioBackupRecord = {
  podcast: Podcast;
  mimeType: string;
  base64: string;
};

const bytesToBase64 = (bytes: Uint8Array) => {
  let binary = "";
  const chunkSize = 0x8000;

  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }

  return btoa(binary);
};

const base64ToBlob = (base64: string, mimeType: string) => {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }

  return new Blob([bytes], { type: mimeType });
};

const getAllAudioEntries = async () => {
  const db = getDb();
  if (!db) return [];

  const dbInstance = await db;
  const records = new Map<string, { podcast: Podcast; blob: Blob }>();

  const currentResults = await dbInstance.getAll(STORE_NAME);
  currentResults.forEach((record) => {
    records.set(record.podcast.id, { podcast: record.podcast, blob: record.blob });
  });

  if (dbInstance.objectStoreNames.contains(LEGACY_STORE_NAME)) {
    const legacyResults = await dbInstance.getAll(LEGACY_STORE_NAME);
    legacyResults.forEach((record) => {
      records.set(record.podcast.id, { podcast: record.podcast, blob: record.blob });
    });
  }

  return [...records.values()];
};

export async function exportDownloadedAudiosForBackup(): Promise<DownloadedAudioBackupRecord[]> {
  const entries = await getAllAudioEntries();

  return Promise.all(
    entries.map(async ({ podcast, blob }) => ({
      podcast,
      mimeType: blob.type || "audio/mpeg",
      base64: bytesToBase64(new Uint8Array(await blob.arrayBuffer())),
    })),
  );
}

export async function clearDownloadedAudios() {
  const db = getDb();
  if (!db) return;

  const dbInstance = await db;
  const storeNames = [STORE_NAME];

  if (dbInstance.objectStoreNames.contains(LEGACY_STORE_NAME)) {
    storeNames.push(LEGACY_STORE_NAME);
  }

  const tx = dbInstance.transaction(storeNames, "readwrite");
  await Promise.all(storeNames.map((storeName) => tx.objectStore(storeName).clear()));
  await tx.done;

  // Without this the listener never learns the library emptied, so the
  // Downloads page keeps listing files that are gone until the next reload.
  announceDownloadChange({ type: "cleared" });
}

export async function importDownloadedAudiosFromBackup(
  records: DownloadedAudioBackupRecord[],
) {
  await clearDownloadedAudios();

  for (const record of records) {
    const blob = base64ToBlob(record.base64, record.mimeType);
    await saveAudio(record.podcast, blob);
  }
}
