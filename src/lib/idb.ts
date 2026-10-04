
import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Podcast } from "./types";
import { announceDownloadChange } from "./download-events";

const DB_NAME = "audio-db";
const DB_VERSION = 2;
const LEGACY_STORE_NAME = "audios";
const STORE_NAME = "audios_v2";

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

export async function saveAudio(podcast: Podcast, blob: Blob) {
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

  await dbInstance.put(STORE_NAME, { id: podcast.id, podcast: updatedPodcast, blob });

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
