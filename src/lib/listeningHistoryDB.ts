import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Podcast } from "./types";

const DB_NAME = "listening-history-db";
const DB_VERSION = 1;

export interface HistoryRecord {
  podcast: Podcast;
  listenedAt: number; // Date.now()
}

export interface LastPlayedRecord {
  id: string;
  updatedAt: number;
}

interface ListeningHistoryDB extends DBSchema {
  /** All history entries, keyed by podcast ID */
  history: {
    key: string; // podcast id
    value: HistoryRecord;
  };

  /** Single key-value store for the last-played podcast ID */
  lastPlayed: {
    key: string; // always "id"
    value: { id: string; updatedAt: number };
  };
}

let dbPromise: Promise<IDBPDatabase<ListeningHistoryDB>> | null = null;

function getDb(): Promise<IDBPDatabase<ListeningHistoryDB>> | null {
  if (typeof window === "undefined") return null;
  if (!dbPromise) {
    dbPromise = openDB<ListeningHistoryDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("history")) {
          db.createObjectStore("history", { keyPath: "podcast.id" });
        }
        if (!db.objectStoreNames.contains("lastPlayed")) {
          db.createObjectStore("lastPlayed");
        }
      },
    });
  }
  return dbPromise;
}

const MAX_HISTORY = 50;

/**
 * Load listening history, most recently listened first.
 */
export async function getHistory(): Promise<Podcast[]> {
  const db = getDb();
  if (!db) return [];

  const all = await (await db).getAll("history");

  // Sort by listenedAt descending, return only the Podcast objects
  all.sort((a, b) => b.listenedAt - a.listenedAt);
  return all.slice(0, MAX_HISTORY).map((r) => r.podcast);
}

/**
 * Add a track to listening history (moves it to the top).
 * Trims to MAX_HISTORY entries.
 */
export async function addToHistory(podcast: Podcast): Promise<void> {
  const db = getDb();
  if (!db) return;

  const dbInstance = await db;

  // Put the new entry (upserts by podcast.id)
  await dbInstance.put("history", {
    podcast,
    listenedAt: Date.now(),
  });

  // Trim: keep only the most recent MAX_HISTORY entries
  const all = await dbInstance.getAll("history");
  if (all.length > MAX_HISTORY) {
    all.sort((a, b) => b.listenedAt - a.listenedAt);
    const toDelete = all.slice(MAX_HISTORY);
    const tx = dbInstance.transaction("history", "readwrite");
    for (const entry of toDelete) {
      await tx.store.delete(entry.podcast.id);
    }
    await tx.done;
  }
}

/**
 * Get the last played podcast ID.
 */
export async function getLastPlayedId(): Promise<string | null> {
  const db = getDb();
  if (!db) return null;

  const record = await (await db).get("lastPlayed", "id");
  return record?.id ?? null;
}

/**
 * Save the last played podcast ID.
 */
export async function saveLastPlayedId(podcastId: string): Promise<void> {
  const db = getDb();
  if (!db) return;

  await (await db).put(
    "lastPlayed",
    {
      id: podcastId,
      updatedAt: Date.now(),
    },
    "id",
  );
}

/**
 * Clear all listening history.
 */

export async function clearHistory(): Promise<void> {
  const db = getDb();
  if (!db) return;

  const dbInstance = await db;
  const tx = dbInstance.transaction(["history", "lastPlayed"], "readwrite");
  await Promise.all([
    tx.objectStore("history").clear(),
    tx.objectStore("lastPlayed").clear(),
    tx.done,
  ]);
}

/** Raw history records, including their original listenedAt timestamps. */
export async function getAllHistoryRecords(): Promise<HistoryRecord[]> {
  const db = getDb();
  if (!db) return [];
  return (await db).getAll("history");
}

/** Replace all history records without changing their listenedAt values. */
export async function replaceHistoryRecords(
  records: HistoryRecord[],
): Promise<void> {
  const db = getDb();
  if (!db) return;

  const dbInstance = await db;
  const tx = dbInstance.transaction("history", "readwrite");
  await tx.store.clear();
  for (const record of records) {
    await tx.store.put(record);
  }
  await tx.done;
}

/** Raw last-played record, preserving its original updatedAt timestamp. */
export async function getLastPlayedRecord(): Promise<LastPlayedRecord | null> {
  const db = getDb();
  if (!db) return null;
  return (await (await db).get("lastPlayed", "id")) ?? null;
}

/** Replace (or clear) the last-played record with an exact stored value. */
export async function replaceLastPlayedRecord(
  record: LastPlayedRecord | null,
): Promise<void> {
  const db = getDb();
  if (!db) return;

  const dbInstance = await db;
  const tx = dbInstance.transaction("lastPlayed", "readwrite");
  if (record) {
    await tx.store.put(record, "id");
  } else {
    await tx.store.clear();
  }
  await tx.done;
}
