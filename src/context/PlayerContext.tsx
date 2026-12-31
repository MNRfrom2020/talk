import type { Podcast } from "@/lib/types";
import React, {
  createContext,
  useContext,
  useState,
  useRef,
  useCallback,
  useEffect,
  useMemo,
} from "react";
import { usePodcast } from "./PodcastContext";
import { useUser } from "./UserContext";
import { getAudio, markDownloadPlayed } from "@/lib/idb";
import { getAllProgress, saveProgress } from "@/lib/audioProgressDB";
import { audioCandidates, timeoutForSource } from "@/lib/media-sources";
import { readJson } from "@/lib/safe-storage";
import { useNextTrackPrefetch } from "@/hooks/use-next-track-prefetch";
import { useCrossTabSync, type PlayerSyncMessage } from "@/hooks/use-cross-tab-sync";
import {
  getHistory,
  addToHistory as addToHistoryDB,
  getLastPlayedId,
  saveLastPlayedId,
} from "@/lib/listeningHistoryDB";
import { buildMediaAlbum, buildMediaArtwork } from "@/lib/media-session-artwork";


const LISTENING_LOG_KEY = "listening_log";
const PLAYER_VOLUME_KEY = "player_volume";
const PLAYER_PLAYBACK_RATE_KEY = "player_playback_rate";
const PODCAST_DURATIONS_KEY = "podcast_durations";
const LAST_PLAYED_STORAGE_KEY = "last_played_podcast";

const APP_TITLE = (import.meta.env.VITE_APP_TITLE || "MNR Astory").trim();

/** What the headset's skip buttons jump by when they send no offset. */
const SEEK_STEP_SECONDS = 10;

type MediaSessionAction =
  | "play" | "pause" | "previoustrack" | "nexttrack"
  | "seekbackward" | "seekforward" | "seekto";

const MEDIA_SESSION_ACTIONS: MediaSessionAction[] = [
  "play", "pause", "previoustrack", "nexttrack", "seekbackward", "seekforward", "seekto",
];

/**
 * Registers one lock-screen or headset button.
 *
 * setActionHandler throws NotSupportedError for an action the browser does not
 * implement, and one throw in the middle of a run would leave every action
 * after it unregistered — so seekto, which several Android builds still lack,
 * would silently take play, pause and the track buttons down with it.
 */
const trySetActionHandler = (
  action: MediaSessionAction,
  handler: ((details: any) => void) | null,
): void => {
  if (!("mediaSession" in navigator)) return;
  try {
    navigator.mediaSession.setActionHandler(action as any, handler as any);
  } catch (error) {
    console.debug(`Media session action "${action}" is not supported here:`, error);
  }
};

/**
 * Updates the lock-screen / headset position state (duration, playbackRate,
 * current position). Guarded so browsers that don't implement
 * setPositionState never throw.
 */
function updateMediaSessionPosition(
  duration: number,
  position: number,
  rate: number,
): void {
  if (
    typeof navigator === "undefined" ||
    !("mediaSession" in navigator) ||
    typeof navigator.mediaSession.setPositionState !== "function"
  ) {
    return;
  }
  if (!Number.isFinite(duration) || duration <= 0) return;
  if (!Number.isFinite(position) || position < 0) return;
  try {
    navigator.mediaSession.setPositionState({
      duration,
      playbackRate: rate > 0 ? rate : 1,
      position: Math.min(position, duration),
    });
  } catch {
    // Ignore errors from browsers that don't fully support setPositionState.
  }
};


// --- useThrottle Hook ---
function useThrottle<T extends (...args: any[]) => any>(
  callback: T,
  delay: number,
) {
  const lastCall = useRef(0);
  const callbackRef = useRef(callback);
  callbackRef.current = callback;

  // Pending trailing call, kept so it can be cancelled on unmount.
  const pending = useRef<{ timer: ReturnType<typeof setTimeout>; args: Parameters<T> } | null>(null);

  React.useEffect(() => {
    return () => {
      if (pending.current) {
        clearTimeout(pending.current.timer);
        pending.current = null;
      }
    };
  }, []);

  return useCallback(
    (...args: Parameters<T>) => {
      const now = Date.now();
      const elapsed = now - lastCall.current;

      if (elapsed >= delay) {
        lastCall.current = now;
        callbackRef.current(...args);
        return;
      }

      // Schedule the trailing call for the *remaining* time. Using the full
      // delay here meant a continuous stream (timeupdate fires ~4x/second)
      // kept pushing the timer out, so the final progress update was never
      // written and the card progress bar stayed frozen.
      if (pending.current) clearTimeout(pending.current.timer);
      const timer = setTimeout(() => {
        lastCall.current = Date.now();
        pending.current = null;
        callbackRef.current(...args);
      }, Math.max(delay - elapsed, 250));
      pending.current = { timer, args };
    },
    [delay],
  );
}
// --- End useThrottle Hook ---

interface SleepTimerInfo {
  timeLeft: number | null;
  isActive: boolean;
  stopWhenCurrentTrackEnds: boolean;
  stopWhenPlaylistEnds: boolean;
}

type ListeningLog = Record<string, number>; // { 'YYYY-MM-DD': seconds }
type PlaybackProgress = Record<string, number>; // { 'podcastId': seconds }
type PodcastDurations = Record<string, number>; // { 'podcastId': seconds }
type RepeatMode = "off" | "one" | "all";

interface PlayOptions {
  expand?: boolean;
  startTime?: number;
}

interface PlayerContextType {
  currentTrack: Podcast | null;
  isPlaying: boolean;
  isExpanded: boolean;
  setIsExpanded: React.Dispatch<React.SetStateAction<boolean>>;
  play: (
    trackId?: string,
    playlist?: Podcast[],
    options?: PlayOptions,
  ) => void;
  autoPlay: (trackId?: string, playlist?: Podcast[]) => void;
  pause: () => void;
  togglePlay: () => void;
  nextTrack: () => boolean;
  prevTrack: () => boolean;
  playRandom: (podcasts: Podcast[]) => void;
  toggleShuffle: () => void;
  isShuffled: boolean;
  closePlayer: () => void;
  audioRef: React.RefObject<HTMLAudioElement>;
  progress: number;
  duration: number;
  playbackError: string | null;
  isBuffering: boolean;
  seek: (time: number) => void;
  seekForward: () => void;
  seekBackward: () => void;
  handleProgressChange: (value: number[]) => void;
  volume: number;
  setVolume: (volume: number) => void;
  toggleMute: () => void;
  history: Podcast[];
  historyLoaded: boolean;
  queue: Podcast[];
  setQueue: React.Dispatch<React.SetStateAction<Podcast[]>>;
  addToQueue: (track: Podcast) => void;
  playTrackFromQueue: (trackId: string) => void;
  removeFromQueue: (trackId: string) => void;
  moveTrackInQueue: (trackId: string, direction: "up" | "down") => void;
  playbackRate: number;
  setPlaybackRate: (rate: number) => void;
  sleepTimer: SleepTimerInfo;
  setSleepTimer: (minutes: number | null, options?: { stopWhenCurrentTrackEnds?: boolean; stopWhenPlaylistEnds?: boolean }) => void;
  listeningLog: ListeningLog;
  repeatMode: RepeatMode;
  setRepeatMode: React.Dispatch<React.SetStateAction<RepeatMode>>;
  toggleRepeatMode: () => void;
  playbackProgress: PlaybackProgress;
  podcastDurations: PodcastDurations;
  loadListeningHistory: () => Promise<void>;
}

const PlayerContext = createContext<PlayerContextType | undefined>(undefined);

export const usePlayer = () => {
  const context = useContext(PlayerContext);
  if (!context) {
    throw new Error("usePlayer must be used within a PlayerProvider");
  }
  return context;
};

export const PlayerProvider = ({ children }: { children: React.ReactNode }) => {
  const { podcasts } = usePodcast();
  const { user, loading: userLoading } = useUser();
  const [currentTrack, setCurrentTrack] = useState<Podcast | null>(null);
  const [currentPlaylist, setCurrentPlaylist] = useState<Podcast[] | null>(
    null,
  );
  const [isPlaying, setIsPlaying] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  /** Set when playback stops because of a media/network error. */
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  /** True while the browser is waiting for audio data. */
  const [isBuffering, setIsBuffering] = useState(false);
  const [volume, setVolumeState] = useState(1);
  const [history, setHistory] = useState<Podcast[]>([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [queue, setQueue] = useState<Podcast[]>([]);
  const [originalQueue, setOriginalQueue] = useState<Podcast[]>([]);
  const [isShuffled, setIsShuffled] = useState(false);
  const [playbackRate, setPlaybackRateState] = useState(() => {
    try {
      const stored = localStorage.getItem(PLAYER_PLAYBACK_RATE_KEY);
      if (stored) {
        const parsed = Number.parseFloat(stored);
        if (Number.isFinite(parsed) && parsed >= 0.5 && parsed <= 3) {
          return parsed;
        }
      }
    } catch {
      // Ignore localStorage errors and fall back to 1.
    }
    return 1;
  });
  const [repeatMode, setRepeatMode] = useState<RepeatMode>("off");
  const [sleepTimer, setSleepTimerState] = useState<SleepTimerInfo>({
    timeLeft: null,
    isActive: false,
    stopWhenCurrentTrackEnds: false,
    stopWhenPlaylistEnds: false,
  });
  const [listeningLog, setListeningLog] = useState<ListeningLog>({});
  const [playbackProgress, setPlaybackProgress] = useState<PlaybackProgress>({});
  const [podcastDurations, setPodcastDurations] = useState<PodcastDurations>({});
  const audioRef = useRef<HTMLAudioElement>(null);
  const playPromiseController = useRef<AbortController | null>(null);
  const lastTimeUpdate = useRef(0);
  const isPlayingRef = React.useRef(isPlaying);
  const sleepTimerId = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sleepTimerIntervalId = useRef<ReturnType<typeof setTimeout> | null>(null);
  const currentBlobUrl = useRef<string | null>(null);

  // ── Multi-source failover state ──────────────────────────────────────
  // Which mirror is currently loaded, and the ordered list it came from.
  const sourceCandidatesRef = useRef<string[]>([]);
  const sourceIndexRef = useRef(0);
  // Remembers a mirror that worked so a retry does not start from a dead link.
  const workingSourceRef = useRef<Record<string, string>>({});
  // Saved when the audio element is re-pointed, so playback resumes at the
  // same second on the new mirror instead of restarting.
  const resumeAtRef = useRef(0);
  const shouldResumeRef = useRef(false);
  const currentTrackRef = useRef<Podcast | null>(null);
  // Fires when a mirror stays silent for too long; see onStallDeadline.
  const stallTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    currentTrackRef.current = currentTrack;
  }, [currentTrack]);

  const stopStallWatchdog = useCallback(() => {
    if (stallTimerRef.current) {
      clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
  }, []);

  const armStallWatchdog = useCallback(() => {
    stopStallWatchdog();
    const audio = audioRef.current;
    if (!audio || audio.paused) return;
    const url = sourceCandidatesRef.current[sourceIndexRef.current] ?? "";
    stallTimerRef.current = setTimeout(
      () => audio.dispatchEvent(new Event("stall-deadline")),
      timeoutForSource(url),
    );
  }, [stopStallWatchdog]);


  /** Point the element at the next mirror, keeping the playback position. */
  const advanceSource = useCallback(() => {
    const audio = audioRef.current;
    const candidates = sourceCandidatesRef.current;
    const next = sourceIndexRef.current + 1;

    if (!audio || next >= candidates.length) return false;

    const offset = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
    console.warn(
      `Audio source failed (${candidates[sourceIndexRef.current]}), trying ${candidates[next]}`,
    );
    sourceIndexRef.current = next;
    // Preserve the position and whether we were playing, then re-arm.
    resumeAtRef.current = offset;
    shouldResumeRef.current = !audio.paused;
    audio.src = candidates[next];
    audio.load();
    return true;
  }, []);

  // Mirrors playbackProgress so audio setup can read the saved position
  // without depending on the state object. Reading the state here meant a
  // new object every 5s re-created setAudioSource, which re-ran the
  // podcast-detail effect and restarted playback in a loop.
  const playbackProgressRef = useRef<PlaybackProgress>({});

  useEffect(() => {
    playbackProgressRef.current = playbackProgress;
  }, [playbackProgress]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  // Load data from localStorage or DB on initial mount
  useEffect(() => {
    const loadData = async () => {
      // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
      // ALL USERS: Load history from IndexedDB
      // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
      try {
        const storedHistory = await getHistory();
        if (storedHistory.length > 0) {
          setHistory(storedHistory);
        }

        // A corrupt value is replaced with an empty log instead of throwing:
        // this used to take the whole page down on startup.
        setListeningLog(readJson<ListeningLog>(LISTENING_LOG_KEY, {}));
      } catch (error) {
        console.error("Failed to load local data", error);
      } finally {
        // Mark history as loaded so consumers (e.g. ForYouSection) can
        // distinguish "still hydrating from IndexedDB" from "genuinely empty."
        setHistoryLoaded(true);
      }

      // Load volume, playback rate, playback progress, and last played track
      try {
        const storedVolume = localStorage.getItem(PLAYER_VOLUME_KEY);
        if (storedVolume) {
          const parsedVolume = Number.parseFloat(storedVolume);
          if (!isNaN(parsedVolume)) {
            setVolumeState(parsedVolume);
            if (audioRef.current) audioRef.current.volume = parsedVolume;
          }
        }
        const storedRate = localStorage.getItem(PLAYER_PLAYBACK_RATE_KEY);
        if (storedRate) {
          const parsedRate = Number.parseFloat(storedRate);
          if (Number.isFinite(parsedRate) && parsedRate >= 0.5 && parsedRate <= 3) {
            setPlaybackRateState(parsedRate);
            if (audioRef.current) audioRef.current.playbackRate = parsedRate;
          }
        }
        // Load playback progress from IndexedDB (with 1-month expiry).
        // Seed the ref as well as the state: setAudioSource below runs in
        // this same tick, before React has re-rendered, so reading state here
        // saw an empty object and the resume position was always lost.
        const storedProgress = await getAllProgress();
        if (Object.keys(storedProgress).length > 0) {
            playbackProgressRef.current = storedProgress;
            setPlaybackProgress(storedProgress);
        }
        setPodcastDurations(readJson<PodcastDurations>(PODCAST_DURATIONS_KEY, {}));

        // Load last played from IndexedDB
        const lastPlayedId = await getLastPlayedId();
        if (lastPlayedId) {
            const fullTrackDetails = podcasts.find(p => p.id === lastPlayedId);
            if (fullTrackDetails) {
              setCurrentTrack(fullTrackDetails);
              setAudioSource(fullTrackDetails, false);
            }
        } else {
            // Fallback: try localStorage
            const lastPlayedTrack = readJson<Podcast | null>(LAST_PLAYED_STORAGE_KEY, null);
            if (lastPlayedTrack?.id) {
                const fullTrackDetails = podcasts.find(p => p.id === lastPlayedTrack.id) || lastPlayedTrack;
                setCurrentTrack(fullTrackDetails);
                setAudioSource(fullTrackDetails, false);
            }
        }

      } catch (error) {
        console.error("Failed to load player settings from localStorage", error);
      }
    };
    if (!userLoading && podcasts.length > 0) {
      loadData();
    }
    // `user` is deliberately excluded: UserContext rebuilds the object on
    // every render, and re-running this would revoke the audio source and
    // reset currentTime to 0 while the user is listening. It also reloaded
    // the last-played track whenever a profile was saved.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [podcasts, userLoading]);

  // 🎯 On-demand history loading function (call from Profile page)
  const loadListeningHistory = useCallback(async () => {
    // All users: load from IndexedDB
    const storedHistory = await getHistory();
    if (storedHistory.length > 0) {
      setHistory(storedHistory);
    }
  }, []);

  // Cleanup timers and blob URL
  useEffect(() => {
    return () => {
      if (sleepTimerId.current) clearTimeout(sleepTimerId.current);
      if (sleepTimerIntervalId.current)
        clearInterval(sleepTimerIntervalId.current);
      if (currentBlobUrl.current) {
        URL.revokeObjectURL(currentBlobUrl.current);
      }
    };
  }, []);

  const saveListeningLog = useThrottle((log: ListeningLog) => {
    try {
      localStorage.setItem(LISTENING_LOG_KEY, JSON.stringify(log));
    } catch (error) {
      console.error("Failed to save listening log", error);
    }
  }, 5000);

  // Persist outside the state updater, where React's StrictMode double
  // invocation caused duplicate writes.
  useEffect(() => {
    if (Object.keys(listeningLog).length > 0) {
      saveListeningLog(listeningLog);
    }
  }, [listeningLog]);

  const savePlaybackProgress = useThrottle((trackId: string, currentTime: number, duration: number) => {
    setPlaybackProgress(currentProgress => {
      const newProgress = { ...currentProgress };
      if (duration > 0 && duration - currentTime < 10) {
        // If track is finished, reset progress
        delete newProgress[trackId];
      } else {
        newProgress[trackId] = currentTime;
      }
      // Keep the ref in step so setAudioSource always sees fresh data.
      playbackProgressRef.current = newProgress;
      return newProgress;
    });
    // Persist to IndexedDB (10-second reset + expiry handled inside saveProgress)
    saveProgress(trackId, currentTime, duration).catch((e) =>
      console.error("Failed to save progress to IndexedDB", e),
    );
  }, 5000);

  // useThrottle returns a new function identity on every render, which would
  // re-trigger any effect that depends on it. Pin it so callers can list it
  // as a dependency safely.
  const savePlaybackProgressStable = useRef(savePlaybackProgress);
  savePlaybackProgressStable.current = savePlaybackProgress;

  // Direct save (bypass throttle) — use when switching tracks or on pause/end
  const saveProgressDirect = useCallback((trackId: string, currentTime: number, duration: number) => {
    setPlaybackProgress(prev => {
      const newProgress = { ...prev };
      if (duration > 0 && duration - currentTime < 10) {
        delete newProgress[trackId];
      } else {
        newProgress[trackId] = currentTime;
      }
      playbackProgressRef.current = newProgress;
      return newProgress;
    });
    saveProgress(trackId, currentTime, duration).catch((e) =>
      console.error("Failed to save progress to IndexedDB", e),
    );
  }, []);

  const lastRemoteAt = useRef(0);
  const applyingRemote = useRef(false);

  const { post: postSync } = useCrossTabSync<PlayerSyncMessage>((message) => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
    // An older message can arrive after a newer one across tabs.
    if (message.at && message.at < lastRemoteAt.current) return;
    lastRemoteAt.current = message.at ?? Date.now();
    applyingRemote.current = true;

    try {
      if (message.trackId && message.trackId !== currentTrack.id) {
        // Another tab moved on. Adopt that episode rather than keeping a stale
        // one, which is what made two tabs disagree.
        play(message.trackId, podcasts, { expand: false });
      } else if (typeof message.isPlaying === "boolean") {
        if (message.isPlaying && audio.paused) {
          void audio.play().catch(() => {
            // Another tab asked to play; autoplay may be blocked here, in
            // which case staying paused is the honest outcome.
          });
        } else if (!message.isPlaying && !audio.paused) {
          audio.pause();
        }
      }
    } finally {
      // Released on the next tick so the resulting state changes are not
      // mistaken for local intent and echoed back.
      setTimeout(() => {
        applyingRemote.current = false;
      }, 0);
    }
  });

  /**
   * Sends a deliberate play/pause to the other tabs.
   *
   * Progress ticks are deliberately excluded: they arrive several times a
   * second and would turn two open tabs into a broadcast storm, with both tabs
   * fighting over the audio element.
   */
  const broadcastPlayback = useCallback(
    (isPlayingNow: boolean) => {
      if (applyingRemote.current) return;
      postSync({
        type: "playback",
        isPlaying: isPlayingNow,
        trackId: currentTrack?.id ?? null,
        at: Date.now(),
      });
    },
    [postSync, currentTrack?.id],
  );

  const pause = useCallback(() => {
    if (playPromiseController.current) {
      playPromiseController.current.abort();
    }
    broadcastPlayback(false);
    if (audioRef.current && currentTrack) {
      const currentTime = audioRef.current.currentTime;
      const currentDuration = audioRef.current.duration;
      // Update in-memory state
      setPlaybackProgress(prev => {
        const newProgress = { ...prev };
        if (currentDuration > 0 && currentDuration - currentTime < 10) {
          delete newProgress[currentTrack.id];
        } else {
          newProgress[currentTrack.id] = currentTime;
        }
        return newProgress;
      });
      // Save directly to IndexedDB on pause (bypass throttle)
      saveProgress(currentTrack.id, currentTime, currentDuration).catch((e) =>
        console.error("Failed to save progress to IndexedDB on pause", e),
      );
      // The storage screen asks "when was this last heard", and the progress
      // record cannot answer it: it expires after 30 days and resets to zero
      // near the end, so "finished" and "never started" are indistinguishable.
      markDownloadPlayed(currentTrack.id, {
        completed: currentDuration > 0 && currentDuration - currentTime < 10,
      }).catch((e) => console.error("Failed to record playback on download", e));
    }
    audioRef.current?.pause();
    setIsPlaying(false);
  }, [currentTrack, user, broadcastPlayback]);

  const setAudioSource = useCallback(
    async (
      track: Podcast,
      shouldAutoPlay = true,
      options: PlayOptions = {},
    ) => {
      if (!audioRef.current) return;

      // Revoke previous blob URL if it exists
      if (currentBlobUrl.current) {
        URL.revokeObjectURL(currentBlobUrl.current);
        currentBlobUrl.current = null;
      }

      // Ordered mirrors for this episode. A mirror that worked before is put first
      // so a replay does not start by retrying a link that is known to be dead.
      const candidates = audioCandidates(track);
      const knownGood = workingSourceRef.current[track.id];
      const ordered = knownGood
        ? [knownGood, ...candidates.filter((url) => url !== knownGood)]
        : candidates;

      let sourceUrl = ordered[0] ?? "";
      const offlineAudio = await getAudio(track.id);

      if (offlineAudio) {
        sourceUrl = URL.createObjectURL(offlineAudio);
        currentBlobUrl.current = sourceUrl;
      }

      // Extra safety check: ensure audioRef.current still exists
      if (!audioRef.current) return;

      sourceCandidatesRef.current = ordered;
      sourceIndexRef.current = 0;

      // A fresh source clears the previous failure.
      setPlaybackError(null);
      setIsBuffering(false);

      if (audioRef.current.src !== sourceUrl) {
        audioRef.current.src = sourceUrl;
      }
      
      // Read the saved position from the ref, not from state. State is a
      // fresh object every time progress is saved, and using it here made
      // setAudioSource change identity, which re-ran the podcast-detail
      // effect and restarted the same track in a loop.
      const savedProgress = playbackProgressRef.current[track.id];
      // `startTime` from a shared link (?t=125) overrides saved progress for
      // this play call only; it is not stored back to playbackProgressRef so
      // switching to a different track later won't reuse a stale startTime.
      const startTime = options.startTime;
      let targetTime: number;
      if (startTime !== undefined && Number.isFinite(startTime) && startTime >= 0) {
        targetTime = startTime;
      } else if (savedProgress && savedProgress > 0) {
        targetTime = savedProgress;
      } else {
        targetTime = 0;
      }
      if (targetTime > 0) {
        setProgress(targetTime);
        // Setting currentTime can only happen after metadata is loaded.
        const setTime = () => {
          if (audioRef.current) {
            try {
              audioRef.current.currentTime = targetTime;
            } catch {
              // Some streams reject seeking before they are seekable.
            }
          }
          audioRef.current?.removeEventListener("loadedmetadata", setTime);
        };
        audioRef.current.addEventListener("loadedmetadata", setTime);
      } else {
        setProgress(0);
      }
  
      if (options.expand) {
        setIsExpanded(true);
      }
  
      if (!shouldAutoPlay) {
        setIsPlaying(false);
        return;
      }
  
      if (playPromiseController.current) {
        playPromiseController.current.abort();
      }
      playPromiseController.current = new AbortController();
      const { signal } = playPromiseController.current;
  
      try {
        await audioRef.current.play();
        if (signal.aborted) {
          return;
        }
  
        setIsPlaying(true);
        broadcastPlayback(true);
        audioRef.current.playbackRate = playbackRate;
        lastTimeUpdate.current = Date.now();
      } catch (e: any) {
        if (e.name !== "AbortError") {
          console.error("Playback failed", e);
          setIsPlaying(false);
        }
      } finally {
        if (!signal.aborted) {
          playPromiseController.current = null;
        }
      }
    },
    // playbackProgress is intentionally excluded: it is read through
    // playbackProgressRef. Depending on it re-created this callback on every
    // progress save, which re-ran the podcast-detail effect and restarted
    // playback every few seconds.
    [playbackRate],
  );

  const addToHistory = useCallback((track: Podcast) => {
    const newHistory = [
      track,
      ...history.filter((item) => item.id !== track.id),
    ].slice(0, 50);

    setHistory(newHistory);

    // Save to IndexedDB (all users)
    addToHistoryDB(track).catch((err) =>
      console.error("Failed to save history to IndexedDB", err),
    );

    // Save last played to localStorage (for quick access)
    try {
      localStorage.setItem(LAST_PLAYED_STORAGE_KEY, JSON.stringify(track));
    } catch (e) {
      console.error("Failed to save last played track", e);
    }

    // Also save last played ID to IndexedDB (persistent across storage clear)
    saveLastPlayedId(track.id).catch((err) =>
      console.error("Failed to save last played ID to IndexedDB", err),
    );
  }, [history]);

  const playInternal = useCallback(
    (
      trackId?: string,
      playlist: Podcast[] = podcasts,
      shouldAutoPlay = true,
      options: PlayOptions = {},
    ) => {
      // Save progress of the current track before switching (bypass throttle)
      if (audioRef.current && currentTrack) {
        saveProgressDirect(currentTrack.id, audioRef.current.currentTime, audioRef.current.duration);
      }
        
      const playlistToUse =
        playlist && playlist.length > 0 ? playlist : podcasts;

      let trackToPlay: Podcast | undefined | null = null;
      let startFromIndex = 0;

      if (trackId) {
        startFromIndex = playlistToUse.findIndex((p) => p.id === trackId);
        if (startFromIndex !== -1) {
          trackToPlay = playlistToUse[startFromIndex];
        } else {
          // The requested track is outside the list we were handed (the
          // default `podcasts` is only the newest 50). Without this the call
          // was a silent no-op, so "Surprise Me", resume and repeat-one did
          // nothing for any older episode.
          const fallback =
            queue.find((p) => p.id === trackId) ||
            currentPlaylist?.find((p) => p.id === trackId) ||
            history.find((p) => p.id === trackId) ||
            null;
          if (fallback) {
            trackToPlay = fallback;
            startFromIndex = 0;
          }
        }
      } else if (currentTrack) {
         trackToPlay = currentTrack;
         startFromIndex = playlistToUse.findIndex(
            (p) => p.id === trackToPlay!.id,
          );
      } else {
        trackToPlay = playlistToUse.length > 0 ? playlistToUse[0] : null;
        if (trackToPlay) {
          startFromIndex = playlistToUse.findIndex(
            (p) => p.id === trackToPlay!.id,
          );
        }
      }

      if (trackToPlay) {
        if (options.expand) {
          setIsExpanded(true);
        }
        
        if (currentTrack?.id !== trackToPlay.id) {
          const newQueue = playlistToUse.slice(startFromIndex + 1);
          setCurrentPlaylist(playlistToUse);
          setQueue(newQueue);
          setOriginalQueue(newQueue);
          setIsShuffled(false); 
          setCurrentTrack(trackToPlay);
          setProgress(0);
          addToHistory(trackToPlay);
        }

        setAudioSource(trackToPlay, shouldAutoPlay, options);
      }
    },
    [podcasts, currentTrack, addToHistory, setAudioSource, queue, currentPlaylist, history],
  );

  const play = useCallback(
    (trackId?: string, playlist?: Podcast[], options?: PlayOptions) => {
      playInternal(trackId, playlist, true, options);
    },
    [playInternal],
  );

  const autoPlay = useCallback(
    (trackId?: string, playlist?: Podcast[]) => {
      playInternal(trackId, playlist, false);
    },
    [playInternal],
  );

  const togglePlay = useCallback(async () => {
    if (isPlaying) {
      pause();
    } else {
      if (currentTrack) {
        if (audioRef.current) {
          audioRef.current.play().then(() => setIsPlaying(true)).catch(e => console.error("Toggle play failed", e));
        }
      } else {
        // All users: get last played from IndexedDB
        let trackToPlayId: string | null = null;
        try {
          const lastId = await getLastPlayedId();
          if (lastId) {
            trackToPlayId = lastId;
          }
        } catch (err) {
          console.error("Error fetching last played track:", err);
        }
        
        if (trackToPlayId) {
            play(trackToPlayId, podcasts, { expand: false });
        } else {
            // Fallback: try localStorage
            const lastPlayed = readJson<Podcast | null>(LAST_PLAYED_STORAGE_KEY, null);
            if (lastPlayed?.id) {
                play(lastPlayed.id, podcasts, { expand: false });
            } else if (podcasts.length > 0) {
                 play(podcasts[0].id, podcasts, { expand: false });
            }
        }
      }
    }
  }, [isPlaying, pause, play, currentTrack, podcasts, user]);

  const findCurrentTrackIndex = useCallback(() => {
    const playlist = currentPlaylist || podcasts;
    return currentTrack
      ? playlist.findIndex((p) => p.id === currentTrack.id)
      : -1;
  }, [currentTrack, podcasts, currentPlaylist]);

  const playTrackFromQueue = useCallback(
    (trackId: string, options?: PlayOptions) => {
      const trackIndex = queue.findIndex((t) => t.id === trackId);
      if (trackIndex !== -1) {
        const trackToPlay = queue[trackIndex];
        const newQueue = queue.slice(trackIndex + 1);
        
        // Save progress of the old track before switching (bypass throttle)
        if (audioRef.current && currentTrack) {
            saveProgressDirect(currentTrack.id, audioRef.current.currentTime, audioRef.current.duration);
        }
        
        setCurrentTrack(trackToPlay);
        addToHistory(trackToPlay);
        setQueue(newQueue);

        if (!isShuffled) {
          setOriginalQueue(newQueue);
        }

        const fullRemainingPlaylist = [trackToPlay, ...newQueue];
        if (currentPlaylist) {
          const currentTrackIdxInFullPlaylist = currentPlaylist.findIndex(p => p.id === trackToPlay.id);
          if (currentTrackIdxInFullPlaylist === -1) {
             setCurrentPlaylist(fullRemainingPlaylist);
          }
        } else {
          setCurrentPlaylist(fullRemainingPlaylist);
        }

        setAudioSource(trackToPlay, true, options);
      }
    },
    [queue, addToHistory, setAudioSource, isShuffled, currentPlaylist, currentTrack]
  );

  /** Plays the next track. Returns false when there was none to play. */
  const nextTrack = useCallback((): boolean => {
    if (queue.length > 0) {
      const nextTrackInQueue = queue[0];
      playTrackFromQueue(nextTrackInQueue.id);
      return true;
    }

    if (repeatMode === "all" && currentPlaylist && currentPlaylist.length > 0) {
      const currentIndex = findCurrentTrackIndex();
      const nextIndex = (currentIndex + 1) % currentPlaylist.length;
      play(currentPlaylist[nextIndex].id, currentPlaylist);
      return true;
    }

    // Nothing left to play. This used to be a silent no-op, so the player kept
    // showing "playing" (and the OS kept showing a playing track) long after
    // the last episode ended.
    setIsPlaying(false);
    setIsBuffering(false);
    return false;
  }, [queue, play, playTrackFromQueue, currentPlaylist, repeatMode, findCurrentTrackIndex]);

  /**
   * The episode that would play if the listener pressed next, without playing
   * it. Derived from exactly the same rules as nextTrack, so the prefetch and
   * the real transition can never disagree about what comes next.
   */
  const peekNextTrack = useCallback((): Podcast | null => {
    if (queue.length > 0) return queue[0];

    if (repeatMode === "all" && currentPlaylist && currentPlaylist.length > 0) {
      const nextIndex = (findCurrentTrackIndex() + 1) % currentPlaylist.length;
      return currentPlaylist[nextIndex] ?? null;
    }
    return null;
  }, [queue, currentPlaylist, repeatMode, findCurrentTrackIndex]);

  // Warm the episode that comes next so pressing next has no gap. Held back
  // until the current track is under way, and skipped entirely when paused:
  // there is nothing to be ready for.
  const nextToPrefetch = peekNextTrack();
  useNextTrackPrefetch(nextToPrefetch, { enabled: isPlaying && !isExpanded });

  /** Plays the previous track. Returns false when there was none to play. */
  const prevTrack = useCallback((): boolean => {
    const playlist = currentPlaylist || podcasts;
    if (!playlist || playlist.length === 0) return false;

    const currentIndex = findCurrentTrackIndex();

    if (currentIndex > 0) {
      const prevTrackId = playlist[currentIndex - 1].id;
      play(prevTrackId, playlist);
      return true;
    }
    if (repeatMode === "all") {
      const lastTrackId = playlist[playlist.length - 1].id;
      play(lastTrackId, playlist);
      return true;
    }
    return false;
  }, [currentPlaylist, podcasts, play, findCurrentTrackIndex, repeatMode]);

  /**
   * Whether a "next" or "previous" button has anywhere to go.
   *
   * Mirrors the branches inside nextTrack and prevTrack exactly, so the lock
   * screen never offers a button that the click would refuse. A queue entry
   * counts even when repeat is off, because that is the branch the handler
   * takes first.
   */
  const canGoToNext = queue.length > 0 ||
    (repeatMode === "all" && !!currentPlaylist && currentPlaylist.length > 0);

  const canGoToPrevious = useMemo(() => {
    const playlist = currentPlaylist || podcasts;
    if (!playlist || playlist.length === 0) return false;
    return findCurrentTrackIndex() > 0 || repeatMode === "all";
  }, [currentPlaylist, podcasts, findCurrentTrackIndex, repeatMode]);

  const handleTrackEnd = useCallback(() => {
    if (currentTrack && audioRef.current) {
      const finalTime = audioRef.current.duration;
      // Save directly to IndexedDB on track end (bypass throttle, track won't get more timeupdate events)
      setPlaybackProgress(prev => {
        const newProgress = { ...prev };
        delete newProgress[currentTrack.id];
        return newProgress;
      });
      saveProgress(currentTrack.id, finalTime, finalTime).catch((e) =>
        console.error("Failed to save progress to IndexedDB on track end", e),
      );
    }
    // Check if we should stop when current track ends
    if (sleepTimer.stopWhenCurrentTrackEnds) {
      pause();
      setSleepTimerState({ timeLeft: null, isActive: false, stopWhenCurrentTrackEnds: false, stopWhenPlaylistEnds: false });
      return;
    }

    // Check if we should stop when playlist ends
    if (sleepTimer.stopWhenPlaylistEnds) {
      // Check if there are more tracks in the queue or playlist
      const hasNextInQueue = queue.length > 0;
      const hasNextInPlaylist = repeatMode === "all" && currentPlaylist && currentPlaylist.length > 0;
      
      if (!hasNextInQueue && !hasNextInPlaylist) {
        // This is the last track
        pause();
        setSleepTimerState({ timeLeft: null, isActive: false, stopWhenCurrentTrackEnds: false, stopWhenPlaylistEnds: false });
        return;
      }
    }

    if (repeatMode === "one" && currentTrack) {
      seek(0);
      play(currentTrack.id);
    } else {
      nextTrack();
    }
  }, [currentTrack, sleepTimer, queue, currentPlaylist, repeatMode, pause, nextTrack, play, user]);

  const playRandom = useCallback((podcastsToShuffle: Podcast[]) => {
    if (podcastsToShuffle.length === 0) return;
    const randomIndex = Math.floor(Math.random() * podcastsToShuffle.length);
    const randomPodcast = podcastsToShuffle[randomIndex];
    play(randomPodcast.id, podcastsToShuffle);
  }, [play]);

  const toggleShuffle = useCallback(() => {
    if (isShuffled) {
      setQueue(originalQueue);
      setIsShuffled(false);
    } else {
      const shuffled = [...queue];
      // Fisher-Yates (aka Knuth) Shuffle
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      setQueue(shuffled);
      setIsShuffled(true);
    }
  }, [isShuffled, queue, originalQueue]);


  const closePlayer = useCallback(() => {
    if (audioRef.current) {
      pause();
      audioRef.current.src = "";
       if (currentBlobUrl.current) {
        URL.revokeObjectURL(currentBlobUrl.current);
        currentBlobUrl.current = null;
      }
    }
    // Don't clear last played track from local storage
    const lastTrack = currentTrack;
    if(lastTrack) {
       try {
        localStorage.setItem(LAST_PLAYED_STORAGE_KEY, JSON.stringify(lastTrack));
      } catch(e) {
          console.error("Failed to save last played track", e);
      }
    }
    setCurrentTrack(null);
    setIsPlaying(false);
    setQueue([]);
    setCurrentPlaylist(null);
    setProgress(0);
    setDuration(0);
  }, [pause, currentTrack]);

  const seek = (time: number) => {
    if (audioRef.current) {
      audioRef.current.currentTime = time;
      setProgress(time);
      updateMediaSessionPosition(audioRef.current.duration, time, playbackRate);
    }
  };

  const handleProgressChange = (value: number[]) => {
    seek(value[0]);
  };

  /**
 * Moves the playhead by a signed number of seconds, clamped to the track.
 *
 * One function serves the on-screen buttons, the keyboard shortcuts and the
 * headset's seek buttons, so a headset press cannot drift from a click: the
 * three cannot disagree about what ten seconds means.
 */
const seekBy = useCallback((seconds: number) => {
  if (!audioRef.current) return;
  const audio = audioRef.current;
  const limit = Number.isFinite(audio.duration) ? audio.duration : Infinity;
  seek(Math.min(Math.max(audio.currentTime + seconds, 0), limit));
}, [seek]);

const seekForward = useCallback(() => {
  seekBy(SEEK_STEP_SECONDS);
}, [seekBy]);

const seekBackward = useCallback(() => {
  seekBy(-SEEK_STEP_SECONDS);
}, [seekBy]);

  // Remember the level set before muting so unmute can restore it, instead
  // of jumping to a hardcoded 0.5.
  const lastVolumeRef = useRef(1);

  const setVolume = useCallback((vol: number) => {
    if (vol > 0) lastVolumeRef.current = vol;
    if (audioRef.current) {
      audioRef.current.volume = vol;
      setVolumeState(vol);
      try {
        localStorage.setItem(PLAYER_VOLUME_KEY, vol.toString());
      } catch (error) {
        console.error("Failed to save volume to localStorage", error);
      }
    }
  }, []);

  /** Unmutes back to the previous level rather than a fixed value. */
  const toggleMute = useCallback(() => {
    setVolume(volume > 0 ? 0 : (lastVolumeRef.current || 0.5));
  }, [setVolume, volume]);

  const setPlaybackRate = (rate: number) => {
    if (audioRef.current) {
      audioRef.current.playbackRate = rate;
    }
    setPlaybackRateState(rate);
    try {
      localStorage.setItem(PLAYER_PLAYBACK_RATE_KEY, String(rate));
    } catch {
      // Ignore localStorage errors.
    }
    updateMediaSessionPosition(audioRef.current?.duration ?? 0, audioRef.current?.currentTime ?? 0, rate);
  };

  // These three used to be plain functions reading `queue` from the render
  // closure, so two calls batched in one tick lost the first change, and a
  // fresh identity on every render defeated the memoized context value.
  const addToQueue = useCallback((track: Podcast) => {
    setQueue((prev) => {
      if (prev.some((t) => t.id === track.id)) return prev;
      if (currentTrack?.id === track.id) return prev;
      const next = [...prev, track];
      if (!isShuffled) setOriginalQueue(next);
      return next;
    });
  }, [currentTrack?.id, isShuffled]);

  const removeFromQueue = useCallback((trackId: string) => {
    setQueue((prev) => {
      const next = prev.filter((t) => t.id !== trackId);
      if (next.length === prev.length) return prev;
      if (!isShuffled) setOriginalQueue(next);
      return next;
    });
    if (isShuffled) {
      setOriginalQueue((prev) => prev.filter((t) => t.id !== trackId));
    }
    // Also drop it from the active playlist. Leaving it there meant
    // "previous" and repeat-all kept playing a track the user had just
    // removed from the queue.
    setCurrentPlaylist((prev) => {
      if (!prev) return prev;
      const next = prev.filter((t) => t.id !== trackId);
      return next.length === prev.length ? prev : next;
    });
  }, [isShuffled]);

  const moveTrackInQueue = useCallback((trackId: string, direction: "up" | "down") => {
    const reorder = (list: Podcast[]) => {
      const index = list.findIndex(t => t.id === trackId);
      if (index === -1) return list;

      const newIndex = direction === 'up' ? index - 1 : index + 1;
      if (newIndex < 0 || newIndex >= list.length) return list;

      const newList = [...list];
      const [movedTrack] = newList.splice(index, 1);
      newList.splice(newIndex, 0, movedTrack);

      return newList;
    }

    setQueue(prev => reorder(prev));
    if (!isShuffled) {
       setOriginalQueue(prev => reorder(prev));
    }
  }, [isShuffled]);

  const toggleRepeatMode = () => {
    setRepeatMode((prev) => {
      if (prev === "off") return "all";
      if (prev === "all") return "one";
      return "off";
    });
  };


  const onTimeUpdate = () => {
    if (audioRef.current) {
      const now = Date.now();
      const delta = (now - lastTimeUpdate.current) / 1000;
      lastTimeUpdate.current = now;

      if (isPlayingRef.current && delta > 0 && delta < 5) {
        // The localStorage write used to sit inside the updater, which React
        // invokes twice in StrictMode — so every tick wrote twice. Keep the
        // updater pure and persist in an effect instead.
        // Bucket by local date: toISOString() is UTC, which filed evening
        // listening in Bangladesh on the wrong day.
        const at = new Date(now);
        const day = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
        setListeningLog((prevLog) => ({
          ...prevLog,
          [day]: (prevLog[day] || 0) + delta,
        }));
      }

      const currentTime = audioRef.current.currentTime;
      const currentDuration = audioRef.current.duration;
      setProgress(currentTime);
      updateMediaSessionPosition(currentDuration, currentTime, playbackRate);
      
      if (currentTrack && !isNaN(currentDuration) && currentDuration > 0) {
        savePlaybackProgress(currentTrack.id, currentTime, currentDuration);
      }
    }
  };

  const onLoadedMetadata = () => {
    if (audioRef.current && currentTrack) {
        const currentDuration = audioRef.current.duration;
        setDuration(currentDuration);
        setPodcastDurations(prev => {
            const newDurations = { ...prev, [currentTrack.id]: currentDuration };
            try {
                localStorage.setItem(PODCAST_DURATIONS_KEY, JSON.stringify(newDurations));
            } catch (e) {
                console.error("Failed to save durations", e);
            }
            return newDurations;
        });
    }
  };


  const setSleepTimer = useCallback(
    (minutes: number | null, options?: { stopWhenCurrentTrackEnds?: boolean; stopWhenPlaylistEnds?: boolean }) => {
      if (sleepTimerId.current) {
        clearTimeout(sleepTimerId.current);
        sleepTimerId.current = null;
      }
      if (sleepTimerIntervalId.current) {
        clearInterval(sleepTimerIntervalId.current);
        sleepTimerIntervalId.current = null;
      }

      if (minutes === null && !options?.stopWhenCurrentTrackEnds && !options?.stopWhenPlaylistEnds) {
        setSleepTimerState({ timeLeft: null, isActive: false, stopWhenCurrentTrackEnds: false, stopWhenPlaylistEnds: false });
        return;
      }

      // Handle stop when current track ends
      if (options?.stopWhenCurrentTrackEnds) {
        setSleepTimerState({ 
          timeLeft: null, 
          isActive: true, 
          stopWhenCurrentTrackEnds: true,
          stopWhenPlaylistEnds: false 
        });
        return;
      }

      // Handle stop when playlist ends
      if (options?.stopWhenPlaylistEnds) {
        setSleepTimerState({ 
          timeLeft: null, 
          isActive: true, 
          stopWhenCurrentTrackEnds: false,
          stopWhenPlaylistEnds: true 
        });
        return;
      }

      // Handle time-based timer
      if (minutes === null || minutes <= 0) {
        setSleepTimerState({ timeLeft: null, isActive: false, stopWhenCurrentTrackEnds: false, stopWhenPlaylistEnds: false });
        return;
      }

      const endTime = Date.now() + minutes * 60 * 1000;
      setSleepTimerState({ timeLeft: minutes * 60, isActive: true, stopWhenCurrentTrackEnds: false, stopWhenPlaylistEnds: false });

      sleepTimerId.current = setTimeout(() => {
        pause();
        setSleepTimerState({ timeLeft: null, isActive: false, stopWhenCurrentTrackEnds: false, stopWhenPlaylistEnds: false });
        if (sleepTimerIntervalId.current) {
          clearInterval(sleepTimerIntervalId.current);
        }
      }, minutes * 60 * 1000);

      sleepTimerIntervalId.current = setInterval(() => {
        const newTimeLeft = Math.round((endTime - Date.now()) / 1000);
        if (newTimeLeft > 0) {
          setSleepTimerState({ timeLeft: newTimeLeft, isActive: true, stopWhenCurrentTrackEnds: false, stopWhenPlaylistEnds: false });
        } else {
          setSleepTimerState({ timeLeft: null, isActive: false, stopWhenCurrentTrackEnds: false, stopWhenPlaylistEnds: false });
          if (sleepTimerIntervalId.current) {
            clearInterval(sleepTimerIntervalId.current);
          }
        }
      }, 1000);
    },
    [pause],
  );

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const throttledTimeUpdate = onTimeUpdate;
    // Kept in a variable so the same reference is used for remove below.
    // Previously the removal passed a *new* arrow function, so the listener
    // was never detached and accumulated on every track change.
    const onPlay = () => { lastTimeUpdate.current = Date.now(); };
    const onPause = () => { onTimeUpdate(); };

    // A dropped connection or a 404 used to leave the UI showing "playing"
    // forever with no sound, because nothing listened for media errors.
    const onError = () => {
      // Prefer another mirror before telling the listener anything went wrong.
      if (advanceSource()) return;

      const code = audio.error?.code;
      const isNetwork = code === 2 || code === 3;
      console.error("Audio error:", audio.error);
      setIsPlaying(false);
      if (navigator.mediaSession) {
        navigator.mediaSession.playbackState = "paused";
      }
      setPlaybackError(
        isNetwork
          ? "সংযোগ বিচ্ছিন্ন হয়েছে। আবার চেষ্টা করুন।"
          : "এই অডিওটি এখন চালু করা যায়নি।",
      );
    };
    const onStalled = () => {
      if (audio.paused === false) { setIsBuffering(true); armStallWatchdog(); }
    };
    const onPlaying = () => {
      setIsBuffering(false);
      stopStallWatchdog();
      // Remember which mirror actually delivered audio, so replaying this
      // episode later goes straight to it instead of the dead primary.
      const url = sourceCandidatesRef.current[sourceIndexRef.current];
      const trackId = currentTrackRef.current?.id;
      if (url && trackId) workingSourceRef.current[trackId] = url;
    };
    // A mirror that accepts the connection but never delivers audio would
    // otherwise leave the player buffering forever. Give it a deadline.
    const onStallDeadline = () => {
      if (audio.paused) return;
      if (advanceSource()) return;
      setIsBuffering(false);
      setPlaybackError("অডিও লোড হতে অনেক সময় লাগছে। সংযোগ দেখে আবার চেষ্টা করুন।");
    };
    const onWaiting = () => { setIsBuffering(true); armStallWatchdog(); };
    const onCanPlay = () => { setIsBuffering(false); stopStallWatchdog(); };
    const onOffline = () => { setIsPlaying(false); };

    audio.addEventListener("timeupdate", throttledTimeUpdate);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("loadedmetadata", onLoadedMetadata);
    audio.addEventListener("ended", handleTrackEnd);
    audio.addEventListener("error", onError);
    audio.addEventListener("stalled", onStalled);
    audio.addEventListener("waiting", onWaiting);
    audio.addEventListener("stall-deadline", onStallDeadline);
    audio.addEventListener("canplay", onCanPlay);
    audio.addEventListener("playing", onPlaying);
    window.addEventListener("offline", onOffline);
    audio.volume = volume;

    return () => {
      audio.removeEventListener("timeupdate", throttledTimeUpdate);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("loadedmetadata", onLoadedMetadata);
      audio.removeEventListener("ended", handleTrackEnd);
      audio.removeEventListener("error", onError);
      audio.removeEventListener("stalled", onStalled);
      audio.removeEventListener("waiting", onWaiting);
      audio.removeEventListener("stall-deadline", onStallDeadline);
      stopStallWatchdog();
      audio.removeEventListener("canplay", onCanPlay);
      audio.removeEventListener("playing", onPlaying);
      window.removeEventListener("offline", onOffline);
    };
  }, [handleTrackEnd, volume, currentTrack]);

   // Media Session API Integration
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;

    if (!currentTrack) {
      // Nothing is loaded: tell the platform so it stops showing controls for
      // a track that is no longer there.
      navigator.mediaSession.metadata = null;
      navigator.mediaSession.playbackState = "none";
      for (const action of MEDIA_SESSION_ACTIONS) {
        trySetActionHandler(action, null);
      }
      return;
    }

    navigator.mediaSession.metadata = new MediaMetadata({
      title: currentTrack.title,
      artist: Array.isArray(currentTrack.artist)
        ? currentTrack.artist.join(", ")
        : currentTrack.artist,
      album: buildMediaAlbum(currentTrack, APP_TITLE),
      artwork: buildMediaArtwork(currentTrack),
    });

    // Handlers are registered once per track. Each one is wrapped because
    // setActionHandler throws NotSupportedError for an action the browser does
    // not implement, and one unsupported action must not cost us all the
    // others — seekto in particular is missing on several Android builds.
    trySetActionHandler("play", () => togglePlay());
    trySetActionHandler("pause", () => togglePlay());
    trySetActionHandler("previoustrack", () => prevTrack());
    trySetActionHandler("nexttrack", () => nextTrack());
    trySetActionHandler("seekbackward", (details) => seekBy(details?.seekOffset ?? SEEK_STEP_SECONDS * -1));
    trySetActionHandler("seekforward", (details) => seekBy(details?.seekOffset ?? SEEK_STEP_SECONDS));
    trySetActionHandler("seekto", (details) => {
      // A scrub on the lock screen arrives as an absolute time.
      if (typeof details?.seekTime === "number") {
        seek(details.seekTime);
      }
    });
  }, [currentTrack, togglePlay, prevTrack, nextTrack, seek, seekBy]);

  /**
   * The lock screen hides a track button when its handler is null, which is the
   * honest state at the ends of a queue: pressing "next" on the last track of a
   * playlist with repeat off does nothing, so showing the button invites a
   * button that does nothing.
   */
  useEffect(() => {
    if (!("mediaSession" in navigator) || !currentTrack) return;

    trySetActionHandler("nexttrack", canGoToNext ? () => nextTrack() : null);
    trySetActionHandler("previoustrack", canGoToPrevious ? () => prevTrack() : null);
  }, [currentTrack, canGoToNext, canGoToPrevious, nextTrack, prevTrack]);

  /**
   * Keeps the lock screen's progress bar in step with the audio.
   *
   * Driven by the audio's own events rather than a timer, so a seek, a speed
   * change or a mirror switch updates it on the next tick instead of up to a
   * second later, and it does no work at all while nothing is playing.
   *
   * `duration` is a dependency because a paused track emits no events at all:
   * without it, the one moment that matters — the audio finishing loading
   * before anything is pressed — would go by unnoticed and the lock screen
   * would keep showing an empty progress bar for a track that is ready.
   */
  useEffect(() => {
    if (!("mediaSession" in navigator) || !currentTrack) return;
    const audio = audioRef.current;
    if (!audio) return;

    const syncPosition = () => {
      const totalSeconds = audio.duration;
      const position = audio.currentTime;

      // Before the metadata arrives these are NaN, and NaN is not a duration.
      // Reporting one throws inside the browser and leaves the lock screen
      // showing whatever it had before.
      if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return;
      if (!Number.isFinite(position) || position < 0) return;

      try {
        navigator.mediaSession.setPositionState({
          duration: totalSeconds,
          playbackRate: audio.playbackRate,
          // A seek past the end would be rejected as out of range.
          position: Math.min(position, totalSeconds),
        });
      } catch (error) {
        // Safari throws if the state races a track change; the next event is
        // close enough that there is nothing worth showing the listener.
        console.debug("Media session position rejected:", error);
      }
    };

    syncPosition();

    const events = [
      "timeupdate", "seeked", "ratechange",
      "loadedmetadata", "loadeddata", "durationchange", "canplay",
    ] as const;
    for (const event of events) audio.addEventListener(event, syncPosition);

    return () => {
      for (const event of events) audio.removeEventListener(event, syncPosition);
    };
  }, [currentTrack, duration, isPlaying, playbackRate]);

  // Update playback state for Media Session
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    // A track that has loaded but not been started is "paused", not "none".
    // Reading the state from currentTrack as well as isPlaying matters because
    // the metadata effect above clears the state to "none" while nothing is
    // loaded, and that happens before this one runs.
    navigator.mediaSession.playbackState = currentTrack
      ? isPlaying ? "playing" : "paused"
      : "none";
  }, [isPlaying, currentTrack]);


  // Without memoizing, this object is new on every render, and `progress`
  // changes ~4x/second while playing — so every usePlayer() consumer
  // (every podcast card, the sidebar, the search dialog) re-rendered with
  // each tick.
  const value = useMemo(() => ({
    currentTrack,
    isPlaying,
    playbackError,
    isBuffering,
    isExpanded,
    setIsExpanded,
    play,
    autoPlay,
    pause,
    togglePlay,
    nextTrack,
    prevTrack,
    playRandom,
    toggleShuffle,
    isShuffled,
    closePlayer,
    audioRef,
    progress,
    duration,
    seek,
    seekForward,
    seekBackward,
    handleProgressChange,
    volume,
    setVolume,
    toggleMute,
    history,
    historyLoaded,
    queue,
    setQueue,
    addToQueue,
    playTrackFromQueue,
    removeFromQueue,
    moveTrackInQueue,
    playbackRate,
    setPlaybackRate,
    sleepTimer,
    setSleepTimer,
    listeningLog,
    repeatMode,
    setRepeatMode,
    toggleRepeatMode,
    playbackProgress,
    podcastDurations,
    loadListeningHistory,
  }), [
    currentTrack, isPlaying, playbackError, isBuffering, isExpanded, setIsExpanded,
    play, autoPlay, pause, togglePlay, nextTrack, prevTrack, playRandom,
    toggleShuffle, isShuffled, closePlayer, audioRef, progress, duration, seek,
    seekForward, seekBackward, handleProgressChange, volume, setVolume, toggleMute, history,
    historyLoaded,
    queue, setQueue, addToQueue, playTrackFromQueue, removeFromQueue,
    moveTrackInQueue, playbackRate, setPlaybackRate, sleepTimer, setSleepTimer,
    listeningLog, repeatMode, setRepeatMode, toggleRepeatMode, playbackProgress,
    podcastDurations, loadListeningHistory,
  ]);

  return (
    <PlayerContext.Provider value={value}>
      {children}
      <audio ref={audioRef} />
    </PlayerContext.Provider>
  );
};

    
