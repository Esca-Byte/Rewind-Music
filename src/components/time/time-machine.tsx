"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Check, DownloadCloud, Rewind, WifiOff, X } from "lucide-react";

import { openUpdateDownload } from "@/lib/app-updates";
import { extractAlbumAccentHex } from "@/lib/dynamic-color";
import { persistEqState } from "@/lib/audio-eq";
import {
  buildFullVaultBackup,
  downloadVaultBackupFile,
  parseFullVaultBackup,
} from "@/lib/vault-backup";

import {
  playlists,
  type Playlist,
} from "@/lib/time/playlists";
import { buildSmartAutoPlaylists } from "@/lib/time/smart-playlists";
import { isTimeTrack, type TimeTrack } from "@/lib/time/types";
import { getSimilarTracks } from "@/lib/time/similar-tracks";
import {
  generateSmartQueueTracks,
  getSmartQueueMode,
  trackMatchesSmartMode,
  type SmartQueueModeId,
} from "@/lib/time/smart-queue";
import {
  EMPTY_TASTE_PROFILE,
  fetchTasteRecommendations,
  readCachedTasteTracks,
  readTasteProfile,
  writeTasteProfile,
  type TasteProfile,
} from "@/lib/time/taste-onboarding";
import { getTrackCoverUrl } from "@/components/time/album-object";
import {
  isTauriEnvironment,
  searchTracks,
  prefetchAudioStreamUrl,
  getDownloadsPath,
  downloadTrackOffline,
  scanDownloadsFolder,
  deleteDownloadedTrack,
  minimizeAppWindow,
  toggleMaximizeAppWindow,
  closeAppWindow,
  isAppWindowMaximized,
  fetchSpotifyPlaylist,
  matchSpotifyTracksBatch,
  showMiniPlayerWindow,
  hideMiniPlayerWindow,
  restoreMainWindow,
  setCloseToTrayPreference,
  updateDiscordPresence,
  clearDiscordPresence,
  scanLocalMusicFolders,
} from "@/lib/tauri-audio";
import { emit, listen } from "@tauri-apps/api/event";
import { open as openFolderDialog } from "@tauri-apps/plugin-dialog";
import { loadOrBuildDailyMixes, type DailyMoodMix } from "@/lib/time/daily-mixes";
import {
  makePinnedKey,
  readPinnedItems,
  writePinnedItems,
  type PinnedItem,
  type PinnedItemKind,
} from "@/lib/pinned-items";
import {
  MINI_PLAYER_COMMAND_EVENT,
  MINI_PLAYER_READY_EVENT,
  MINI_PLAYER_STATE_EVENT,
  type MiniPlayerCommand,
  type MiniPlayerSnapshot,
} from "@/lib/mini-player";

import type {
  UserPlaylist,
  DownloadedSong,
  View,
  ActivePlaylistDisplay,
  AppTheme,
} from "@/types/music";

// Subcomponents
import { Topbar } from "@/components/layout/Topbar";
import { Sidebar } from "@/components/layout/Sidebar";
import { MobileNav } from "@/components/layout/MobileNav";
import { PersistentPlayer } from "@/components/player/PersistentPlayer";
import { QueueDrawer } from "@/components/player/QueueDrawer";
import { LyricsOverlay } from "@/components/player/LyricsOverlay";
import { AddPlaylistDialog } from "@/components/dialogs/AddPlaylistDialog";
import { AddToPlaylistDialog } from "@/components/dialogs/AddToPlaylistDialog";
import { TrackDetailsDialog } from "@/components/dialogs/TrackDetailsDialog";
import { CommandPalette } from "@/components/dialogs/CommandPalette";
import { TasteOnboardingDialog } from "@/components/dialogs/TasteOnboardingDialog";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";

// Views
import { ExploreView } from "@/components/views/ExploreView";
import { PlaylistView, type BatchDownloadProgress } from "@/components/views/PlaylistView";
import { SearchView } from "@/components/views/SearchView";
import { LibraryView } from "@/components/views/LibraryView";
import { DownloadsView } from "@/components/views/DownloadsView";
import { SettingsView } from "@/components/views/SettingsView";
import { StatsView } from "@/components/views/StatsView";
import { ArtistView } from "@/components/views/ArtistView";
import { AlbumView, type SelectedAlbumRef } from "@/components/views/AlbumView";
import { HomeRightRail } from "@/components/layout/HomeRightRail";

// Core hooks & plugins
import { useListeningLibrary } from "./use-listening-library";
import { useListeningStats } from "./use-listening-stats";
import { useTimePlayer, type SmartQueueFetcherArgs } from "./use-time-player";
import { useMediaKeys } from "./use-media-keys";
import { useSleepTimer } from "./use-sleep-timer";
import { useAppUpdates } from "./use-app-updates";

export type { UserPlaylist, DownloadedSong };

function localDay(value: string | Date | number) {
  const date = typeof value === "string" || typeof value === "number" ? new Date(value) : value;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate()
  ).padStart(2, "0")}`;
}

const SPOTIFY_SYNC_CACHE_KEY = "rewind_spotify_sync_cache_v1";
const SEARCH_CACHE_KEY = "rewind_search_cache_v1";
const RECENT_SEARCHES_KEY = "rewind_recent_searches_v1";
const SAVED_PLAYLISTS_CACHE_KEY = "rewind_saved_playlists_v1";
const DYNAMIC_COLOR_STORAGE_KEY = "rewind-dynamic-album-color";
const CLOSE_TO_TRAY_STORAGE_KEY = "rewind-close-to-tray";
const DISCORD_ENABLED_STORAGE_KEY = "rewind-discord-rpc-enabled";
const DISCORD_CLIENT_ID_STORAGE_KEY = "rewind-discord-client-id";
const LOCAL_FOLDERS_STORAGE_KEY = "rewind-local-music-folders-v1";
const LOCAL_TRACKS_CACHE_KEY = "rewind-local-music-tracks-v1";

type CachedSpotifyTrack = {
  sourceId: string;
  track: TimeTrack;
};

type CachedSpotifyPlaylist = {
  spotifyId: string;
  syncedAt: number;
  title: string;
  tagline: string;
  cover: string;
  tracks: CachedSpotifyTrack[];
};

function readSpotifySyncCache(): Record<string, CachedSpotifyPlaylist> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(SPOTIFY_SYNC_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeSpotifySyncCache(cache: Record<string, CachedSpotifyPlaylist>) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(SPOTIFY_SYNC_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Sync still works when browser storage is unavailable.
  }
}

function readSearchCache(query: string): TimeTrack[] | null {
  if (typeof window === "undefined") return null;
  try {
    const parsed = JSON.parse(localStorage.getItem(SEARCH_CACHE_KEY) || "{}");
    const entry = parsed?.[query];
    if (entry?.savedAt && Date.now() - entry.savedAt < 1000 * 60 * 60 * 24 && Array.isArray(entry.tracks)) {
      return entry.tracks;
    }
  } catch {
    // Search caching is optional.
  }
  return null;
}

function writeSearchCache(query: string, tracks: TimeTrack[]) {
  if (typeof window === "undefined") return;
  try {
    const parsed = JSON.parse(localStorage.getItem(SEARCH_CACHE_KEY) || "{}");
    const entries = Object.entries({ ...parsed, [query]: { savedAt: Date.now(), tracks } })
      .sort(([, left], [, right]) => Number((right as { savedAt?: number }).savedAt || 0) - Number((left as { savedAt?: number }).savedAt || 0))
      .slice(0, 40);
    localStorage.setItem(SEARCH_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Search caching is optional.
  }
}

async function resolveSpotifyPlaylist(
  sourceId: string,
  genre: string,
  cachedBySourceId = new Map<string, TimeTrack>()
) {
  const source = await fetchSpotifyPlaylist(sourceId);
  const tracksToMatch = source.tracks.filter((item) => !cachedBySourceId.has(item.id));
  const matches = tracksToMatch.length ? await matchSpotifyTracksBatch(tracksToMatch) : [];
  let matchIndex = 0;
  const cacheEntries: CachedSpotifyTrack[] = [];
  const tracks = source.tracks.flatMap((item) => {
    const cachedTrack = cachedBySourceId.get(item.id);
    const match = cachedTrack ? null : matches[matchIndex++];
    if (!cachedTrack && !match?.videoId) return [];
    const track = cachedTrack
      ? {
          ...cachedTrack,
          title: item.title,
          artist: item.artist,
          album: source.title,
          genre,
          duration: item.duration || cachedTrack.duration,
        }
      : {
          id: `sp-${match!.videoId}`,
          videoId: match!.videoId,
          title: item.title,
          artist: item.artist,
          album: source.title,
          genre,
          year: new Date().getFullYear(),
          duration: match!.duration || item.duration || 180,
          cover: match!.cover || source.cover || `https://i.ytimg.com/vi/${match!.videoId}/hqdefault.jpg`,
          source: "youtube" as const,
        };
    cacheEntries.push({ sourceId: item.id, track });
    return [{
      ...track,
    }];
  });
  return { source, tracks, cacheEntries };
}

export function TimeMachine() {
  const [view, setView] = useState<View>("explore");
  const [navHistory, setNavHistory] = useState<View[]>(["explore"]);
  const [navIndex, setNavIndex] = useState(0);
  const [selectedArtist, setSelectedArtist] = useState("");
  const [selectedAlbum, setSelectedAlbum] = useState<SelectedAlbumRef | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<TimeTrack[]>([]);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [searchedFor, setSearchedFor] = useState("");
  const [toast, setToast] = useState("");
  const [details, setDetails] = useState<TimeTrack | null>(null);
  const [queueOpen, setQueueOpen] = useState(false);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [tasteProfile, setTasteProfile] = useState<TasteProfile>(EMPTY_TASTE_PROFILE);
  const [tasteTracks, setTasteTracks] = useState<TimeTrack[]>([]);
  const [tasteLoading, setTasteLoading] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [onboardingEditMode, setOnboardingEditMode] = useState(false);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    destructive?: boolean;
    onConfirm: () => void;
  } | null>(null);
  const [batchDownload, setBatchDownload] = useState<BatchDownloadProgress | null>(null);
  const batchDownloadCancelledRef = useRef(false);
  const [memoryDate, setMemoryDate] = useState("");
  const [today, setToday] = useState("");
  const [downloadedSongs, setDownloadedSongs] = useState<DownloadedSong[]>([]);
  const [syncingDownloads, setSyncingDownloads] = useState<boolean>(false);
  const [electronDownloadsPath, setElectronDownloadsPath] = useState<string>("");
  const [isElectron, setIsElectron] = useState<boolean>(false);
  const [offlineMode, setOfflineMode] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem("rewind-offline-mode") === "true";
  });
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string>("kpop-2026");
  const [curatedPlaylists, setCuratedPlaylists] = useState<Playlist[]>(playlists);
  const [savedPlaylistIds, setSavedPlaylistIds] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const parsed = JSON.parse(localStorage.getItem(SAVED_PLAYLISTS_CACHE_KEY) || "[]");
      return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
    } catch {
      return [];
    }
  });

  // Custom User Playlists
  const [customPlaylists, setCustomPlaylists] = useState<UserPlaylist[]>([]);
  const [newPlaylistOpen, setNewPlaylistOpen] = useState(false);
  const [addToPlaylistTrack, setAddToPlaylistTrack] = useState<TimeTrack | null>(null);
  const [refreshingPlaylistId, setRefreshingPlaylistId] = useState<string | null>(null);

  // Navigation history & window controls
  const [isMaximized, setIsMaximized] = useState(false);
  const [theme, setTheme] = useState<AppTheme>("aurora");
  const [dynamicColorEnabled, setDynamicColorEnabled] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    return localStorage.getItem(DYNAMIC_COLOR_STORAGE_KEY) !== "false";
  });
  const [dynamicAccent, setDynamicAccent] = useState<{ cover: string; hex: string } | null>(null);
  const [pinnedItems, setPinnedItems] = useState<PinnedItem[]>([]);
  const [dailyMixes, setDailyMixes] = useState<DailyMoodMix[]>([]);
  const [localFolders, setLocalFolders] = useState<string[]>([]);
  const [localTracks, setLocalTracks] = useState<TimeTrack[]>([]);
  const [scanningLocal, setScanningLocal] = useState(false);
  const [closeToTray, setCloseToTray] = useState<boolean>(true);
  const [discordEnabled, setDiscordEnabled] = useState<boolean>(false);
  const [discordClientId, setDiscordClientId] = useState<string>("");
  const [discordStatusText, setDiscordStatusText] = useState<string>("");

  const searchInput = useRef<HTMLInputElement>(null);
  const searchId = useRef(0);
  const searchAbort = useRef<AbortController | null>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lookupCache = useRef(new Map<string, TimeTrack[]>());
  const smartQueueContextRef = useRef<{
    pool: TimeTrack[];
    tasteGenres: string[];
    tasteArtists: string[];
    offlineOnly: boolean;
  }>({ pool: [], tasteGenres: [], tasteArtists: [], offlineOnly: false });

  const notify = useCallback((message: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(message);
    toastTimer.current = setTimeout(() => setToast(""), 2800);
  }, []);

  const handleTrackError = useCallback(
    (failedTrack: TimeTrack, reason: string) => {
      notify(`Skipped "${failedTrack.title}" (${reason})`);
    },
    [notify]
  );

  const library = useListeningLibrary();
  const listeningStats = useListeningStats();
  const allTracks = useMemo(() => curatedPlaylists.flatMap((playlist) => playlist.tracks), [curatedPlaylists]);
  const initialTrack = playlists[0]?.tracks[0] || allTracks[0];
  const listenAndRecord = useCallback((nextTrack: TimeTrack) => {
    void library.listen(nextTrack);
    listeningStats.record(nextTrack);
  }, [library.listen, listeningStats.record]);

  const fetchAutoQueue = useCallback(async (args: SmartQueueFetcherArgs): Promise<TimeTrack[]> => {
    const ctx = smartQueueContextRef.current;
    return generateSmartQueueTracks({
      seedTrack: args.seedTrack,
      evolvingSeeds: args.evolvingSeeds,
      mode: args.mode,
      localPool: ctx.pool,
      excludeIds: args.excludeIds,
      excludeSignatures: args.excludeSignatures,
      tasteGenres: ctx.tasteGenres,
      tasteArtists: ctx.tasteArtists,
      offlineOnly: ctx.offlineOnly,
      limit: 12,
    });
  }, []);

  const pauseForSleepRef = useRef<(() => void) | null>(null);
  const handleSleepTimerExpired = useCallback(() => {
    pauseForSleepRef.current?.();
    notify("Sleep timer ended. Playback paused.");
  }, [notify]);
  const sleepTimer = useSleepTimer(handleSleepTimerExpired);

  const player = useTimePlayer(
    initialTrack,
    listenAndRecord,
    handleTrackError,
    offlineMode,
    fetchAutoQueue,
    {
      volumeMultiplier: sleepTimer.fadeMultiplier,
      onBeforeAdvanceOnEnded: sleepTimer.consumeStopAfterCurrent,
      onSponsorSkipped: (category) => {
        notify(`Skipped ${category.replace("_", " ")} segment (SponsorBlock)`);
      },
    }
  );
  useEffect(() => {
    pauseForSleepRef.current = player.pause;
  }, [player.pause]);
  const playing = player.status === "playing";

  useMediaKeys({
    onPlay: () => void player.play(),
    onPause: player.pause,
    onNextTrack: player.next,
    onPreviousTrack: player.previous,
    metadata: player.track
      ? {
          title: player.track.title,
          artist: player.track.artist,
          album: player.track.album,
          artwork: getTrackCoverUrl(player.track)
            ? [{ src: getTrackCoverUrl(player.track), sizes: "512x512", type: "image/jpeg" }]
            : [],
        }
      : null,
    status: player.status,
    duration: player.duration,
    position: player.position,
  });

  const appUpdates = useAppUpdates();

  const isCurrentTrackSaved = useMemo(
    () => library.favorites.some((item) => item.videoId === player.track.videoId),
    [library.favorites, player.track.videoId]
  );

  const miniSnapshot: MiniPlayerSnapshot = useMemo(
    () => ({
      track: player.track,
      playing,
      status: player.status,
      position: player.position,
      duration: player.duration,
      volume: player.volume,
      muted: player.muted,
      theme,
      isSaved: isCurrentTrackSaved,
    }),
    [
      player.track,
      playing,
      player.status,
      player.position,
      player.duration,
      player.volume,
      player.muted,
      theme,
      isCurrentTrackSaved,
    ]
  );

  const miniSnapshotRef = useRef(miniSnapshot);
  useEffect(() => {
    miniSnapshotRef.current = miniSnapshot;
  }, [miniSnapshot]);

  const emitMiniSnapshot = useCallback(() => {
    if (isTauriEnvironment()) void emit(MINI_PLAYER_STATE_EVENT, miniSnapshotRef.current);
  }, []);


  const smartPlaylists = useMemo(
    () =>
      buildSmartAutoPlaylists({
        favorites: library.favorites,
        history: library.history,
        downloadedSongs,
        customPlaylists,
        allTracks,
        trackPlayCounts: listeningStats.stats.tracks,
      }),
    [
      allTracks,
      customPlaylists,
      downloadedSongs,
      library.favorites,
      library.history,
      listeningStats.stats.tracks,
    ]
  );

  const activePlaylist: ActivePlaylistDisplay = useMemo(() => {
    const custom = customPlaylists.find((p) => p.id === selectedPlaylistId);
    if (custom) {
      return {
        id: custom.id,
        title: custom.title,
        tagline: custom.description || "Custom user playlist",
        cover:
          custom.tracks[0]?.cover ||
          custom.cover ||
          "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&q=80",
        accent: custom.accent || "#e0a82e",
        url: custom.spotifyId
          ? `https://open.spotify.com/playlist/${custom.spotifyId}`
          : custom.youtubeId
          ? `https://www.youtube.com/playlist?list=${custom.youtubeId}`
          : "",
        spotifyId: custom.spotifyId,
        youtubeId: custom.youtubeId,
        totalDuration: custom.tracks.reduce(
          (sum, t) => sum + (t.duration || 180),
          0
        ),
        trackCount: custom.tracks.length,
        tracks: custom.tracks,
        isCustom: true,
      };
    }
    const smart = smartPlaylists.find((p) => p.id === selectedPlaylistId);
    if (smart) {
      return { ...smart, isCustom: false };
    }
    const curated = curatedPlaylists.find((playlist) => playlist.id === selectedPlaylistId) ?? curatedPlaylists[0];
    return { ...curated, isCustom: false };
  }, [selectedPlaylistId, customPlaylists, smartPlaylists, curatedPlaylists]);

  const recommendationPool = useMemo(() => {
    const offlineTracks: TimeTrack[] = downloadedSongs
      .filter((song) => song.downloadStatus !== "downloading" && song.downloadStatus !== "error")
      .map((song) => ({
        id: song.id,
        videoId: song.videoId,
        title: song.title,
        artist: song.artist,
        album: song.album || "Rewind Downloads",
        year: song.year ?? null,
        genre: song.genre || "Offline Audio",
        duration: song.duration || 180,
        cover:
          song.cover ||
          (song.videoId && !song.videoId.startsWith("local-")
            ? `https://i.ytimg.com/vi/${song.videoId}/hqdefault.jpg`
            : "/time/palm-sunset.jpg"),
        source: song.filePath ? "local" : "youtube",
        filePath: song.filePath,
      }));
    const tracks = [
      ...library.favorites,
      ...library.history.map((memory) => memory.track),
      ...localTracks,
      ...offlineTracks,
      ...allTracks,
      ...activePlaylist.tracks,
      ...customPlaylists.flatMap((playlist) => playlist.tracks),
    ];
    const seen = new Set<string>();
    return tracks.filter((candidate) => {
      const key = candidate.videoId || candidate.id;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [activePlaylist.tracks, allTracks, customPlaylists, downloadedSongs, library.favorites, library.history, localTracks]);

  useEffect(() => {
    const statGenres = Object.entries(listeningStats.stats.genres)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name]) => name);
    const statArtists = Object.entries(listeningStats.stats.artists)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name]) => name);
    smartQueueContextRef.current = {
      pool: [...tasteTracks, ...recommendationPool],
      tasteGenres: Array.from(new Set([...tasteProfile.genres, ...statGenres])).slice(0, 8),
      tasteArtists: Array.from(new Set([...tasteProfile.artists, ...statArtists])).slice(0, 8),
      offlineOnly: offlineMode,
    };
  }, [
    recommendationPool,
    tasteTracks,
    tasteProfile.genres,
    tasteProfile.artists,
    listeningStats.stats.genres,
    listeningStats.stats.artists,
    offlineMode,
  ]);

  const hydrateTasteTracks = useCallback(
    async (profile: TasteProfile, showToast = false) => {
      if (!profile.genres.length && !profile.artists.length) return;
      setTasteLoading(true);
      try {
        const suggestions = await fetchTasteRecommendations(profile, recommendationPool, 16);
        setTasteTracks(suggestions);
        if (showToast && suggestions.length > 0) {
          notify(`Built your personalized mix (${suggestions.length} tracks)`);
        }
      } finally {
        setTasteLoading(false);
      }
    },
    [notify, recommendationPool]
  );

  const handleCompleteOnboarding = useCallback(
    (genres: string[], artists: string[]) => {
      const nextProfile: TasteProfile = {
        completed: true,
        genres,
        artists,
        updatedAt: Date.now(),
      };
      setTasteProfile(nextProfile);
      writeTasteProfile(nextProfile);
      setOnboardingOpen(false);
      setOnboardingEditMode(false);
      void hydrateTasteTracks(nextProfile, true);
    },
    [hydrateTasteTracks]
  );

  const handleSkipOrCloseOnboarding = useCallback(() => {
    if (!onboardingEditMode && !tasteProfile.completed) {
      const skipped: TasteProfile = {
        completed: true,
        genres: tasteProfile.genres,
        artists: tasteProfile.artists,
        updatedAt: Date.now(),
      };
      setTasteProfile(skipped);
      writeTasteProfile(skipped);
    }
    setOnboardingOpen(false);
    setOnboardingEditMode(false);
  }, [onboardingEditMode, tasteProfile]);

  const openTasteEditor = useCallback(() => {
    setOnboardingEditMode(true);
    setOnboardingOpen(true);
  }, []);

  const personalizedTracks = useMemo(() => {
    const genreWeights = new Map<string, number>();
    const artistWeights = new Map<string, number>();
    library.history.slice(0, 40).forEach((memory, index) => {
      const weight = Math.max(1, 12 - index * 0.25);
      genreWeights.set(memory.track.genre, (genreWeights.get(memory.track.genre) || 0) + weight);
      artistWeights.set(memory.track.artist, (artistWeights.get(memory.track.artist) || 0) + weight);
    });
    const favoriteIds = new Set(library.favorites.map((track) => track.videoId));
    return [...allTracks]
      .map((track, index) => ({
        track,
        score:
          (favoriteIds.has(track.videoId) ? 18 : 0) +
          (genreWeights.get(track.genre) || 0) * 2 +
          (artistWeights.get(track.artist) || 0) +
          Math.max(0, 2 - index / Math.max(1, allTracks.length)),
      }))
      .sort((left, right) => right.score - left.score)
      .slice(0, 12)
      .map(({ track }) => track);
  }, [allTracks, library.favorites, library.history]);

  useEffect(() => {
    try {
      localStorage.setItem(SAVED_PLAYLISTS_CACHE_KEY, JSON.stringify(savedPlaylistIds));
    } catch {
      // Saved playlist state is optional when browser storage is unavailable.
    }
  }, [savedPlaylistIds]);

  const handleAddToQueue = useCallback((track: TimeTrack) => {
    const outcome = player.addToQueue(track);
    if (outcome === "already-playing") {
      notify(`"${track.title}" is already playing`);
    } else if (outcome === "already-in-queue") {
      notify(`"${track.title}" is already in queue`);
    } else if (outcome === "promoted") {
      notify(`Moved "${track.title}" to Up Next`);
    } else {
      notify(`Added "${track.title}" to queue`);
    }
  }, [notify, player]);

  const handleStartSongRadio = useCallback((track: TimeTrack, modeOverride?: SmartQueueModeId) => {
    player.startSongRadio(track, modeOverride);
    const modeLabel = modeOverride ? getSmartQueueMode(modeOverride).label : null;
    notify(
      modeLabel
        ? `Started ${modeLabel} Radio from "${track.title}"`
        : `Started Song Radio for "${track.title}"`
    );
  }, [notify, player]);

  const handleLaunchSmartQueueMode = useCallback((mode: SmartQueueModeId) => {
    const modeMeta = getSmartQueueMode(mode);
    if (mode === "auto" || mode === "similar-artist") {
      player.startSongRadio(player.track, mode);
      setQueueOpen(true);
      notify(`${modeMeta.label} Smart Queue started`);
      return;
    }

    const matchingLocal = recommendationPool.filter((track) => trackMatchesSmartMode(track, mode));
    const seed =
      (player.status !== "idle" && trackMatchesSmartMode(player.track, mode))
        ? player.track
        : matchingLocal[Math.floor(Math.random() * matchingLocal.length)] || player.track;

    if (seed) {
      player.startSongRadio(seed, mode);
      setQueueOpen(true);
      notify(`${modeMeta.label} Auto-Queue started`);
    }
  }, [notify, player, recommendationPool]);

  const persistCustomPlaylists = useCallback((next: UserPlaylist[]) => {
    setCustomPlaylists(next);
    try {
      localStorage.setItem("rewind-user-playlists", JSON.stringify(next));
    } catch {
      /* empty */
    }
  }, []);

  const handleExportPlaylists = useCallback(() => {
    const payload = {
      app: "Rewind Music Player",
      version: 1,
      exportedAt: new Date().toISOString(),
      playlists: customPlaylists,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `rewind-playlists-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    notify(`Backed up ${customPlaylists.length} playlist${customPlaylists.length === 1 ? "" : "s"}`);
  }, [customPlaylists, notify]);

  const handleImportPlaylists = useCallback(async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text());
      const incoming = Array.isArray(parsed) ? parsed : parsed?.playlists;
      if (!Array.isArray(incoming)) throw new Error("This file does not contain Rewind playlists.");

      const valid = incoming.filter((playlist): playlist is UserPlaylist => {
        return Boolean(
          playlist &&
            typeof playlist === "object" &&
            typeof playlist.id === "string" &&
            typeof playlist.title === "string" &&
            Array.isArray(playlist.tracks) &&
            playlist.tracks.every(isTimeTrack)
        );
      });
      if (!valid.length) throw new Error("No valid playlists were found in that backup.");

      const merged = new Map(customPlaylists.map((playlist) => [playlist.id, playlist]));
      valid.slice(0, 100).forEach((playlist) => merged.set(playlist.id, playlist));
      persistCustomPlaylists(Array.from(merged.values()));
      notify(`Restored ${valid.length} playlist${valid.length === 1 ? "" : "s"}`);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not restore that playlist backup.");
    }
  }, [customPlaylists, notify, persistCustomPlaylists]);

  const handleCreatePlaylist = useCallback(
    (
      title: string,
      description?: string,
      singleTrack?: TimeTrack,
      initialTracks?: TimeTrack[],
      cover?: string,
      youtubeId?: string,
      spotifyId?: string
    ) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      const colors = [
        "#1db954",
        "#e0a82e",
        "#ec4899",
        "#8b5cf6",
        "#3b82f6",
        "#10b981",
        "#f97316",
        "#06b6d4",
      ];
      const tracks =
        initialTracks && initialTracks.length
          ? initialTracks
          : singleTrack
          ? [singleTrack]
          : [];
      const newPl: UserPlaylist = {
        id: `user-${Date.now()}`,
        title: trimmed,
        description:
          description?.trim() ||
          (spotifyId
            ? "Imported from Spotify"
            : youtubeId
            ? "Imported from YouTube"
            : "User created playlist"),
        createdAt: Date.now(),
        tracks,
        accent: spotifyId ? "#1db954" : colors[customPlaylists.length % colors.length],
        cover:
          cover ||
          tracks[0]?.cover ||
          "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&q=80",
        youtubeId,
        spotifyId,
      };
      const updated = [newPl, ...customPlaylists];
      persistCustomPlaylists(updated);
      notify(`Added playlist "${trimmed}" (${tracks.length} tracks)`);
      setSelectedPlaylistId(newPl.id);
      setView("playlists");
    },
    [customPlaylists, persistCustomPlaylists, notify]
  );

  const refreshingIdsRef = useRef<Set<string>>(new Set());

  const handleRefreshPlaylist = useCallback(
    async (playlistId: string, autoPlayAfter?: { shuffle?: boolean }) => {
      if (!isTauriEnvironment()) {
        notify("Loading Spotify playlists requires the Rewind desktop app.");
        return;
      }
      if (refreshingIdsRef.current.has(playlistId)) return;
      const custom = customPlaylists.find((item) => item.id === playlistId && item.spotifyId);
      const curated = curatedPlaylists.find((item) => item.id === playlistId && item.spotifyId);
      const sourceId = custom?.spotifyId || curated?.spotifyId;
      if (!sourceId) return;
      refreshingIdsRef.current.add(playlistId);
      setRefreshingPlaylistId(playlistId);
      try {
        const cache = readSpotifySyncCache();
        const cachedBySourceId = new Map(
          (cache[playlistId]?.tracks || []).map((entry) => [entry.sourceId, entry.track])
        );
        const resolved = await resolveSpotifyPlaylist(
          sourceId,
          custom?.tracks[0]?.genre || curated?.title || "Spotify Import",
          cachedBySourceId
        );
        if (!resolved) return;
        if (custom) {
          const updated = customPlaylists.map((item) =>
            item.id === playlistId
              ? {
                  ...item,
                  title: resolved.source.title,
                  description: resolved.source.description || item.description,
                  cover: resolved.source.cover || item.cover,
                  tracks: resolved.tracks,
                }
              : item
          );
          persistCustomPlaylists(updated);
        } else {
          cache[playlistId] = {
            spotifyId: sourceId,
            syncedAt: Date.now(),
            title: resolved.source.title,
            tagline: resolved.source.description || curated?.tagline || "",
            cover: resolved.source.cover || curated?.cover || "",
            tracks: resolved.cacheEntries,
          };
          writeSpotifySyncCache(cache);
          setCuratedPlaylists((current) =>
            current.map((item) =>
              item.id === playlistId
                ? {
                    ...item,
                    title: resolved.source.title,
                    tagline: resolved.source.description || item.tagline,
                    cover: resolved.source.cover || item.cover,
                    trackCount: resolved.tracks.length,
                    totalDuration: resolved.tracks.reduce((sum, track) => sum + (track.duration || 0), 0),
                    tracks: resolved.tracks,
                  }
                : item
            )
          );
        }
        if (autoPlayAfter && resolved.tracks.length > 0) {
          const list = autoPlayAfter.shuffle
            ? [...resolved.tracks].sort(() => Math.random() - 0.5)
            : resolved.tracks;
          player.choose(list[0], list);
          notify(
            autoPlayAfter.shuffle
              ? `Shuffling ${resolved.source.title} (${resolved.tracks.length} tracks)`
              : `Playing ${resolved.source.title} (${resolved.tracks.length} tracks)`
          );
        } else {
          notify(`Loaded ${resolved.source.title} (${resolved.tracks.length} playable tracks)`);
        }
      } catch (error) {
        notify(error instanceof Error ? error.message : "Could not load this Spotify playlist.");
      } finally {
        refreshingIdsRef.current.delete(playlistId);
        setRefreshingPlaylistId((curr) => (curr === playlistId ? null : curr));
      }
    },
    [customPlaylists, curatedPlaylists, notify, persistCustomPlaylists, player]
  );

  const handleDeletePlaylist = useCallback(
    (id: string) => {
      const target = customPlaylists.find((p) => p.id === id);
      if (!target) return;
      setConfirmState({
        title: `Delete "${target.title}"?`,
        description: `This removes the custom playlist and its ${target.tracks.length} track entries from your library.`,
        confirmLabel: "Delete Playlist",
        destructive: true,
        onConfirm: () => {
          const next = customPlaylists.filter((p) => p.id !== id);
          persistCustomPlaylists(next);
          setSelectedPlaylistId("kpop-2026");
          notify(`Deleted playlist "${target.title}"`);
          setConfirmState(null);
        },
      });
    },
    [customPlaylists, persistCustomPlaylists, notify]
  );

  const handleRenamePlaylist = useCallback(
    (id: string, nextTitle: string) => {
      const trimmed = nextTitle.trim();
      if (!trimmed) return;
      const updated = customPlaylists.map((p) =>
        p.id === id ? { ...p, title: trimmed } : p
      );
      persistCustomPlaylists(updated);
      notify(`Renamed playlist to "${trimmed}"`);
    },
    [customPlaylists, persistCustomPlaylists, notify]
  );

  const handleAddTrackToPlaylist = useCallback(
    (playlistId: string, track: TimeTrack) => {
      const pl = customPlaylists.find((p) => p.id === playlistId);
      if (!pl) return;
      if (pl.tracks.some((t) => t.videoId === track.videoId)) {
        notify(`"${track.title}" is already in ${pl.title}`);
        setAddToPlaylistTrack(null);
        return;
      }
      const nextTracks = [...pl.tracks, track];
      const updated = customPlaylists.map((p) =>
        p.id === playlistId
          ? { ...p, tracks: nextTracks, cover: p.cover || track.cover }
          : p
      );
      persistCustomPlaylists(updated);
      notify(`Added "${track.title}" to ${pl.title}`);
      setAddToPlaylistTrack(null);
    },
    [customPlaylists, persistCustomPlaylists, notify]
  );

  const handleRemoveTrackFromPlaylist = useCallback(
    (playlistId: string, trackIndex: number) => {
      const pl = customPlaylists.find((p) => p.id === playlistId);
      if (!pl) return;
      const trackTitle = pl.tracks[trackIndex]?.title;
      const nextTracks = pl.tracks.filter((_, idx) => idx !== trackIndex);
      const updated = customPlaylists.map((p) =>
        p.id === playlistId ? { ...p, tracks: nextTracks } : p
      );
      persistCustomPlaylists(updated);
      if (trackTitle) notify(`Removed "${trackTitle}" from ${pl.title}`);
    },
    [customPlaylists, persistCustomPlaylists, notify]
  );

  const playPlaylist = useCallback(
    (pl: { id?: string; spotifyId?: string; title: string; tracks: TimeTrack[] }, shuffle = false) => {
      if (!pl.tracks.length) {
        if (pl.id && pl.spotifyId) {
          notify(`Loading "${pl.title}" tracks…`);
          void handleRefreshPlaylist(pl.id, { shuffle });
        }
        return;
      }
      const list = shuffle
        ? [...pl.tracks].sort(() => Math.random() - 0.5)
        : pl.tracks;
      player.choose(list[0], list);
      notify(
        shuffle
          ? `Shuffling ${pl.title} (${pl.tracks.length} tracks)`
          : `Playing ${pl.title}`
      );
    },
    [handleRefreshPlaylist, player, notify]
  );

  const queuePlaylist = useCallback(
    (playlist: Playlist) => {
      const queuedKeys = new Set(player.queue.flatMap((track) => [track.id, track.videoId]));
      let added = 0;
      playlist.tracks.forEach((track) => {
        if (queuedKeys.has(track.id) || queuedKeys.has(track.videoId)) return;
        queuedKeys.add(track.id);
        queuedKeys.add(track.videoId);
        player.addToQueue(track);
        added += 1;
      });
      notify(
        added
          ? `Added ${added} track${added === 1 ? "" : "s"} from ${playlist.title} to the queue`
          : `${playlist.title} is already in the queue`
      );
    },
    [notify, player.addToQueue, player.queue]
  );

  const isPlaylistSaved = useCallback(
    (playlist: Playlist) => savedPlaylistIds.includes(playlist.id),
    [savedPlaylistIds]
  );

  const togglePlaylistSaved = useCallback(
    (playlist: Playlist) => {
      const saved = savedPlaylistIds.includes(playlist.id);
      setSavedPlaylistIds((current) =>
        saved
          ? current.filter((id) => id !== playlist.id)
          : [playlist.id, ...current]
      );
      notify(saved ? `Removed ${playlist.title} from saved playlists` : `Saved ${playlist.title}`);
    },
    [notify, savedPlaylistIds]
  );

  const playLikedRadio = useCallback(() => {
    if (!library.favorites.length) {
      notify("Save a few songs first to start your liked radio.");
      return;
    }
    const favoriteIds = new Set(library.favorites.map((track) => track.videoId));
    const extra = library.favorites.flatMap((track) => getSimilarTracks(track, recommendationPool, 3))
      .filter((track, index, list) => !favoriteIds.has(track.videoId) && list.findIndex((item) => item.videoId === track.videoId) === index);
    const radio = [...library.favorites, ...extra].sort(() => Math.random() - 0.5);
    player.choose(radio[0], radio);
    notify(`Liked radio started · ${radio.length} tracks`);
  }, [library.favorites, notify, player, recommendationPool]);

  const shuffleAll = useCallback(() => {
    if (!allTracks.length) return;
    const shuffled = [...allTracks].sort(() => Math.random() - 0.5);
    player.choose(shuffled[0], shuffled);
    notify(`Shuffling across all playlists (${allTracks.length} tracks)`);
  }, [allTracks, player, notify]);

  const navigate = useCallback(
    (next: View, pushHistory = true) => {
      if (next === view) return;
      setView(next);
      if (pushHistory) {
        setNavHistory((prev) => {
          const trimmed = prev.slice(0, navIndex + 1);
          return [...trimmed, next].slice(-30);
        });
        setNavIndex((prev) => Math.min(29, prev + 1));
      }
      if (next !== "search") {
        setQuery("");
        setSearchError("");
        searchAbort.current?.abort();
        searchId.current++;
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [view, navIndex]
  );

  const goBack = useCallback(() => {
    if (navIndex <= 0) return;
    const targetIdx = navIndex - 1;
    const targetView = navHistory[targetIdx];
    if (!targetView) return;
    setNavIndex(targetIdx);
    navigate(targetView, false);
  }, [navHistory, navIndex, navigate]);

  const goForward = useCallback(() => {
    if (navIndex >= navHistory.length - 1) return;
    const targetIdx = navIndex + 1;
    const targetView = navHistory[targetIdx];
    if (!targetView) return;
    setNavIndex(targetIdx);
    navigate(targetView, false);
  }, [navHistory, navIndex, navigate]);

  const openArtist = useCallback(
    (artistName: string) => {
      const clean = artistName.trim();
      if (!clean) return;
      setSelectedArtist(clean);
      navigate("artist");
    },
    [navigate]
  );

  const openAlbum = useCallback(
    (albumRef: SelectedAlbumRef) => {
      if (!albumRef?.title?.trim()) return;
      setSelectedAlbum(albumRef);
      navigate("album");
    },
    [navigate]
  );

  const handleToggleFollowArtist = useCallback(
    (name: string, artworkUrl?: string) => {
      const followed = library.toggleFavoriteArtist(name, artworkUrl);
      notify(followed ? `Following ${name}` : `Unfollowed ${name}`);
    },
    [library, notify]
  );

  const isItemPinned = useCallback(
    (kind: PinnedItemKind, id: string) => {
      const key = makePinnedKey(kind, id);
      return pinnedItems.some((item) => item.key === key);
    },
    [pinnedItems]
  );

  const togglePinItem = useCallback(
    (item: Omit<PinnedItem, "key" | "pinnedAt">) => {
      const key = makePinnedKey(item.kind, item.id);
      const exists = pinnedItems.some((p) => p.key === key);
      const next = exists
        ? pinnedItems.filter((p) => p.key !== key)
        : [{ ...item, key, pinnedAt: Date.now() }, ...pinnedItems].slice(0, 24);
      setPinnedItems(next);
      writePinnedItems(next);
      notify(exists ? `Unpinned ${item.title}` : `Pinned ${item.title}`);
    },
    [notify, pinnedItems]
  );

  const handleUnpinItem = useCallback(
    (key: string) => {
      const target = pinnedItems.find((p) => p.key === key);
      const next = pinnedItems.filter((p) => p.key !== key);
      setPinnedItems(next);
      writePinnedItems(next);
      if (target) notify(`Unpinned ${target.title}`);
    },
    [notify, pinnedItems]
  );

  const rescanLocalFoldersWithList = useCallback(
    async (foldersToScan: string[], silent = false) => {
      if (!isTauriEnvironment()) return;
      if (foldersToScan.length === 0) {
        setLocalTracks([]);
        try {
          localStorage.removeItem(LOCAL_TRACKS_CACHE_KEY);
        } catch {
          /* optional */
        }
        return;
      }
      setScanningLocal(true);
      try {
        const scanned = await scanLocalMusicFolders(foldersToScan);
        setLocalTracks(scanned);
        try {
          localStorage.setItem(LOCAL_TRACKS_CACHE_KEY, JSON.stringify(scanned.slice(0, 600)));
        } catch {
          /* optional */
        }
        if (!silent) {
          notify(`Indexed ${scanned.length} local audio file${scanned.length === 1 ? "" : "s"}`);
        }
      } catch (err) {
        if (!silent) {
          notify(err instanceof Error ? err.message : "Could not scan local folder.");
        }
      } finally {
        setScanningLocal(false);
      }
    },
    [notify]
  );

  const handleAddLocalFolder = useCallback(async () => {
    if (!isTauriEnvironment()) {
      notify("Local folder scanning requires the Rewind desktop app.");
      return;
    }
    try {
      const picked = await openFolderDialog({
        directory: true,
        multiple: false,
        title: "Choose a music folder to index",
      });
      if (!picked || Array.isArray(picked)) return;
      const clean = picked.trim();
      if (!clean) return;
      if (localFolders.includes(clean)) {
        await rescanLocalFoldersWithList(localFolders, false);
        return;
      }
      const nextFolders = [...localFolders, clean];
      setLocalFolders(nextFolders);
      try {
        localStorage.setItem(LOCAL_FOLDERS_STORAGE_KEY, JSON.stringify(nextFolders));
      } catch {
        /* optional */
      }
      await rescanLocalFoldersWithList(nextFolders, false);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not open folder picker.");
    }
  }, [localFolders, notify, rescanLocalFoldersWithList]);

  const handleRemoveLocalFolder = useCallback(
    async (folder: string) => {
      const nextFolders = localFolders.filter((f) => f !== folder);
      setLocalFolders(nextFolders);
      try {
        localStorage.setItem(LOCAL_FOLDERS_STORAGE_KEY, JSON.stringify(nextFolders));
      } catch {
        /* optional */
      }
      await rescanLocalFoldersWithList(nextFolders, false);
    },
    [localFolders, rescanLocalFoldersWithList]
  );

  const handleRefreshDailyMixes = useCallback(async () => {
    const mixes = await loadOrBuildDailyMixes(allTracks, library.history, tasteProfile, true);
    setDailyMixes(mixes);
    notify("Refreshed Daily & Mood Mixes");
  }, [allTracks, library.history, notify, tasteProfile]);

  const handleExportFullVault = useCallback(() => {
    const backup = buildFullVaultBackup({
      favorites: library.favorites,
      history: library.history,
      favoriteArtists: library.favoriteArtists,
      customPlaylists,
      savedPlaylistIds,
      pinnedItems,
      listeningStats: listeningStats.stats,
      tasteProfile,
      eqState: player.eqState,
      preferences: {
        theme,
        crossfadeSeconds: player.crossfadeSeconds,
        sponsorBlockEnabled: player.sponsorBlockEnabled,
        dynamicColorEnabled,
        closeToTray,
        discordEnabled,
        discordClientId,
        localFolders,
      },
    });
    downloadVaultBackupFile(backup);
    notify(
      `Exported full vault (${library.favorites.length} favorites, ${customPlaylists.length} playlists)`
    );
  }, [
    closeToTray,
    customPlaylists,
    discordClientId,
    discordEnabled,
    dynamicColorEnabled,
    library.favoriteArtists,
    library.favorites,
    library.history,
    listeningStats.stats,
    localFolders,
    notify,
    pinnedItems,
    player.crossfadeSeconds,
    player.eqState,
    player.sponsorBlockEnabled,
    savedPlaylistIds,
    tasteProfile,
    theme,
  ]);

  const handleImportFullVault = useCallback(
    async (file: File, mode: "merge" | "replace") => {
      try {
        const vault = parseFullVaultBackup(await file.text());
        library.restoreLibrarySnapshot(
          {
            favorites: vault.favorites,
            history: vault.history,
            favoriteArtists: vault.favoriteArtists,
          },
          mode
        );

        if (mode === "replace") {
          persistCustomPlaylists(vault.customPlaylists.slice(0, 120));
          setSavedPlaylistIds(vault.savedPlaylistIds);
          if (vault.pinnedItems) {
            setPinnedItems(vault.pinnedItems);
            writePinnedItems(vault.pinnedItems);
          }
        } else {
          const mergedPl = new Map(customPlaylists.map((p) => [p.id, p]));
          vault.customPlaylists.forEach((p) => mergedPl.set(p.id, p));
          persistCustomPlaylists(Array.from(mergedPl.values()).slice(0, 120));
          setSavedPlaylistIds((prev) => Array.from(new Set([...prev, ...vault.savedPlaylistIds])));
          if (vault.pinnedItems?.length) {
            const mergedPinned = new Map(pinnedItems.map((p) => [p.key, p]));
            vault.pinnedItems.forEach((p) => mergedPinned.set(p.key, p));
            const nextPinned = Array.from(mergedPinned.values()).slice(0, 32);
            setPinnedItems(nextPinned);
            writePinnedItems(nextPinned);
          }
        }

        if (vault.listeningStats) {
          listeningStats.restoreStats(vault.listeningStats, mode);
        }
        if (vault.tasteProfile) {
          setTasteProfile(vault.tasteProfile);
          writeTasteProfile(vault.tasteProfile);
        }
        if (vault.eqState) {
          persistEqState(vault.eqState);
        }
        if (vault.preferences) {
          if (vault.preferences.theme) {
            setTheme(vault.preferences.theme);
            try {
              localStorage.setItem("rewind-app-theme", vault.preferences.theme);
            } catch {
              /* optional */
            }
          }
          if (typeof vault.preferences.crossfadeSeconds === "number") {
            player.setCrossfadeSeconds(vault.preferences.crossfadeSeconds);
          }
          if (typeof vault.preferences.sponsorBlockEnabled === "boolean") {
            player.setSponsorBlockEnabled(vault.preferences.sponsorBlockEnabled);
          }
          if (typeof vault.preferences.dynamicColorEnabled === "boolean") {
            setDynamicColorEnabled(vault.preferences.dynamicColorEnabled);
            try {
              localStorage.setItem(DYNAMIC_COLOR_STORAGE_KEY, String(vault.preferences.dynamicColorEnabled));
            } catch {
              /* optional */
            }
          }
          if (typeof vault.preferences.closeToTray === "boolean") {
            setCloseToTray(vault.preferences.closeToTray);
            void setCloseToTrayPreference(vault.preferences.closeToTray);
            try {
              localStorage.setItem(CLOSE_TO_TRAY_STORAGE_KEY, String(vault.preferences.closeToTray));
            } catch {
              /* optional */
            }
          }
          if (typeof vault.preferences.discordEnabled === "boolean") {
            setDiscordEnabled(vault.preferences.discordEnabled);
            try {
              localStorage.setItem(DISCORD_ENABLED_STORAGE_KEY, String(vault.preferences.discordEnabled));
            } catch {
              /* optional */
            }
          }
          if (typeof vault.preferences.discordClientId === "string") {
            setDiscordClientId(vault.preferences.discordClientId);
            try {
              localStorage.setItem(DISCORD_CLIENT_ID_STORAGE_KEY, vault.preferences.discordClientId);
            } catch {
              /* optional */
            }
          }
          if (Array.isArray(vault.preferences.localFolders)) {
            const cleanFolders = vault.preferences.localFolders.filter((f): f is string => typeof f === "string");
            setLocalFolders(cleanFolders);
            try {
              localStorage.setItem(LOCAL_FOLDERS_STORAGE_KEY, JSON.stringify(cleanFolders));
            } catch {
              /* optional */
            }
          }
        }
        notify(
          `${mode === "replace" ? "Restored" : "Merged"} full Rewind vault (${vault.favorites.length} favorites, ${vault.customPlaylists.length} playlists)`
        );
      } catch (err) {
        notify(err instanceof Error ? err.message : "Could not import Rewind vault backup.");
      }
    },
    [
      customPlaylists,
      library,
      listeningStats,
      notify,
      persistCustomPlaylists,
      pinnedItems,
      player,
    ]
  );

  const selectPlaylistOnDemand = useCallback(
    (id: string) => {
      setSelectedPlaylistId(id);
      const targetCurated = curatedPlaylists.find((item) => item.id === id);
      if (targetCurated?.spotifyId && targetCurated.tracks.length === 0) {
        void handleRefreshPlaylist(id);
      }
    },
    [curatedPlaylists, handleRefreshPlaylist]
  );

  const openPlaylist = useCallback(
    (id: string) => {
      selectPlaylistOnDemand(id);
      navigate("playlists");
    },
    [navigate, selectPlaylistOnDemand]
  );

  const handleOpenPinnedItem = useCallback(
    (item: PinnedItem) => {
      if (item.kind === "artist") {
        openArtist(item.artistName || item.title);
      } else if (item.kind === "album") {
        openAlbum({
          id: item.id,
          title: item.title,
          artist: item.artistName || item.subtitle || "",
          artworkUrl: item.cover,
        });
      } else {
        openPlaylist(item.id);
      }
    },
    [openAlbum, openArtist, openPlaylist]
  );

  const saveRecentSearch = useCallback((term: string) => {
    const clean = term.trim();
    if (clean.length < 2) return;
    setRecentSearches((prev) => {
      const next = [clean, ...prev.filter((item) => item.toLowerCase() !== clean.toLowerCase())].slice(0, 8);
      try {
        localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
      } catch {
        /* optional */
      }
      return next;
    });
  }, []);

  const removeRecentSearch = useCallback((term: string) => {
    setRecentSearches((prev) => {
      const next = prev.filter((item) => item !== term);
      try {
        localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
      } catch {
        /* optional */
      }
      return next;
    });
  }, []);

  const clearRecentSearches = useCallback(() => {
    setRecentSearches([]);
    try {
      localStorage.removeItem(RECENT_SEARCHES_KEY);
    } catch {
      /* optional */
    }
  }, []);

  const favorite = async (track: TimeTrack) => {
    const existing = library.favorites.find(
      (item) => item.videoId === track.videoId
    );
    const success = await library.favorite(existing ?? track, !existing);
    if (success) {
      notify(
        existing
          ? "Removed from your collection"
          : "Saved to your collection."
      );
    }
  };

  const isSaved = useCallback(
    (track: TimeTrack) =>
      library.favorites.some((item) => item.videoId === track.videoId),
    [library.favorites]
  );

  const miniPlayerActions = useRef({
    toggle: player.toggle,
    previous: player.previous,
    next: player.next,
    toggleMute: () => player.setMuted(!player.muted),
    seek: player.seek,
    toggleFavorite: () => favorite(player.track),
  });

  useEffect(() => {
    miniPlayerActions.current = {
      toggle: player.toggle,
      previous: player.previous,
      next: player.next,
      toggleMute: () => player.setMuted(!player.muted),
      seek: player.seek,
      toggleFavorite: () => favorite(player.track),
    };
  }, [player.toggle, player.previous, player.next, player.setMuted, player.muted, player.seek, player.track]);

  const handlePlaySearchedTrack = useCallback((track: TimeTrack) => {
    const isAlreadyActive =
      Boolean(player.track) &&
      ((track.videoId && player.track.videoId === track.videoId) || player.track.id === track.id) &&
      player.status !== "error";

    if (isAlreadyActive) {
      void player.toggle();
      return;
    }

    // Play ONLY the selected searched song (do not dump leftover search results into the queue)
    // and automatically build an evolving endless mix around it.
    player.startSongRadio(track, "auto");
  }, [player]);

  const playSearchedTrackRef = useRef(handlePlaySearchedTrack);
  useEffect(() => {
    playSearchedTrackRef.current = handlePlaySearchedTrack;
  }, [handlePlaySearchedTrack]);

  const runSearch = useCallback(
    async (text: string, autoplay = false) => {
      const value = text.trim();
      if (value.length < 2) return;
      if (searchTimer.current) clearTimeout(searchTimer.current);
      searchAbort.current?.abort();
      const controller = new AbortController();
      searchAbort.current = controller;
      const id = ++searchId.current;
      setSearching(true);
      setSearchError("");
      setView("search");
      try {
        const cacheKey = value.toLowerCase();
        let songs = lookupCache.current.get(cacheKey) || readSearchCache(cacheKey) || undefined;
        if (!songs) {
          if (isTauriEnvironment()) {
            try {
              const sidecarResults = await searchTracks(value);
              if (sidecarResults.length > 0) {
                songs = sidecarResults;
              }
            } catch {
              // fallback
            }
          }
          if (!songs || !songs.length) {
            const lower = value.toLowerCase();
            songs = allTracks.filter(
              (t) =>
                t.title.toLowerCase().includes(lower) ||
                t.artist.toLowerCase().includes(lower)
            );
          }
          lookupCache.current.set(cacheKey, songs);
          writeSearchCache(cacheKey, songs);
        }
        if (id !== searchId.current) return;
        setResults(songs);
        setSearchedFor(value);
        setSearching(false);
        saveRecentSearch(value);
        // Proactively warm the top 3 search results via fast direct HTTP so clicking plays near-instantly
        songs.slice(0, 3).forEach((song) => {
          if (song.videoId) prefetchAudioStreamUrl(song.videoId, song.title, song.artist);
        });
        if (autoplay && songs[0]) playSearchedTrackRef.current(songs[0]);
      } catch (error) {
        if (controller.signal.aborted || id !== searchId.current) return;
        setSearching(false);
        setResults([]);
        setSearchError(
          error instanceof Error
            ? error.message
            : "Please try your search again."
        );
      }
    },
    [allTracks, saveRecentSearch]
  );

  useEffect(() => {
    const value = query.trim();
    if (value.length < 2) {
      searchAbort.current?.abort();
      searchId.current++;
      const clearTimer = window.setTimeout(() => {
        setSearching(false);
        setResults((prev) => (prev.length === 0 ? prev : []));
      }, 0);
      return () => window.clearTimeout(clearTimer);
    }
    searchTimer.current = setTimeout(() => void runSearch(value), 420);
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
  }, [query, runSearch]);

  const isSyncingRef = useRef(false);
  const syncDownloads = useCallback(
    async (silent = true) => {
      if (!isTauriEnvironment() || isSyncingRef.current) return;
      isSyncingRef.current = true;
      try {
        setSyncingDownloads(true);
        const diskTracks = await scanDownloadsFolder();
        const songs: DownloadedSong[] = diskTracks.map((t) => ({
          id: t.id,
          videoId: t.videoId,
          title: t.title,
          artist: t.artist,
          album: t.album || "Rewind Downloads",
          year: t.year ?? null,
          genre: t.genre || "Offline Audio",
          duration: t.duration || 180,
          cover: t.cover,
          downloadedAt: t.downloadedAt,
          filePath: t.filePath,
          fileName: t.fileName,
          fileSize: t.fileSize,
          downloadStatus: "downloaded",
        }));
        setDownloadedSongs(songs);
        try {
          localStorage.setItem("rewind-downloaded-songs", JSON.stringify(songs));
        } catch {
          /* empty */
        }
        if (!silent) {
          notify(
            `Synchronized with downloads folder (${songs.length} song${
              songs.length === 1 ? "" : "s"
            }).`
          );
        }
      } catch (err) {
        console.error("Failed to sync downloads:", err);
        if (!silent) notify("Failed to sync downloads folder.");
      } finally {
        isSyncingRef.current = false;
        setSyncingDownloads(false);
      }
    },
    [notify]
  );

  const getTrackDownloadStatus = useCallback(
    (track?: TimeTrack): "idle" | "downloading" | "downloaded" | "error" => {
      if (!track) return "idle";
      if (track.filePath) return "downloaded";
      const found = downloadedSongs.find(
        (song) =>
          (track.videoId && song.videoId === track.videoId) ||
          song.id === track.id
      );
      if (!found) return "idle";
      return found.downloadStatus || "downloaded";
    },
    [downloadedSongs]
  );

  const triggerDownload = (track: TimeTrack) => {
    if (!track.videoId) return;
    if (downloadedSongs.some((song) => song.videoId === track.videoId && song.downloadStatus === "downloading")) {
      notify(`"${track.title}" is already downloading.`);
      return;
    }

    const newEntry: DownloadedSong = {
      id: track.id || track.videoId,
      videoId: track.videoId,
      title: track.title,
      artist: track.artist,
      album: track.album,
      year: track.year,
      genre: track.genre,
      downloadedAt: Date.now(),
      duration: track.duration,
      cover: track.cover,
      downloadStatus: "downloading",
    };

    setDownloadedSongs((prev) => {
      const filtered = prev.filter(
        (s) => s.videoId !== track.videoId && s.id !== track.id
      );
      const next = [newEntry, ...filtered];
      try {
        localStorage.setItem("rewind-downloaded-songs", JSON.stringify(next));
      } catch {
        /* empty */
      }
      return next;
    });

    const targetFolder = electronDownloadsPath || "Music\\Rewind Downloads";
    notify(`Downloading "${track.title}" to ${targetFolder}...`);

    if (isTauriEnvironment()) {
      downloadTrackOffline({
        videoId: track.videoId,
        title: track.title,
        artist: track.artist,
        album: track.album,
        year: track.year,
        genre: track.genre,
        duration: track.duration,
        cover: track.cover,
      }).then((res) => {
        if (res.success) {
          notify(`Downloaded "${track.title}" to ${targetFolder}`);
          void syncDownloads(true);
        } else {
          setDownloadedSongs((current) => {
            const next = current.map((song) =>
              song.videoId === track.videoId ? { ...song, downloadStatus: "error" as const } : song
            );
            try {
              localStorage.setItem("rewind-downloaded-songs", JSON.stringify(next));
            } catch {
              /* empty */
            }
            return next;
          });
          notify(`Download failed: ${res.error || "Unknown error"}`);
        }
      });
    } else {
      setDownloadedSongs((current) => current.map((song) =>
        song.videoId === track.videoId ? { ...song, downloadStatus: "error" as const } : song
      ));
      notify("Offline downloads require the Rewind desktop app.");
    }
  };

  const handleBatchDownloadPlaylist = useCallback(
    async (playlist: ActivePlaylistDisplay) => {
      if (!isTauriEnvironment()) {
        notify("Offline batch downloads require the Rewind desktop app.");
        return;
      }
      const existingVideoIds = new Set(
        downloadedSongs
          .filter((s) => (s.downloadStatus || "downloaded") === "downloaded")
          .map((s) => s.videoId)
      );
      const pending = playlist.tracks.filter((t) => t.videoId && !existingVideoIds.has(t.videoId));
      if (!pending.length) {
        notify(`All tracks in "${playlist.title}" are already downloaded.`);
        return;
      }

      batchDownloadCancelledRef.current = false;
      setBatchDownload({
        playlistId: playlist.id,
        title: playlist.title,
        completed: 0,
        total: pending.length,
        active: true,
      });
      notify(`Downloading ${pending.length} track${pending.length === 1 ? "" : "s"} from "${playlist.title}"…`);

      let completed = 0;
      let cursor = 0;
      const runWorker = async () => {
        while (cursor < pending.length && !batchDownloadCancelledRef.current) {
          const track = pending[cursor++];
          if (!track) break;
          await downloadTrackOffline({
            videoId: track.videoId,
            title: track.title,
            artist: track.artist,
            album: track.album,
            year: track.year,
            genre: track.genre,
            duration: track.duration,
            cover: track.cover,
          });
          completed += 1;
          setBatchDownload((prev) =>
            prev ? { ...prev, completed } : null
          );
        }
      };

      await Promise.all([runWorker(), runWorker()]);
      setBatchDownload(null);
      void syncDownloads(true);
      notify(
        batchDownloadCancelledRef.current
          ? `Batch download cancelled (${completed}/${pending.length} saved)`
          : `Downloaded ${completed} track${completed === 1 ? "" : "s"} from "${playlist.title}"`
      );
    },
    [downloadedSongs, notify, syncDownloads]
  );

  const cancelBatchDownload = useCallback(() => {
    batchDownloadCancelledRef.current = true;
    notify("Stopping batch download…");
  }, [notify]);

  const clearAllDownloads = useCallback(() => {
    setConfirmState({
      title: "Clear all downloaded songs?",
      description: `This permanently deletes ${downloadedSongs.length} audio file${downloadedSongs.length === 1 ? "" : "s"} from your Rewind Downloads folder.`,
      confirmLabel: "Delete All",
      destructive: true,
      onConfirm: () => {
        setConfirmState(null);
        void (async () => {
          for (const song of downloadedSongs) {
            if (song.filePath && isTauriEnvironment()) {
              await deleteDownloadedTrack(song.filePath);
            }
          }
          setDownloadedSongs([]);
          localStorage.removeItem("rewind-downloaded-songs");
          notify("All downloaded songs cleared.");
          void syncDownloads(true);
        })();
      },
    });
  }, [downloadedSongs, notify, syncDownloads]);

  const deleteSingleDownload = useCallback(
    (song: DownloadedSong) => {
      setConfirmState({
        title: `Delete "${song.title}"?`,
        description: "This will remove the downloaded audio file from your computer.",
        confirmLabel: "Delete File",
        destructive: true,
        onConfirm: () => {
          setConfirmState(null);
          void (async () => {
            if (song.filePath && isTauriEnvironment()) {
              await deleteDownloadedTrack(song.filePath);
            }
            const next = downloadedSongs.filter((s) => s.id !== song.id);
            setDownloadedSongs(next);
            localStorage.setItem("rewind-downloaded-songs", JSON.stringify(next));
            notify(`Deleted "${song.title}".`);
            void syncDownloads(true);
          })();
        },
      });
    },
    [downloadedSongs, notify, syncDownloads]
  );

  // Keep the always-on-top mini player synchronized with the real audio player.
  useEffect(() => {
    if (!isTauriEnvironment()) return;
    emitMiniSnapshot();
  }, [miniSnapshot, emitMiniSnapshot]);

  useEffect(() => {
    if (!isTauriEnvironment()) return;
    let disposeCommand: (() => void) | undefined;
    let disposeReady: (() => void) | undefined;

    const connectMiniPlayer = async () => {
      disposeCommand = await listen<MiniPlayerCommand>(
        MINI_PLAYER_COMMAND_EVENT,
        ({ payload }) => {
          const actions = miniPlayerActions.current;
          switch (payload.command) {
            case "toggle":
              void actions.toggle();
              break;
            case "previous":
              actions.previous();
              break;
            case "next":
              actions.next();
              break;
            case "toggleMute":
              actions.toggleMute();
              break;
            case "seek":
              void actions.seek(payload.position);
              break;
            case "toggleFavorite":
              void actions.toggleFavorite();
              break;
            case "hide":
              void hideMiniPlayerWindow();
              break;
            case "restoreMain":
              void restoreMainWindow();
              break;
          }
        }
      );
      disposeReady = await listen(MINI_PLAYER_READY_EVENT, emitMiniSnapshot);
    };

    void connectMiniPlayer();
    return () => {
      disposeCommand?.();
      disposeReady?.();
    };
  }, [emitMiniSnapshot]);

  // Tauri window listeners & context menu lock
  useEffect(() => {
    if (!isTauriEnvironment()) return;
    let unlisten: (() => void) | undefined;
    let resizeTimer: ReturnType<typeof setTimeout> | null = null;
    const init = async () => {
      try {
        setIsMaximized(await isAppWindowMaximized());
        const { getCurrentWindow } = await import("@tauri-apps/api/window");
        const win = getCurrentWindow();
        unlisten = await win.onResized(() => {
          if (resizeTimer) clearTimeout(resizeTimer);
          resizeTimer = setTimeout(async () => {
            try {
              setIsMaximized(await win.isMaximized());
            } catch {
              /* ignore */
            }
          }, 150);
        });
      } catch (e) {
        console.warn("Failed to attach window resize listener:", e);
      }
    };
    void init();
    return () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      if (unlisten) unlisten();
    };
  }, []);

  useEffect(() => {
    const handleContextMenu = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return; // Allow native context menu in inputs for cut/copy/paste
      }
      e.preventDefault();
    };
    window.addEventListener("contextmenu", handleContextMenu);
    document.addEventListener("contextmenu", handleContextMenu);
    return () => {
      window.removeEventListener("contextmenu", handleContextMenu);
      document.removeEventListener("contextmenu", handleContextMenu);
    };
  }, []);

  const handleCloseNewPlaylist = useCallback(() => {
    setNewPlaylistOpen(false);
  }, []);

  const handleCloseAddToPlaylist = useCallback(() => {
    setAddToPlaylistTrack(null);
  }, []);

  const handleCloseDetails = useCallback(() => {
    setDetails(null);
  }, []);

  const handleMinimize = useCallback(async (e?: React.MouseEvent) => {
    e?.stopPropagation();
    // Show the companion first. Once the main window is minimized, its WebView
    // can be suspended before a second async window call gets a chance to run.
    await showMiniPlayerWindow();
    await minimizeAppWindow();
    window.setTimeout(emitMiniSnapshot, 120);
  }, [emitMiniSnapshot]);

  const handleToggleMaximize = useCallback(async (e?: React.MouseEvent) => {
    e?.stopPropagation();
    const nextMax = await toggleMaximizeAppWindow();
    setIsMaximized(nextMax);
  }, []);

  const handleClose = useCallback(async (e?: React.MouseEvent) => {
    e?.stopPropagation();
    await closeAppWindow();
  }, []);

  const handleSelectTheme = useCallback((nextTheme: AppTheme) => {
    setTheme(nextTheme);
    try {
      localStorage.setItem("rewind-app-theme", nextTheme);
    } catch {
      /* empty */
    }
  }, []);

  // Initial load runs once on mount (deferred to avoid synchronous setState-in-effect warnings)
  useEffect(() => {
    const initTimer = window.setTimeout(() => {
      setToday(localDay(new Date()));
      try {
        // Silently hydrate any previously cached Spotify playlist tracks from localStorage (zero network on startup)
        const cachedSpotify = readSpotifySyncCache();
        if (Object.keys(cachedSpotify).length > 0) {
          setCuratedPlaylists((current) =>
            current.map((playlist) => {
              const cached = cachedSpotify[playlist.id];
              if (!cached?.tracks?.length) return playlist;
              const tracks = cached.tracks.map((entry) => entry.track);
              return {
                ...playlist,
                title: cached.title || playlist.title,
                tagline: cached.tagline || playlist.tagline,
                cover: cached.cover || playlist.cover,
                tracks,
                trackCount: tracks.length,
                totalDuration: tracks.reduce((sum, track) => sum + (track.duration || 0), 0),
              };
            })
          );
        }
        const saved = localStorage.getItem("rewind-downloaded-songs");
        if (saved) setDownloadedSongs(JSON.parse(saved));
        const savedPlaylists = localStorage.getItem("rewind-user-playlists");
        if (savedPlaylists) setCustomPlaylists(JSON.parse(savedPlaylists));
        const savedTheme = localStorage.getItem("rewind-app-theme") as AppTheme | null;
        if (savedTheme) setTheme(savedTheme);
        setPinnedItems(readPinnedItems());
        const savedTray = localStorage.getItem(CLOSE_TO_TRAY_STORAGE_KEY);
        const trayEnabled = savedTray !== "false";
        setCloseToTray(trayEnabled);
        void setCloseToTrayPreference(trayEnabled);
        setDiscordEnabled(localStorage.getItem(DISCORD_ENABLED_STORAGE_KEY) === "true");
        setDiscordClientId(localStorage.getItem(DISCORD_CLIENT_ID_STORAGE_KEY) || "");
        const savedFoldersRaw = localStorage.getItem(LOCAL_FOLDERS_STORAGE_KEY);
        const parsedFolders: string[] = savedFoldersRaw ? JSON.parse(savedFoldersRaw) : [];
        if (Array.isArray(parsedFolders) && parsedFolders.length > 0) {
          const cleanFolders = parsedFolders.filter((f): f is string => typeof f === "string");
          setLocalFolders(cleanFolders);
          const cachedLocalRaw = localStorage.getItem(LOCAL_TRACKS_CACHE_KEY);
          if (cachedLocalRaw) {
            const parsedLocal = JSON.parse(cachedLocalRaw);
            if (Array.isArray(parsedLocal)) setLocalTracks(parsedLocal);
          }
          if (isTauriEnvironment()) {
            void rescanLocalFoldersWithList(cleanFolders, true);
          }
        }
        const savedRecent = localStorage.getItem(RECENT_SEARCHES_KEY);
        if (savedRecent) {
          const parsedRecent = JSON.parse(savedRecent);
          if (Array.isArray(parsedRecent)) {
            setRecentSearches(parsedRecent.filter((s): s is string => typeof s === "string").slice(0, 8));
          }
        }
        const savedTaste = readTasteProfile();
        setTasteProfile(savedTaste);
        const cachedTasteSongs = readCachedTasteTracks();
        if (cachedTasteSongs.length > 0) {
          setTasteTracks(cachedTasteSongs);
        }
        if (!savedTaste.completed) {
          setOnboardingEditMode(false);
          setOnboardingOpen(true);
        } else if (cachedTasteSongs.length === 0 && (savedTaste.genres.length > 0 || savedTaste.artists.length > 0)) {
          void fetchTasteRecommendations(savedTaste, playlists.flatMap((p) => p.tracks), 16)
            .then((recs) => {
              if (recs.length > 0) setTasteTracks(recs);
            })
            .catch(() => {});
        }
      } catch {
        /* empty */
      }

      if (isTauriEnvironment()) {
        setIsElectron(true);
        getDownloadsPath()
          .then((p) => {
            if (p) setElectronDownloadsPath(p);
          })
          .catch(() => {});
        void syncDownloads(true);
      }
    }, 0);
    return () => window.clearTimeout(initTimer);
  }, [rescanLocalFoldersWithList, syncDownloads]);

  const playerToggleRef = useRef(player.toggle);
  useEffect(() => {
    playerToggleRef.current = player.toggle;
  }, [player.toggle]);

  const playerShortcutRef = useRef({
    next: player.next,
    previous: player.previous,
    setMuted: player.setMuted,
    muted: player.muted,
    setShuffle: player.setShuffle,
    shuffle: player.shuffle,
    cycleRepeatMode: player.cycleRepeatMode,
    repeatMode: player.repeatMode,
  });
  useEffect(() => {
    playerShortcutRef.current = {
      next: player.next,
      previous: player.previous,
      setMuted: player.setMuted,
      muted: player.muted,
      setShuffle: player.setShuffle,
      shuffle: player.shuffle,
      cycleRepeatMode: player.cycleRepeatMode,
      repeatMode: player.repeatMode,
    };
  }, [player.next, player.previous, player.setMuted, player.muted, player.setShuffle, player.shuffle, player.cycleRepeatMode, player.repeatMode]);

  // Desktop-style playback shortcuts. Text fields and dialogs retain normal typing.
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName || "";
      const inputType = tag === "INPUT" ? ((target as HTMLInputElement).type || "text").toLowerCase() : "";
      const isTextInput =
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        (tag === "INPUT" && !["range", "button", "checkbox", "radio", "submit", "reset"].includes(inputType));
      const editing = Boolean(target?.isContentEditable || isTextInput);
      const key = event.key.toLowerCase();
      if ((event.metaKey || event.ctrlKey) && key === "k") {
        event.preventDefault();
        setCommandPaletteOpen((open) => !open);
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (key === "escape") {
        setQueueOpen(false);
        setLyricsOpen(false);
        setCommandPaletteOpen(false);
        return;
      }
      if (editing || document.querySelector('[aria-modal="true"]')) return;

      const actions = playerShortcutRef.current;
      if (event.code === "Space" || key === "k") {
        // Always toggle playback on Space/K — capture phase + stopPropagation prevents
        // focused TrackRows, cards, sliders, or buttons from double-toggling or re-triggering.
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) {
          void playerToggleRef.current();
        }
      } else if (event.key === "ArrowRight" || key === "n") {
        // Don't hijack ArrowRight when scrubbing a range slider
        if (event.key === "ArrowRight" && tag === "INPUT" && inputType === "range") return;
        event.preventDefault();
        actions.next();
      } else if (event.key === "ArrowLeft" || key === "p") {
        if (event.key === "ArrowLeft" && tag === "INPUT" && inputType === "range") return;
        event.preventDefault();
        actions.previous();
      } else if (key === "m") {
        if (event.repeat) return;
        const nextMuted = !actions.muted;
        actions.setMuted(nextMuted);
        notify(nextMuted ? "Muted" : "Sound on");
      } else if (key === "s") {
        if (event.repeat) return;
        const nextShuffle = !actions.shuffle;
        actions.setShuffle(nextShuffle);
        notify(nextShuffle ? "Shuffle on" : "Shuffle off");
      } else if (key === "r") {
        if (event.repeat) return;
        const nextRepeat = actions.cycleRepeatMode();
        notify(
          nextRepeat === "all"
            ? "Repeat queue"
            : nextRepeat === "one"
            ? "Repeat track"
            : "Repeat off"
        );
      } else if (key === "q") {
        if (event.repeat) return;
        setQueueOpen((open) => !open);
      } else if (key === "l") {
        if (event.repeat) return;
        setLyricsOpen((open) => !open);
      } else if (key === "/" || key === "f") {
        event.preventDefault();
        setView("search");
        window.requestAnimationFrame(() => searchInput.current?.focus());
      }
    };
    window.addEventListener("keydown", shortcut, { capture: true });
    return () => {
      window.removeEventListener("keydown", shortcut, { capture: true });
    };
  }, [notify]);

  useEffect(() => {
    const onFocus = () => {
      if (isTauriEnvironment()) {
        void syncDownloads(true);
        void hideMiniPlayerWindow();
      }
    };
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
    };
  }, [syncDownloads]);

  useEffect(() => {
    if (view === "downloads" && isTauriEnvironment()) {
      const timer = window.setTimeout(() => void syncDownloads(true), 0);
      return () => window.clearTimeout(timer);
    }
  }, [view, syncDownloads]);

  useEffect(() => {
    const isDark = theme === "aurora" || theme === "midnight" || theme === "cyberpunk";
    if (!dynamicColorEnabled || player.status === "idle") {
      const clearTimer = window.setTimeout(() => setDynamicAccent(null), 0);
      return () => window.clearTimeout(clearTimer);
    }
    const cover = getTrackCoverUrl(player.track);
    if (!cover) return;
    let cancelled = false;
    void extractAlbumAccentHex(cover, isDark).then((hex) => {
      if (!cancelled && hex) {
        setDynamicAccent({ cover, hex });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [dynamicColorEnabled, player.status, player.track, theme]);

  // Daily & Mood Mixes generator (deterministic daily seed + cached local/radio blend)
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void loadOrBuildDailyMixes(allTracks, library.history, tasteProfile, false)
        .then((mixes) => {
          if (!cancelled) setDailyMixes(mixes);
        })
        .catch(() => {});
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [allTracks, library.history, tasteProfile]);

  // Discord Rich Presence local IPC sync
  useEffect(() => {
    if (!isTauriEnvironment()) return;
    if (!discordEnabled) {
      void clearDiscordPresence();
      const resetTimer = window.setTimeout(() => setDiscordStatusText(""), 0);
      return () => window.clearTimeout(resetTimer);
    }
    if (!discordClientId.trim()) {
      const msgTimer = window.setTimeout(
        () => setDiscordStatusText("Enter numeric App ID"),
        0
      );
      return () => window.clearTimeout(msgTimer);
    }
    if (!player.track?.title || player.status === "idle") return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void updateDiscordPresence({
        clientId: discordClientId.trim(),
        title: player.track.title,
        artist: player.track.artist || "",
        album: player.track.album || "",
        artworkUrl: getTrackCoverUrl(player.track),
        isPlaying: playing,
        positionSeconds: player.position,
        durationSeconds: player.duration,
      }).then((res) => {
        if (!cancelled && res) {
          setDiscordStatusText(res.detail);
        }
      });
    }, 450);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    discordEnabled,
    discordClientId,
    player.track,
    player.status,
    player.duration,
    playing,
    player.position,
  ]);

  useEffect(
    () => () => {
      searchAbort.current?.abort();
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    []
  );

  const appRootStyle = useMemo<React.CSSProperties>(() => {
    if (!dynamicColorEnabled || !dynamicAccent?.hex) return {};
    return {
      "--era-accent": dynamicAccent.hex,
      "--era-tint": `color-mix(in srgb, ${dynamicAccent.hex} 12%, var(--era-paper))`,
      "--dynamic-album-accent": dynamicAccent.hex,
    } as React.CSSProperties;
  }, [dynamicAccent, dynamicColorEnabled]);

  const artistFallbackCovers = useMemo<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const track of allTracks) {
      const clean = track.artist.replace(/\s*-\s*Topic$/i, "").split(/[,&/]|\b(?:feat|ft)\b/i)[0]?.trim().toLowerCase();
      if (!clean || map[clean]) continue;
      const url = getTrackCoverUrl(track);
      if (url) map[clean] = url;
    }
    return map;
  }, [allTracks]);

  return (
    <div
      className={`rewind-app theme-${theme} ${
        theme === "aurora" || theme === "midnight" || theme === "cyberpunk" ? "dark-theme" : "light-theme"
      } ${dynamicColorEnabled && dynamicAccent?.hex ? "has-dynamic-accent" : ""}`}
      style={appRootStyle}
    >
      {/* NUCLEAR-STYLE UNIFIED TOPBAR */}
      <Topbar
        view={view}
        query={query}
        setQuery={setQuery}
        activePlaylist={activePlaylist}
        selectedArtist={selectedArtist}
        selectedAlbumTitle={selectedAlbum?.title}
        recentSearches={recentSearches}
        allTracks={allTracks}
        isMaximized={isMaximized}
        isElectron={isElectron}
        totalTracksCount={allTracks.length}
        canGoBack={navIndex > 0}
        canGoForward={navIndex < navHistory.length - 1}
        searchInputRef={searchInput}
        onNavigate={navigate}
        onGoBack={goBack}
        onGoForward={goForward}
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
        onRunSearch={runSearch}
        onOpenArtist={openArtist}
        onShuffleAll={shuffleAll}
        onMinimize={handleMinimize}
        onToggleMaximize={handleToggleMaximize}
        onClose={handleClose}
      />

      {/* SIDEBAR NAVIGATION */}
      <Sidebar
        view={view}
        selectedPlaylistId={selectedPlaylistId}
        customPlaylists={customPlaylists}
        curatedPlaylists={curatedPlaylists}
        favoritesCount={library.favorites.length}
        updateAvailable={appUpdates.status === "available"}
        pinnedItems={pinnedItems}
        onOpenPinnedItem={handleOpenPinnedItem}
        onUnpinItem={handleUnpinItem}
        onNavigate={navigate}
        onOpenPlaylist={openPlaylist}
        onPlayPlaylist={playPlaylist}
        onOpenNewPlaylistModal={() => setNewPlaylistOpen(true)}
      />

      {/* MAIN WORKSPACE VIEW ROUTING */}
      <div className="rewind-workspace">
        <div className={`rewind-content-layout ${view === "explore" ? "has-home-rail" : ""}`}>
        <main className="rewind-main">
          {appUpdates.bannerVisible && appUpdates.latestRelease && (
            <div className="app-update-banner" role="status" aria-live="polite">
              <DownloadCloud size={17} />
              <div className="app-update-banner-copy">
                <strong>New update available · v{appUpdates.latestRelease.version}</strong>
                <span>
                  {appUpdates.latestRelease.name} is ready on GitHub Releases (installed: v{appUpdates.currentVersion}).
                </span>
              </div>
              <div className="app-update-banner-actions">
                <button
                  type="button"
                  className="primary-button"
                  onClick={() =>
                    void openUpdateDownload(
                      appUpdates.latestRelease?.installer?.browserDownloadUrl ||
                        appUpdates.latestRelease?.releaseUrl ||
                        ""
                    )
                  }
                >
                  Download
                </button>
                {view !== "settings" && (
                  <button
                    type="button"
                    className="quiet-button"
                    onClick={() => navigate("settings")}
                  >
                    Details
                  </button>
                )}
                <button
                  type="button"
                  className="icon-button"
                  onClick={appUpdates.dismissBanner}
                  aria-label="Dismiss update notification"
                  title="Dismiss for this session"
                >
                  <X size={15} />
                </button>
              </div>
            </div>
          )}
          {offlineMode && (
            <div className="offline-status-banner" role="status">
              <WifiOff size={15} />
              <span><strong>Offline mode</strong> · {downloadedSongs.length} saved track{downloadedSongs.length === 1 ? "" : "s"} available</span>
              <button type="button" onClick={() => navigate("downloads")}>Manage downloads</button>
            </div>
          )}
          {view === "explore" && (
            <ExploreView
              allTracksCount={allTracks.length}
              allTracks={allTracks}
              curatedPlaylists={curatedPlaylists}
              smartPlaylists={smartPlaylists}
              history={library.history}
              currentTrack={player.status !== "idle" ? player.track : undefined}
              personalizedTracks={personalizedTracks}
              tasteTracks={tasteTracks}
              tasteLoading={tasteLoading}
              tasteGenres={tasteProfile.genres}
              tasteArtists={tasteProfile.artists}
              currentTrackVideoId={player.track?.videoId}
              isPlaying={playing}
              smartQueueMode={player.smartQueueMode}
              autoQueueEnabled={player.autoQueueEnabled}
              isSaved={isSaved}
              getDownloadStatus={getTrackDownloadStatus}
              onPlaySingleWithRadio={handlePlaySearchedTrack}
              onOpenTasteEditor={openTasteEditor}
              onNavigate={navigate}
              onOpenPlaylist={openPlaylist}
              onPlayPlaylist={playPlaylist}
              onAddPlaylistToQueue={queuePlaylist}
              onChooseTrack={player.choose}
              onPlayNext={(track) => {
                player.playNext(track);
                notify(`Playing "${track.title}" next`);
              }}
              onAddToQueue={handleAddToQueue}
              onStartRadio={(track) => handleStartSongRadio(track)}
              onLaunchSmartQueueMode={handleLaunchSmartQueueMode}
              onOpenAddToPlaylist={setAddToPlaylistTrack}
              onToggleFavorite={favorite}
              isPlaylistSaved={isPlaylistSaved}
              onTogglePlaylistSaved={togglePlaylistSaved}
              onDownload={triggerDownload}
              onOpenDetails={setDetails}
              onOpenArtist={openArtist}
              onOpenAlbum={openAlbum}
              dailyMixes={dailyMixes}
              onRefreshDailyMixes={() => void handleRefreshDailyMixes()}
              pinnedItems={pinnedItems}
              onOpenPinnedItem={handleOpenPinnedItem}
            />
          )}

          {view === "playlists" && (
            <PlaylistView
              activePlaylist={activePlaylist}
              selectedPlaylistId={selectedPlaylistId}
              customPlaylists={customPlaylists}
              curatedPlaylists={curatedPlaylists}
              smartPlaylists={smartPlaylists}
              currentTrackVideoId={player.track?.videoId}
              isPlaying={playing}
              isSaved={isSaved}
              getDownloadStatus={getTrackDownloadStatus}
              batchDownload={batchDownload}
              onSelectPlaylist={selectPlaylistOnDemand}
              onOpenNewPlaylistModal={() => setNewPlaylistOpen(true)}
              onPlayPlaylist={playPlaylist}
              onDeletePlaylist={handleDeletePlaylist}
              onRenamePlaylist={handleRenamePlaylist}
              onBatchDownloadPlaylist={(pl) => void handleBatchDownloadPlaylist(pl)}
              onCancelBatchDownload={cancelBatchDownload}
              onNavigate={navigate}
              onChooseTrack={player.choose}
              onPlayNext={(track) => {
                player.playNext(track);
                notify(`Playing "${track.title}" next`);
              }}
              onAddToQueue={handleAddToQueue}
              onStartRadio={(track) => handleStartSongRadio(track)}
              onOpenAddToPlaylist={setAddToPlaylistTrack}
              onToggleFavorite={favorite}
              onDownload={triggerDownload}
              onOpenDetails={setDetails}
              onOpenArtist={openArtist}
              onOpenAlbum={openAlbum}
              onRemoveTrackFromPlaylist={handleRemoveTrackFromPlaylist}
              onExportPlaylists={handleExportPlaylists}
              onImportPlaylists={(file) => void handleImportPlaylists(file)}
              onRefreshPlaylist={(id) => void handleRefreshPlaylist(id)}
              refreshingPlaylistId={refreshingPlaylistId}
              isPinned={isItemPinned("playlist", activePlaylist.id)}
              onTogglePinPlaylist={(pl) =>
                togglePinItem({
                  kind: "playlist",
                  id: pl.id,
                  title: pl.title,
                  subtitle: `${pl.trackCount} tracks`,
                  cover: pl.cover,
                })
              }
            />
          )}

          {view === "search" && (
            <SearchView
              query={query}
              searchedFor={searchedFor}
              searching={searching}
              searchError={searchError}
              results={results}
              recentSearches={recentSearches}
              currentTrackVideoId={player.track?.videoId}
              isPlaying={playing}
              isSaved={isSaved}
              getDownloadStatus={getTrackDownloadStatus}
              onSetQuery={setQuery}
              onRunSearch={runSearch}
              onRemoveRecentSearch={removeRecentSearch}
              onClearRecentSearches={clearRecentSearches}
              onChooseTrack={(track) => handlePlaySearchedTrack(track)}
              onPlayNext={(track) => {
                player.playNext(track);
                notify(`Playing "${track.title}" next`);
              }}
              onAddToQueue={handleAddToQueue}
              onStartRadio={(track) => handleStartSongRadio(track)}
              onOpenAddToPlaylist={setAddToPlaylistTrack}
              onToggleFavorite={favorite}
              onDownload={triggerDownload}
              onOpenDetails={setDetails}
              onOpenArtist={openArtist}
            />
          )}

          {view === "artist" && selectedArtist && (
            <ArtistView
              artistName={selectedArtist}
              localTracks={recommendationPool}
              currentTrackVideoId={player.track?.videoId}
              isPlaying={playing}
              isFollowed={library.isArtistFollowed(selectedArtist)}
              onToggleFollowArtist={handleToggleFollowArtist}
              isPinned={isItemPinned("artist", selectedArtist)}
              onTogglePinArtist={(name, artworkUrl) =>
                togglePinItem({
                  kind: "artist",
                  id: name,
                  title: name,
                  subtitle: "Artist Hub",
                  cover: artworkUrl || artistFallbackCovers[name.toLowerCase()] || "",
                  artistName: name,
                })
              }
              isSaved={isSaved}
              getDownloadStatus={getTrackDownloadStatus}
              onBack={goBack}
              onOpenArtist={openArtist}
              onOpenAlbum={openAlbum}
              onRunSearch={(term) => {
                setQuery(term);
                void runSearch(term, false);
              }}
              onChooseTrack={player.choose}
              onPlayNext={(track) => {
                player.playNext(track);
                notify(`Playing "${track.title}" next`);
              }}
              onAddToQueue={handleAddToQueue}
              onStartRadio={(track) => handleStartSongRadio(track)}
              onOpenAddToPlaylist={setAddToPlaylistTrack}
              onToggleFavorite={favorite}
              onDownload={triggerDownload}
              onOpenDetails={setDetails}
            />
          )}

          {view === "album" && selectedAlbum && (
            <AlbumView
              album={selectedAlbum}
              localTracks={recommendationPool}
              currentTrackVideoId={player.track?.videoId}
              isPlaying={playing}
              isPinned={isItemPinned("album", `${selectedAlbum.id || ""}:${selectedAlbum.title}`)}
              onTogglePinAlbum={(albumRef, resolvedCover) =>
                togglePinItem({
                  kind: "album",
                  id: `${albumRef.id || ""}:${albumRef.title}`,
                  title: albumRef.title,
                  subtitle: albumRef.artist,
                  cover: resolvedCover || albumRef.artworkUrl || "",
                  artistName: albumRef.artist,
                })
              }
              isSaved={isSaved}
              getDownloadStatus={getTrackDownloadStatus}
              onBack={goBack}
              onOpenArtist={openArtist}
              onChooseTrack={player.choose}
              onPlayNext={(track) => {
                player.playNext(track);
                notify(`Playing "${track.title}" next`);
              }}
              onAddToQueue={handleAddToQueue}
              onQueueAlbum={(tracks, title) => {
                let added = 0;
                tracks.forEach((t) => {
                  const res = player.addToQueue(t);
                  if (res === "added") added += 1;
                });
                notify(added ? `Added ${added} tracks from ${title} to queue` : `${title} is already in queue`);
              }}
              onSaveAllAlbumTracks={(tracks, title) => {
                void (async () => {
                  let count = 0;
                  for (const t of tracks) {
                    if (!isSaved(t)) {
                      const ok = await library.favorite(t, true);
                      if (ok) count += 1;
                    }
                  }
                  notify(count ? `Saved ${count} tracks from ${title}` : `All tracks from ${title} already saved`);
                })();
              }}
              onStartRadio={(track) => handleStartSongRadio(track)}
              onOpenAddToPlaylist={setAddToPlaylistTrack}
              onToggleFavorite={favorite}
              onDownload={triggerDownload}
              onOpenDetails={setDetails}
            />
          )}

          {view === "collection" && (
            <LibraryView
              mode="collection"
              favorites={library.favorites}
              favoriteArtists={library.favoriteArtists}
              history={library.history}
              memoryDate={memoryDate}
              today={today}
              currentTrackVideoId={player.track?.videoId}
              isPlaying={playing}
              isSaved={isSaved}
              getDownloadStatus={getTrackDownloadStatus}
              onSetMemoryDate={setMemoryDate}
              onNavigate={navigate}
              onChooseTrack={player.choose}
              onPlayNext={(track) => {
                player.playNext(track);
                notify(`Playing "${track.title}" next`);
              }}
              onAddToQueue={handleAddToQueue}
              onStartRadio={(track) => handleStartSongRadio(track)}
              onOpenAddToPlaylist={setAddToPlaylistTrack}
              onToggleFavorite={favorite}
              onDownload={triggerDownload}
              onOpenDetails={setDetails}
              onOpenArtist={openArtist}
              onOpenAlbum={openAlbum}
              onPlayLikedRadio={playLikedRadio}
              localTracks={localTracks}
              localFolders={localFolders}
              scanningLocal={scanningLocal}
              onAddLocalFolder={() => void handleAddLocalFolder()}
              onRemoveLocalFolder={(folder) => void handleRemoveLocalFolder(folder)}
              onRescanLocalFolders={() => void rescanLocalFoldersWithList(localFolders, false)}
            />
          )}

          {view === "memories" && (
            <LibraryView
              mode="memories"
              favorites={library.favorites}
              history={library.history}
              memoryDate={memoryDate}
              today={today}
              currentTrackVideoId={player.track?.videoId}
              isPlaying={playing}
              isSaved={isSaved}
              getDownloadStatus={getTrackDownloadStatus}
              onSetMemoryDate={setMemoryDate}
              onNavigate={navigate}
              onChooseTrack={player.choose}
              onPlayNext={(track) => {
                player.playNext(track);
                notify(`Playing "${track.title}" next`);
              }}
              onAddToQueue={handleAddToQueue}
              onStartRadio={(track) => handleStartSongRadio(track)}
              onOpenAddToPlaylist={setAddToPlaylistTrack}
              onToggleFavorite={favorite}
              onDownload={triggerDownload}
              onOpenDetails={setDetails}
              onOpenArtist={openArtist}
              onOpenAlbum={openAlbum}
              onPlayLikedRadio={playLikedRadio}
            />
          )}

          {view === "downloads" && (
            <DownloadsView
              downloadedSongs={downloadedSongs}
              syncingDownloads={syncingDownloads}
              electronDownloadsPath={electronDownloadsPath}
              isElectron={isElectron}
              offlineMode={offlineMode}
              onToggleOfflineMode={() => {
                setOfflineMode((current) => {
                  const next = !current;
                  localStorage.setItem("rewind-offline-mode", String(next));
                  notify(next ? "Offline mode enabled" : "Online playback enabled");
                  return next;
                });
              }}
              currentTrackId={player.track?.id}
              currentTrackVideoId={player.track?.videoId}
              isPlaying={playing}
              onNavigate={navigate}
              onSyncDownloads={syncDownloads}
              onTriggerDownload={triggerDownload}
              onChooseTrack={player.choose}
              onTogglePlay={() => void player.toggle()}
              onClearAllDownloads={clearAllDownloads}
              onDeleteSingleDownload={deleteSingleDownload}
              onNotify={notify}
            />
          )}

          {view === "stats" && (
            <StatsView
              stats={listeningStats.stats}
              tracks={[...allTracks, ...localTracks, ...customPlaylists.flatMap((playlist) => playlist.tracks)]}
              onOpenArtist={openArtist}
              onNotify={notify}
            />
          )}

          {view === "settings" && (
            <SettingsView
              currentTheme={theme}
              onSelectTheme={handleSelectTheme}
              onNavigate={navigate}
              crossfadeSeconds={player.crossfadeSeconds}
              onSetCrossfadeSeconds={player.setCrossfadeSeconds}
              tasteProfile={tasteProfile}
              onOpenTasteEditor={openTasteEditor}
              eqState={player.eqState}
              onSetEqEnabled={(enabled) => {
                player.setEqEnabled(enabled);
                notify(enabled ? "Studio Equalizer enabled" : "Studio Equalizer bypassed");
              }}
              onSetEqBandGain={player.setEqBandGain}
              onSetBassBoost={player.setBassBoost}
              onApplyEqPreset={(preset) => {
                player.applyEqPreset(preset);
                notify(`EQ Preset: ${preset}`);
              }}
              onSetPlaybackSpeed={(speed) => {
                player.setPlaybackSpeed(speed);
                notify(`Playback speed: ${speed}x`);
              }}
              onSetNormalizeLoudness={(enabled) => {
                player.setNormalizeLoudness(enabled);
                notify(enabled ? "Loudness normalization enabled" : "Loudness normalization off");
              }}
              sponsorBlockEnabled={player.sponsorBlockEnabled}
              onSetSponsorBlockEnabled={(enabled) => {
                player.setSponsorBlockEnabled(enabled);
                notify(enabled ? "SponsorBlock auto-skip enabled" : "SponsorBlock auto-skip off");
              }}
              dynamicColorEnabled={dynamicColorEnabled}
              onSetDynamicColorEnabled={(enabled) => {
                setDynamicColorEnabled(enabled);
                try {
                  localStorage.setItem(DYNAMIC_COLOR_STORAGE_KEY, String(enabled));
                } catch {
                  /* optional */
                }
                notify(enabled ? "Dynamic album-art colors enabled" : "Using fixed theme colors");
              }}
              closeToTray={closeToTray}
              onSetCloseToTray={(enabled) => {
                setCloseToTray(enabled);
                void setCloseToTrayPreference(enabled);
                try {
                  localStorage.setItem(CLOSE_TO_TRAY_STORAGE_KEY, String(enabled));
                } catch {
                  /* optional */
                }
                notify(enabled ? "Closing window keeps Rewind in System Tray" : "Closing window will quit Rewind");
              }}
              discordEnabled={discordEnabled}
              onSetDiscordEnabled={(enabled) => {
                setDiscordEnabled(enabled);
                try {
                  localStorage.setItem(DISCORD_ENABLED_STORAGE_KEY, String(enabled));
                } catch {
                  /* optional */
                }
                if (!enabled) void clearDiscordPresence();
                notify(enabled ? "Discord Rich Presence enabled" : "Discord Rich Presence disabled");
              }}
              discordClientId={discordClientId}
              onSetDiscordClientId={(nextId) => {
                setDiscordClientId(nextId);
                try {
                  localStorage.setItem(DISCORD_CLIENT_ID_STORAGE_KEY, nextId);
                } catch {
                  /* optional */
                }
              }}
              discordStatusText={discordStatusText}
              localFolders={localFolders}
              localTracksCount={localTracks.length}
              scanningLocal={scanningLocal}
              onAddLocalFolder={() => void handleAddLocalFolder()}
              onRescanLocalFolders={() => void rescanLocalFoldersWithList(localFolders, false)}
              onExportFullVault={handleExportFullVault}
              onImportFullVault={(file, mode) => void handleImportFullVault(file, mode)}
              appUpdates={appUpdates}
            />
          )}

          {library.error && (
            <div className="sync-warning" role="status">
              {library.error}
              <button onClick={() => void library.reload()}>Retry sync</button>
            </div>
          )}

          <footer className="rewind-footer">
            <span>
              <Rewind size={13} />
              REWIND MUSIC PLAYER
            </span>
            <span>NATIVE DESKTOP AUDIO · FULL RECORDINGS</span>
          </footer>
        </main>
        {view === "explore" && (
          <HomeRightRail
            allTracks={allTracks}
            currentTrack={player.track}
            queue={player.queue}
            autoQueuedIds={player.autoQueuedIds}
            autoQueueEnabled={player.autoQueueEnabled}
            playerStatus={player.status}
            isPlaying={playing}
            position={player.position}
            duration={player.duration}
            isSaved={isSaved(player.track)}
            onChooseTrack={player.choose}
            onSeek={(pos) => void player.seek(pos)}
            onToggleFavorite={favorite}
            onOpenQueue={() => setQueueOpen((open) => !open)}
            onOpenLyrics={() => setLyricsOpen(true)}
            onStartRadio={(track) => {
              handleStartSongRadio(track);
              setQueueOpen(true);
            }}
            onOpenArtist={openArtist}
            onNavigate={navigate}
          />
        )}
        </div>
      </div>

      {/* MOBILE NAVIGATION */}
      <MobileNav
        view={view}
        onNavigate={navigate}
        onFocusSearch={() => {
          setView("search");
          searchInput.current?.focus();
        }}
      />

      {/* PERSISTENT AUDIO PLAYER */}
      <PersistentPlayer
        track={player.track}
        playing={playing}
        status={player.status}
        position={player.position}
        duration={player.duration}
        volume={player.volume}
        muted={player.muted}
        shuffle={player.shuffle}
        repeatMode={player.repeatMode}
        autoQueueEnabled={player.autoQueueEnabled}
        queueCount={player.queue.length}
        isRefillingAutoQueue={player.isRefillingAutoQueue}
        eqEnabled={player.eqState.enabled}
        dspActive={player.eqState.enabled || player.eqState.normalizeLoudness}
        playbackSpeed={player.eqState.playbackSpeed}
        streamMeta={player.streamMeta}
        sponsorSegments={player.sponsorBlockEnabled ? player.sponsorSegments : []}
        onSampleVisualizerLevels={player.sampleVisualizerLevels}
        onSwitchStreamSource={(streamInfo) => {
          player.switchStreamSource(streamInfo);
          notify(`Switched stream to ${streamInfo.provider} (${streamInfo.bitrateKbps}k ${streamInfo.codec})`);
        }}
        isSaved={isSaved(player.track)}
        downloadStatus={getTrackDownloadStatus(player.track)}
        queueOpen={queueOpen}
        lyricsOpen={lyricsOpen}
        onTogglePlay={() => void player.toggle()}
        onPrevious={player.previous}
        onNext={player.next}
        onSeek={(pos) => void player.seek(pos)}
        onSetVolume={player.setVolume}
        onSetMuted={player.setMuted}
        onSetShuffle={player.setShuffle}
        onCycleRepeat={() => {
          const mode = player.cycleRepeatMode();
          notify(mode === "all" ? "Repeat queue" : mode === "one" ? "Repeat track" : "Repeat off");
        }}
        onToggleFavorite={favorite}
        onDownload={triggerDownload}
        onOpenDetails={setDetails}
        onOpenArtist={openArtist}
        onOpenEq={() => {
          navigate("settings");
          window.setTimeout(() => {
            document.getElementById("studio-eq")?.scrollIntoView({ behavior: "smooth", block: "start" });
          }, 80);
        }}
        onToggleLyrics={() => setLyricsOpen((open) => !open)}
        onToggleQueue={() => setQueueOpen(!queueOpen)}
        onStartRadio={() => {
          handleStartSongRadio(player.track);
          setQueueOpen(true);
        }}
        sleepTimerActive={sleepTimer.isActive}
        sleepTimerStopAfterCurrent={sleepTimer.stopAfterCurrentTrack}
        sleepTimerIsFading={sleepTimer.isFadingOut}
        sleepTimerRemainingSeconds={sleepTimer.remainingSeconds}
        sleepTimerDurations={sleepTimer.durations}
        onStartSleepTimer={(minutes) => {
          sleepTimer.start(minutes as (typeof sleepTimer.durations)[number]);
          notify(`Sleep timer set for ${minutes} minutes (with smooth 10s fade-out).`);
        }}
        onStartSleepStopAfterCurrent={() => {
          sleepTimer.startStopAfterCurrent();
          notify("Playback will pause after this track.");
        }}
        onCancelSleepTimer={() => {
          sleepTimer.cancel();
          notify("Sleep timer cancelled.");
        }}
      />

      {/* PURE HTML5 AUDIO ELEMENT */}
      <audio
        {...player.audioProps}
        crossOrigin={player.eqState.enabled || player.eqState.normalizeLoudness ? "anonymous" : undefined}
        preload="auto"
        style={{ display: "none" }}
      />
      <audio
        {...player.transitionAudioProps}
        crossOrigin={player.eqState.enabled || player.eqState.normalizeLoudness ? "anonymous" : undefined}
        preload="auto"
        style={{ display: "none" }}
      />

      {player.error && (
        <div className="playback-toast-error" role="status">
          <p>{player.error}</p>
          <button onClick={player.retry}>Retry</button>
        </div>
      )}

      {/* QUEUE DRAWER */}
      {queueOpen && (
        <QueueDrawer
          currentTrack={player.track}
          queue={player.queue}
          autoQueuedIds={player.autoQueuedIds}
          isRefillingAutoQueue={player.isRefillingAutoQueue}
          onClose={() => setQueueOpen(false)}
          onClearQueue={() => {
            player.clearQueue(true);
            notify("Cleared upcoming · Generating fresh queue");
          }}
          onChooseTrack={player.choose}
          onPlayNext={(track) => {
            player.playNext(track);
            notify(`Playing "${track.title}" next`);
          }}
          onRemoveFromQueue={(index) => {
            const track = player.queue[index];
            player.removeFromQueue(index);
            if (track) notify(`Removed "${track.title}" from queue`);
          }}
          onReorderQueue={(fromIndex, toIndex) => {
            player.reorderQueue(fromIndex, toIndex);
            notify("Queue order updated");
          }}
          onStartSongRadio={(track) => handleStartSongRadio(track)}
          onRefreshAutoQueue={() => {
            player.refreshAutoQueue();
            notify("Refreshing endless auto-queue…");
          }}
          onSaveQueueAsPlaylist={(title, tracks) => {
            handleCreatePlaylist(title, `Saved Queue · ${tracks.length} tracks`, undefined, tracks);
          }}
        />
      )}


      {/* CREATE / IMPORT PLAYLIST DIALOG */}
      <AddPlaylistDialog
        isOpen={newPlaylistOpen}
        onClose={handleCloseNewPlaylist}
        onCreatePlaylist={handleCreatePlaylist}
      />

      {/* ADD TO PLAYLIST DIALOG */}
      <AddToPlaylistDialog
        track={addToPlaylistTrack}
        customPlaylists={customPlaylists}
        onClose={handleCloseAddToPlaylist}
        onAddTrackToPlaylist={handleAddTrackToPlaylist}
        onCreatePlaylistWithTrack={(name, track) =>
          handleCreatePlaylist(name, undefined, track)
        }
      />

      {/* TRACK / ALBUM DETAILS DIALOG */}
      <TrackDetailsDialog
        track={details}
        currentPosition={player.position}
        isSaved={details ? isSaved(details) : false}
        onClose={handleCloseDetails}
        onPlay={(track) => player.choose(track, [track])}
        onSeek={(seconds) => void player.seek(seconds)}
        onToggleFavorite={favorite}
        onDownload={triggerDownload}
      />

      {/* SYNCED LYRICS THEATER */}
      <LyricsOverlay
        open={lyricsOpen}
        track={player.track}
        playing={playing}
        position={player.position}
        duration={player.duration}
        isSaved={isSaved(player.track)}
        onClose={() => setLyricsOpen(false)}
        onTogglePlay={() => void player.toggle()}
        onPrevious={player.previous}
        onNext={player.next}
        onSeek={(seconds) => void player.seek(seconds)}
        onToggleFavorite={favorite}
        onStartRadio={(track) => {
          handleStartSongRadio(track);
          setQueueOpen(true);
        }}
        onOpenArtist={openArtist}
        onNotify={notify}
      />

      {/* COMMAND PALETTE (Ctrl+K) */}
      <CommandPalette
        open={commandPaletteOpen}
        curatedPlaylists={curatedPlaylists}
        customPlaylists={customPlaylists}
        onClose={() => setCommandPaletteOpen(false)}
        onNavigate={navigate}
        onOpenPlaylist={openPlaylist}
        onLaunchSmartQueueMode={handleLaunchSmartQueueMode}
        onSelectTheme={handleSelectTheme}
        onToggleQueue={() => setQueueOpen((open) => !open)}
        onOpenLyrics={() => setLyricsOpen(true)}
        onShuffleAll={shuffleAll}
        onRunSearch={(term) => {
          setQuery(term);
          void runSearch(term, false);
        }}
      />

      {/* ONBOARDING (Theme -> Genres -> Artists with portraits) */}
      <TasteOnboardingDialog
        open={onboardingOpen}
        isEditMode={onboardingEditMode}
        currentTheme={theme}
        onSelectTheme={handleSelectTheme}
        initialGenres={tasteProfile.genres}
        initialArtists={tasteProfile.artists}
        artistFallbackCovers={artistFallbackCovers}
        onComplete={handleCompleteOnboarding}
        onSkipOrClose={handleSkipOrCloseOnboarding}
      />

      {/* STYLED CONFIRMATION DIALOG */}
      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ""}
        description={confirmState?.description || ""}
        confirmLabel={confirmState?.confirmLabel || "Confirm"}
        destructive={confirmState?.destructive}
        onConfirm={() => confirmState?.onConfirm()}
        onCancel={() => setConfirmState(null)}
      />

      {/* TOAST NOTIFICATION */}
      {toast && (
        <div className="rewind-toast" role="status">
          <Check size={16} />
          {toast}
        </div>
      )}
    </div>
  );
}
