/**
 * src/lib/user-data-backup.ts
 *
 * Compact, Zod-validated v2 Export/Import backup for local user data.
 *
 * Export payload (schemaVersion: 2, minified JSON):
 *   {
 *     schemaVersion: 2,
 *     exportedAt: number,                // epoch ms
 *     profile: { name: string, avatar: string | null },
 *     settings: { playbackRate: number }, // 0.5 .. 3
 *     favorites: { episodes: string[], collections: string[] },
 *     playlists: [{ id, name, items: string[], createdAt }],
 *     history: [[id: string, listenedAt: number]],
 *     progress: [[id: string, seconds: number, updatedAt: number]],
 *     dailySeconds: { "YYYY-MM-DD": number }
 *   }
 *
 * Excluded on purpose: podcast_durations, volume, offline caches, tokens and
 * the downloaded-audio blobs (audio-db).
 *
 * Legacy v1 (unversioned flat localStorage map) is importable; schemaVersion
 * greater than 2 is rejected with a clear error.
 */

import { z } from "zod";
import { readRaw, writeRaw, removeKey } from "@/lib/safe-storage";
import type { Podcast, Playlist } from "@/lib/types";
import {
  getAllHistoryRecords,
  replaceHistoryRecords,
  type HistoryRecord,
} from "@/lib/listeningHistoryDB";
import {
  getAllProgressRecords,
  replaceProgressRecords,
  type ProgressRecord,
} from "@/lib/audioProgressDB";
import {
  getRawFavoritesData,
  replaceRawFavoritesData,
  type RawFavoritesData,
} from "@/lib/favoritesDB";

const SCHEMA_VERSION = 2;
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB
const MAX_AVATAR_DIMENSION = 256;
const MAX_HISTORY_ENTRIES = 50;
const FAVORITES_PLAYLIST_NAME = "Favorites";
const LOCAL_STORAGE_SNAPSHOT_KEYS = [
  "guest_profile",
  "listening_log",
  "player_playback_rate",
] as const;

export type ImportMode = "merge" | "replace";

// ─── Zod schema (validated before any write) ───

const HistoryEntry = z.tuple([z.string(), z.number().nonnegative().finite()]);
const ProgressEntry = z.tuple([
  z.string(),
  z.number().nonnegative().finite(),
  z.number().nonnegative().finite(),
]);

const V2Payload = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  exportedAt: z.number().nonnegative().finite(),
  profile: z.object({
    name: z.string(),
    avatar: z.string().nullable(),
  }),
  settings: z.object({
    playbackRate: z.number().min(0.5).max(3).finite(),
  }),
  favorites: z.object({
    episodes: z.array(z.string()),
    collections: z.array(z.string()),
  }),
  playlists: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      items: z.array(z.string()),
      createdAt: z.string(),
    }),
  ),
  history: z.array(HistoryEntry).max(MAX_HISTORY_ENTRIES),
  progress: z.array(ProgressEntry),
  dailySeconds: z
    .record(z.string(), z.number().nonnegative().finite())
    .refine(
      (obj) =>
        Object.keys(obj).every((key) => /^\d{4}-\d{2}-\d{2}$/.test(key)),
      { message: "dailySeconds keys must be YYYY-MM-DD dates" },
    ),
});

type V2Payload = z.infer<typeof V2Payload>;

export interface ImportSummary {
  mode: ImportMode;
  profileApplied: boolean;
  settingsApplied: boolean;
  dailySecondsApplied: boolean;
  restoredCounts: {
    history: number;
    progress: number;
    playlists: number;
    favoritesEpisodes: number;
    favoritesCollections: number;
  };
  skippedHistoryIds: string[];
  ignoredLegacyKeys: string[];
}

export type ImportOutcome =
  | { ok: true; summary: ImportSummary }
  | { ok: false; error: string };

export type ExportOutcome =
  | { ok: true; blob: Blob; fileName: string }
  | { ok: false; error: string };

export interface BackupDeps {
  /** Resolve podcast IDs to full Podcast objects via the catalogue API. */
  resolvePodcasts: (ids: string[]) => Promise<Map<string, Podcast>>;
  /** Pause the active player before touching listening_log / history. */
  pausePlayer?: () => void;
  /** Called after a successful import to reload the app. */
  onReload?: () => void;
  currentUser: {
    name: string;
    avatar: string | null;
    isGuest: boolean;
    isLoggedIn: boolean;
  };
  updateUser?: (
    data: { name?: string; avatar?: string | null },
  ) => Promise<void>;
}

// ─── Avatar downscaling ───

function isDataUrl(value: string | null): boolean {
  return typeof value === "string" && value.startsWith("data:");
}

function resizeDataUrl(dataUrl: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        if (
          img.width <= MAX_AVATAR_DIMENSION &&
          img.height <= MAX_AVATAR_DIMENSION
        ) {
          resolve(dataUrl);
          return;
        }
        const scale = Math.min(
          MAX_AVATAR_DIMENSION / img.width,
          MAX_AVATAR_DIMENSION / img.height,
        );
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("canvas context unavailable"));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.92));
      } catch (error) {
        reject(error instanceof Error ? error : new Error("resize failed"));
      }
    };
    img.onerror = () => reject(new Error("failed to load avatar image"));
    img.src = dataUrl;
  });
}

async function prepareAvatar(avatar: string | null): Promise<string | null> {
  if (!avatar || !isDataUrl(avatar)) return avatar;
  try {
    return await resizeDataUrl(avatar);
  } catch {
    // Skip the avatar if resizing fails.
    return null;
  }
}

// ─── localStorage snapshot / restore (rollback) ───

function snapshotLocalStorage(keys: readonly string[]): Record<string, string | null> {
  const snap: Record<string, string | null> = {};
  for (const key of keys) {
    snap[key] = readRaw(key) ?? null;
  }
  return snap;
}

function restoreLocalStorage(snap: Record<string, string | null>): void {
  for (const [key, value] of Object.entries(snap)) {
    if (value === null) {
      removeKey(key);
    } else {
      writeRaw(key, value);
    }
  }
}

// ─── IndexedDB snapshot / restore (rollback) ───

interface IndexedDBSnapshot {
  history: HistoryRecord[];
  progress: ProgressRecord[];
  favorites: RawFavoritesData;
}

async function snapshotIndexedDB(): Promise<IndexedDBSnapshot> {
  return {
    history: await getAllHistoryRecords(),
    progress: await getAllProgressRecords(),
    favorites: await getRawFavoritesData(),
  };
}

async function restoreIndexedDB(snap: IndexedDBSnapshot): Promise<void> {
  await replaceHistoryRecords(snap.history);
  await replaceProgressRecords(snap.progress);
  await replaceRawFavoritesData(snap.favorites);
}

async function captureFullSnapshot(): Promise<{
  localStorage: Record<string, string | null>;
  indexedDB: IndexedDBSnapshot;
}> {
  return {
    localStorage: snapshotLocalStorage(LOCAL_STORAGE_SNAPSHOT_KEYS),
    indexedDB: await snapshotIndexedDB(),
  };
}

async function restoreFullSnapshot(snap: {
  localStorage: Record<string, string | null>;
  indexedDB: IndexedDBSnapshot;
}): Promise<void> {
  restoreLocalStorage(snap.localStorage);
  await restoreIndexedDB(snap.indexedDB);
}

// ─── File reading ───

function readFileText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve(typeof reader.result === "string" ? reader.result : "");
    };
    reader.onerror = () => {
      reject(reader.error || new Error("Failed to read the selected file."));
    };
    reader.readAsText(file);
  });
}

// ─── Catalogue ID resolution ───

async function resolveHistoryIds(
  resolvePodcasts: BackupDeps["resolvePodcasts"],
  entries: Array<[string, number]>,
): Promise<{
  found: Array<{ id: string; listenedAt: number; podcast: Podcast }>;
  unresolved: string[];
}> {
  const ids: string[] = [];
  for (const [id] of entries) {
    if (!ids.includes(id)) ids.push(id);
  }

  let catalog: Map<string, Podcast>;
  try {
    catalog = await resolvePodcasts(ids);
  } catch {
    catalog = new Map();
  }

  const found: Array<{ id: string; listenedAt: number; podcast: Podcast }> = [];
  const unresolved: string[] = [];
  for (const [id, listenedAt] of entries) {
    const podcast = catalog.get(id);
    if (podcast) {
      found.push({ id, listenedAt, podcast });
    } else {
      unresolved.push(id);
    }
  }
  return { found, unresolved };
}

// ─── Export ───

export async function exportBackup(
  currentUser: BackupDeps["currentUser"],
): Promise<ExportOutcome> {
  try {
    // ── Profile ──
    let profileName = currentUser.name;
    let profileAvatar: string | null = currentUser.avatar;

    if (currentUser.isGuest) {
      const raw = readRaw("guest_profile");
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (
            parsed &&
            typeof parsed === "object" &&
            !Array.isArray(parsed)
          ) {
            const guest = parsed as { name?: unknown; avatar?: unknown };
            if (typeof guest.name === "string") profileName = guest.name;
            if (
              guest.avatar === null ||
              typeof guest.avatar === "string"
            ) {
              profileAvatar = guest.avatar;
            }
          }
        } catch {
          // Keep the currentUser values when guest_profile is corrupt.
        }
      }
    }
    // For signed-in users the guest_profile localStorage key is intentionally
    // omitted; the MNR ID profile (currentUser) is the source of truth.
    profileAvatar = await prepareAvatar(profileAvatar);

    // ── Settings ──
    let playbackRate = 1;
    const rateRaw = readRaw("player_playback_rate");
    if (rateRaw) {
      const parsed = Number.parseFloat(rateRaw);
      if (Number.isFinite(parsed) && parsed >= 0.5 && parsed <= 3) {
        playbackRate = parsed;
      }
    }

    // ── Favorites & playlists ──
    const rawFavs = await getRawFavoritesData();
    const favoritesPlaylist = rawFavs.userPlaylists.find(
      (p) => p.name === FAVORITES_PLAYLIST_NAME,
    );
    const episodes = favoritesPlaylist ? [...favoritesPlaylist.podcast_ids] : [];
    const collections = rawFavs.favoritePredefinedIds
      ? [...rawFavs.favoritePredefinedIds.ids]
      : [];

    const playlists = rawFavs.userPlaylists.map((p) => ({
      id: p.id,
      name: p.name,
      items: [...p.podcast_ids],
      createdAt: p.created_at,
    }));

    // ── History ──
    const historyRecords = await getAllHistoryRecords();
    historyRecords.sort((a, b) => b.listenedAt - a.listenedAt);
    const history = historyRecords
      .slice(0, MAX_HISTORY_ENTRIES)
      .map((r) => [r.podcast.id, r.listenedAt] as [string, number]);

    // ── Progress ──
    const progressRecords = await getAllProgressRecords();
    const progress = progressRecords.map(
      (r) => [r.podcastId, r.currentTime, r.updatedAt] as [string, number, number],
    );

    // ── Daily seconds (listening_log) ──
    let dailySeconds: Record<string, number> = {};
    const logRaw = readRaw("listening_log");
    if (logRaw) {
      try {
        const parsed = JSON.parse(logRaw);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          dailySeconds = parsed as Record<string, number>;
        }
      } catch {
        dailySeconds = {};
      }
    }

    const payload: V2Payload = {
      schemaVersion: SCHEMA_VERSION,
      exportedAt: Date.now(),
      profile: { name: profileName, avatar: profileAvatar },
      settings: { playbackRate },
      favorites: { episodes, collections },
      playlists,
      history,
      progress,
      dailySeconds,
    };

    const data = new TextEncoder().encode(JSON.stringify(payload));
    const blob = new Blob([data], { type: "application/json" });
    const fileName = `mnr-talk-backup-v2-${new Date().toISOString().slice(0, 10)}.json`;

    return { ok: true, blob, fileName };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Export failed.",
    };
  }
}

// ─── Import: legacy v1 flat localStorage map ───

async function applyV1(
  raw: Record<string, unknown>,
  mode: ImportMode,
  deps: BackupDeps,
): Promise<ImportOutcome> {
  const summary: ImportSummary = {
    mode,
    profileApplied: false,
    settingsApplied: false,
    dailySecondsApplied: false,
    restoredCounts: {
      history: 0,
      progress: 0,
      playlists: 0,
      favoritesEpisodes: 0,
      favoritesCollections: 0,
    },
    skippedHistoryIds: [],
    ignoredLegacyKeys: [],
  };

  const snapshot = await captureFullSnapshot();
  try {
    let applied = false;

    // guest_profile -> profile (guest only)
    if (deps.currentUser.isGuest) {
      const guest = raw.guest_profile;
      if (guest && typeof guest === "object" && !Array.isArray(guest)) {
        const g = guest as { name?: unknown; avatar?: unknown };
        const name = typeof g.name === "string" ? g.name : deps.currentUser.name;
        const avatar =
          g.avatar === null || typeof g.avatar === "string"
            ? (g.avatar ?? null)
            : deps.currentUser.avatar;
        try {
          writeRaw(
            "guest_profile",
            JSON.stringify({ name, avatar: await prepareAvatar(avatar) }),
          );
          summary.profileApplied = true;
          applied = true;
        } catch {
          // rollback below
        }
      }
    }

    // listening_log -> dailySeconds
    const log = raw.listening_log;
    if (log && typeof log === "object" && !Array.isArray(log)) {
      try {
        writeRaw("listening_log", JSON.stringify(log));
        summary.dailySecondsApplied = true;
        applied = true;
      } catch {
        // rollback below
      }
    }

    // Ignored legacy keys (noted in summary).
    for (const key of ["app_theme", "podcast_history", "podcast_playlists_guest"]) {
      if (key in raw) summary.ignoredLegacyKeys.push(key);
    }

    if (!applied && summary.ignoredLegacyKeys.length === 0) {
      return { ok: false, error: "The file contained nothing this app can use." };
    }

    await deps.onReload?.();
    return { ok: true, summary };
  } catch (error) {
    await restoreFullSnapshot(snapshot);
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Import failed.",
    };
  }
}

// ─── Import: v2 compact payload ───

async function applyV2(
  payload: V2Payload,
  mode: ImportMode,
  deps: BackupDeps,
): Promise<ImportOutcome> {
  const summary: ImportSummary = {
    mode,
    profileApplied: false,
    settingsApplied: false,
    dailySecondsApplied: false,
    restoredCounts: {
      history: 0,
      progress: 0,
      playlists: 0,
      favoritesEpisodes: 0,
      favoritesCollections: 0,
    },
    skippedHistoryIds: [],
    ignoredLegacyKeys: [],
  };

  const snapshot = await captureFullSnapshot();

  try {
    // ── Settings: playbackRate ──
    {
      const ok = writeRaw("player_playback_rate", String(payload.settings.playbackRate));
      if (!ok) throw new Error("Failed to write playback rate to localStorage.");
      summary.settingsApplied = true;
    }

    // ── Profile ──
    if (deps.currentUser.isGuest) {
        const avatar = await prepareAvatar(payload.profile.avatar ?? null);
        const written = writeRaw(
          "guest_profile",
          JSON.stringify({ name: payload.profile.name, avatar }),
        );
        if (!written) throw new Error("Failed to write guest profile to localStorage.");
      } else if (deps.updateUser) {
        await deps.updateUser({
          name: payload.profile.name,
          avatar: payload.profile.avatar ?? null,
        });
      }
      summary.profileApplied = true;

    // ── Pause the active player before touching listening_log/history ──
    if (deps.pausePlayer) {
      try {
        deps.pausePlayer();
      } catch {
        // Best effort; playback pause should never block a restore.
      }
    }

    // ── Daily seconds (listening_log) ──
    {
      const storedLogRaw = snapshot.localStorage.listening_log;
      const nextLog: Record<string, number> = storedLogRaw
        ? (JSON.parse(storedLogRaw) as Record<string, number>)
        : {};
      for (const [date, seconds] of Object.entries(payload.dailySeconds)) {
        if (mode === "replace") {
          nextLog[date] = seconds;
        } else {
          const existing = nextLog[date] ?? 0;
          nextLog[date] = Math.max(existing, seconds);
        }
      }
      const ok = writeRaw("listening_log", JSON.stringify(nextLog));
      if (!ok) throw new Error("Failed to write listening log to localStorage.");
      summary.dailySecondsApplied = true;
    }

    // ── History ──
    {
      const { found, unresolved } = await resolveHistoryIds(
        deps.resolvePodcasts,
        payload.history,
      );
      summary.skippedHistoryIds = unresolved;

      let finalRecords: HistoryRecord[];
      if (mode === "replace") {
        finalRecords = found.map(
          ({ listenedAt, podcast }) => ({ podcast, listenedAt }),
        );
      } else {
        // Merge: newest listenedAt per id, seeded from the snapshot.
        const byId = new Map<string, HistoryRecord>();
        for (const record of snapshot.indexedDB.history) {
          byId.set(record.podcast.id, record);
        }
        for (const { id, listenedAt, podcast } of found) {
          const existing = byId.get(id);
          if (!existing || listenedAt > existing.listenedAt) {
            byId.set(id, { podcast, listenedAt });
          }
        }
        finalRecords = [...byId.values()].sort(
          (a, b) => b.listenedAt - a.listenedAt,
        );
      }
      finalRecords = finalRecords.slice(0, MAX_HISTORY_ENTRIES);
      await replaceHistoryRecords(finalRecords);
      summary.restoredCounts.history = finalRecords.length;
    }

    // ── Progress ──
    {
      let finalRecords: ProgressRecord[];
      if (mode === "replace") {
        finalRecords = payload.progress.map(
          ([id, seconds, updatedAt]) => ({
            podcastId: id,
            currentTime: seconds,
            updatedAt,
          }),
        );
      } else {
        // Merge: newest updatedAt wins; preserve updatedAt.
        const byId = new Map<string, ProgressRecord>();
        for (const record of snapshot.indexedDB.progress) {
          byId.set(record.podcastId, record);
        }
        for (const [id, seconds, updatedAt] of payload.progress) {
          const existing = byId.get(id);
          if (!existing || updatedAt > existing.updatedAt) {
            byId.set(id, { podcastId: id, currentTime: seconds, updatedAt });
          }
        }
        finalRecords = [...byId.values()];
      }
      await replaceProgressRecords(finalRecords);
      summary.restoredCounts.progress = finalRecords.length;
    }

    // ── Playlists + Favorites ──
    {
      let finalPlaylists: Playlist[];
      const existingPlaylists = [...snapshot.indexedDB.favorites.userPlaylists];
      const byId = new Map<string, Playlist>();
      for (const p of existingPlaylists) byId.set(p.id, p);

      for (const item of payload.playlists) {
        byId.set(item.id, {
          id: item.id,
          name: item.name,
          podcast_ids: [...item.items],
          created_at: item.createdAt,
          cover: null,
          isPredefined: false,
          isFavorite: false,
        });
      }

      if (mode === "replace") {
        finalPlaylists = payload.playlists.map((item) => ({
          id: item.id,
          name: item.name,
          podcast_ids: [...item.items],
          created_at: item.createdAt,
          cover: null,
          isPredefined: false,
          isFavorite: false,
        }));
      } else {
        // Preserve existing order, appending new playlists at the end.
        finalPlaylists = existingPlaylists.map((p) => byId.get(p.id) ?? p);
        for (const item of payload.playlists) {
          if (!existingPlaylists.some((p) => p.id === item.id)) {
            const playlist = byId.get(item.id);
            if (playlist) {
              finalPlaylists.push(playlist);
            }
          }
        }
      }

      // ── Favorites (collections + episodes into the "Favorites" playlist) ──
      const existingCollections = snapshot.indexedDB.favorites.favoritePredefinedIds
        ? [...snapshot.indexedDB.favorites.favoritePredefinedIds.ids]
        : [];
      const mergedCollections = mode === "replace"
        ? [...payload.favorites.collections]
        : [...existingCollections];
      for (const id of payload.favorites.collections) {
        if (!mergedCollections.includes(id)) mergedCollections.push(id);
      }

      // Episodes merge/replace into the "Favorites" playlist.
      let favPlaylist = finalPlaylists.find(
        (p) => p.name === FAVORITES_PLAYLIST_NAME,
      );
      const existingEpisodes = favPlaylist ? [...favPlaylist.podcast_ids] : [];
      const mergedEpisodes = mode === "replace"
        ? [...payload.favorites.episodes]
        : [...existingEpisodes];
      const episodeSet = new Set(mergedEpisodes);
      for (const id of payload.favorites.episodes) {
        if (!episodeSet.has(id)) {
          mergedEpisodes.push(id);
          episodeSet.add(id);
        }
      }

      if (favPlaylist) {
        favPlaylist = { ...favPlaylist, podcast_ids: mergedEpisodes };
      } else {
        favPlaylist = {
          id: crypto.randomUUID?.() ?? Date.now().toString(),
          name: FAVORITES_PLAYLIST_NAME,
          podcast_ids: mergedEpisodes,
          created_at: new Date().toISOString(),
          cover: null,
          isPredefined: false,
          isFavorite: false,
        };
        finalPlaylists.unshift(favPlaylist);
      }

      const nextFavorites: RawFavoritesData = {
        favoritePredefinedIds: mergedCollections.length > 0
          ? { ids: mergedCollections, updatedAt: Date.now() }
          : null,
        userPlaylists: finalPlaylists,
      };
      await replaceRawFavoritesData(nextFavorites);
      summary.restoredCounts.playlists = finalPlaylists.length;
      summary.restoredCounts.favoritesEpisodes = mergedEpisodes.length;
      summary.restoredCounts.favoritesCollections = mergedCollections.length;
    }

    await deps.onReload?.();
    return { ok: true, summary };
  } catch (error) {
    await restoreFullSnapshot(snapshot);
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Import failed.",
    };
  }
}


// ─── Public import entrypoint ───

export async function importBackup(
  file: File,
  mode: ImportMode,
  deps: BackupDeps,
): Promise<ImportOutcome> {
  if (file.size > MAX_FILE_SIZE) {
    return {
      ok: false,
      error: `File is too large (max ${MAX_FILE_SIZE / 1024 / 1024} MB).`,
    };
  }

  let text: string;
  try {
    text = await readFileText(file);
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Failed to read the file.",
    };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "The file is not valid JSON." };
  }

  if (
    raw &&
    typeof raw === "object" &&
    !Array.isArray(raw) &&
    "schemaVersion" in raw
  ) {
    const sv = (raw as { schemaVersion: unknown }).schemaVersion;
    if (typeof sv === "number" && sv > 2) {
      return {
        ok: false,
        error: `Backup schema version ${sv} is not supported. This app supports schema v2 only.`,
      };
    }
    if (sv !== 2) {
      return {
        ok: false,
        error: `Unsupported backup schema version: ${sv}.`,
      };
    }

    const parsed = V2Payload.safeParse(raw);
    if (!parsed.success) {
      const issues = parsed.error.issues
        .map((i) => `${i.path.join(".") || "root"}: ${i.message}`)
        .join("; ");
      return {
        ok: false,
        error: `Invalid backup file: ${issues || parsed.error.message}`,
      };
    }
    return applyV2(parsed.data, mode, deps);
  }

  // Legacy v1: unversioned flat localStorage map.
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return applyV1(raw as Record<string, unknown>, mode, deps);
  }

  return { ok: false, error: "The file is not a valid backup." };
}
