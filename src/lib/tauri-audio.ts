import { convertFileSrc, invoke, isTauri } from "@tauri-apps/api/core";
import type { TimeTrack } from "@/lib/time/types";
import type { SpotifyPlaylistResult, SpotifyTrackItem, MatchedYouTubeTrack } from "@/types/music";

const streamUrlCache = new Map<string, { url: string; expires: number; provider?: string; codec?: string; bitrateKbps?: number }>();
const streamPrefetches = new Set<string>();
const streamResolutions = new Map<string, Promise<string>>();
// Higher safe concurrency now that streams resolve via 250ms direct HTTP instead of heavy subprocesses
const MAX_CONCURRENT_PREFETCHES = 4;
let activePrefetches = 0;
const STREAM_CACHE_STORAGE_KEY = "rewind_audio_stream_cache_v3";
const STREAM_CACHE_TTL = 40 * 60 * 1000;

export interface StreamMetaInfo {
  url: string;
  provider: string;
  codec: string;
  bitrateKbps: number;
}

export interface SponsorSegment {
  category: string;
  startTime: number;
  endTime: number;
}

export interface AlbumDetailsPayload {
  id: string;
  title: string;
  artist: string;
  year: string;
  artworkUrl: string;
  releaseType: string;
  tracks: TimeTrack[];
}

function readPersistedStream(videoId: string): { url: string; expires: number; provider?: string; codec?: string; bitrateKbps?: number } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STREAM_CACHE_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, { url?: string; expires?: number; provider?: string; codec?: string; bitrateKbps?: number }>) : {};
    const entry = parsed[videoId];
    if (entry?.url && typeof entry.expires === "number" && entry.expires > Date.now()) {
      return {
        url: entry.url,
        expires: entry.expires,
        provider: entry.provider,
        codec: entry.codec,
        bitrateKbps: entry.bitrateKbps,
      };
    }
  } catch {
    // Persistent stream caching is optional.
  }
  return null;
}

function persistStream(videoId: string, entry: { url: string; expires: number; provider?: string; codec?: string; bitrateKbps?: number }) {
  if (typeof window === "undefined") return;
  try {
    const raw = localStorage.getItem(STREAM_CACHE_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, { url: string; expires: number }>) : {};
    const activeEntries = Object.fromEntries(
      Object.entries(parsed).filter(([, value]) => value.expires > Date.now())
    );
    localStorage.setItem(
      STREAM_CACHE_STORAGE_KEY,
      JSON.stringify({ ...activeEntries, [videoId]: entry })
    );
  } catch {
    // Persistent stream caching is optional.
  }
}

function removePersistedStream(videoId: string) {
  if (typeof window === "undefined") return;
  try {
    const raw = localStorage.getItem(STREAM_CACHE_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    delete parsed[videoId];
    localStorage.setItem(STREAM_CACHE_STORAGE_KEY, JSON.stringify(parsed));
  } catch {
    // Persistent stream caching is optional.
  }
}

export function isTauriEnvironment(): boolean {
  return (
    typeof window !== "undefined" &&
    (Boolean(isTauri && isTauri()) ||
      Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__))
  );
}

/** Shows the compact always-on-top player window. */
export async function showMiniPlayerWindow(): Promise<void> {
  if (!isTauriEnvironment()) return;
  try {
    const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
    const mini = await WebviewWindow.getByLabel("mini");
    if (mini) {
      await mini.unminimize();
      await mini.show();
      await mini.setAlwaysOnTop(true);
    }
  } catch (e) {
    console.warn("Failed to show mini player:", e);
  }
}

/** Hides the compact player without closing playback in the main window. */
export async function hideMiniPlayerWindow(): Promise<void> {
  if (!isTauriEnvironment()) return;
  try {
    const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
    const mini = await WebviewWindow.getByLabel("mini");
    await mini?.hide();
  } catch (e) {
    console.warn("Failed to hide mini player:", e);
  }
}

/** Restores and focuses the main Rewind window and hides the mini-player. */
export async function restoreMainWindow(): Promise<void> {
  if (!isTauriEnvironment()) return;
  try {
    await invoke("app_restore_main_window");
  } catch (e) {
    console.warn("Failed to restore main window:", e);
  }
}

export function invalidateStreamCache(videoId: string): void {
  streamUrlCache.delete(videoId);
  removePersistedStream(videoId);
}

export interface ResolveStreamOptions {
  bypassCache?: boolean;
  title?: string;
  artist?: string;
  failedUrl?: string;
}

/**
 * Resolves direct full-length audio stream URL using Echoic's zero-yt-dlp multi-provider Rust engine
 * (Direct InnerTube ANDROID_VR / TESTSUITE / IOS -> Official JioSaavn 320kbps AAC -> Piped -> Self-Healing Alternate).
 */
export async function resolveAudioStreamUrl(
  videoId: string,
  bypassOrOptions: boolean | ResolveStreamOptions = false
): Promise<string> {
  const opts: ResolveStreamOptions =
    typeof bypassOrOptions === "boolean" ? { bypassCache: bypassOrOptions } : bypassOrOptions;
  const bypassCache = Boolean(opts.bypassCache);

  if (bypassCache) {
    streamUrlCache.delete(videoId);
  } else {
    const cached = streamUrlCache.get(videoId);
    if (cached && cached.expires > Date.now()) {
      return cached.url;
    }
    const persisted = readPersistedStream(videoId);
    if (persisted) {
      streamUrlCache.set(videoId, persisted);
      return persisted.url;
    }
  }

  if (!bypassCache) {
    const pending = streamResolutions.get(videoId);
    if (pending) return pending;
  }

  const resolution = (async () => {
    if (isTauriEnvironment()) {
      try {
        const meta = await invoke<StreamMetaInfo>("resolve_stream_with_meta", {
          videoId,
          title: opts.title || null,
          artist: opts.artist || null,
          excludeUrl: opts.failedUrl || null,
        });
        if (meta?.url && meta.url.startsWith("http")) {
          const entry = {
            url: meta.url,
            expires: Date.now() + STREAM_CACHE_TTL,
            provider: meta.provider,
            codec: meta.codec,
            bitrateKbps: meta.bitrateKbps,
          };
          streamUrlCache.set(videoId, entry);
          persistStream(videoId, entry);
          return meta.url;
        }
        throw new Error("No playable audio stream URL returned");
      } catch (err: unknown) {
        streamUrlCache.delete(videoId);
        removePersistedStream(videoId);
        const msg = err instanceof Error ? err.message : typeof err === "string" ? err : "Failed to extract audio stream";
        console.error(`Native audio extraction failed for ${videoId}:`, err);
        throw new Error(msg);
      }
    }

    throw new Error("Desktop audio streaming requires the Rewind desktop app.");
  })();

  streamResolutions.set(videoId, resolution);
  try {
    return await resolution;
  } finally {
    if (streamResolutions.get(videoId) === resolution) streamResolutions.delete(videoId);
  }
}

export function getCachedStreamMeta(videoId?: string): { provider: string; codec: string; bitrateKbps: number } | null {
  if (!videoId) return null;
  const cached = streamUrlCache.get(videoId) || readPersistedStream(videoId);
  if (!cached?.provider && !cached?.codec) return null;
  return {
    provider: cached.provider || "Stream",
    codec: cached.codec || "AAC",
    bitrateKbps: cached.bitrateKbps || 128,
  };
}

export async function fetchAlternateStreams(
  videoId: string,
  title?: string,
  artist?: string
): Promise<StreamMetaInfo[]> {
  if (!isTauriEnvironment() || !videoId) return [];
  try {
    return (
      (await invoke<StreamMetaInfo[]>("fetch_alternate_streams", {
        videoId,
        title: title || null,
        artist: artist || null,
      })) || []
    );
  } catch {
    return [];
  }
}

export async function fetchSponsorBlockSegments(videoId: string): Promise<SponsorSegment[]> {
  if (!isTauriEnvironment() || !videoId || videoId.length !== 11 || videoId.startsWith("local-")) {
    return [];
  }
  try {
    return (await invoke<SponsorSegment[]>("fetch_sponsorblock_segments", { videoId })) || [];
  } catch {
    return [];
  }
}

export async function fetchAlbumDetailsNative(
  albumId: string | null | undefined,
  albumTitle: string,
  artistName: string
): Promise<AlbumDetailsPayload | null> {
  if (!isTauriEnvironment()) return null;
  try {
    return await invoke<AlbumDetailsPayload>("fetch_album_details_native", {
      albumId: albumId || null,
      albumTitle,
      artistName,
    });
  } catch (err) {
    console.warn("Native album details error:", err);
    return null;
  }
}

export async function translateLyricsLines(
  lines: string[],
  targetLang = "en"
): Promise<string[]> {
  if (!lines.length) return [];
  if (isTauriEnvironment()) {
    return (await invoke<string[]>("translate_lyrics_lines", { lines, targetLang })) || [];
  }
  throw new Error("Lyrics translation requires the Rewind desktop app.");
}

/** Proactively warms stream URLs in the background with a lightweight concurrency cap. */
export function prefetchAudioStreamUrl(videoId: string, title?: string, artist?: string): void {
  if (!videoId || !isTauriEnvironment()) return;
  if (streamPrefetches.has(videoId) || streamUrlCache.has(videoId)) return;
  if (activePrefetches >= MAX_CONCURRENT_PREFETCHES) return;
  streamPrefetches.add(videoId);
  activePrefetches += 1;
  void resolveAudioStreamUrl(videoId, { title, artist })
    .catch(() => undefined)
    .finally(() => {
      streamPrefetches.delete(videoId);
      activePrefetches = Math.max(0, activePrefetches - 1);
    });
}

/**
 * Searches music tracks via native Rust InnerTube + JioSaavn multi-provider search.
 */
export async function searchTracks(query: string): Promise<TimeTrack[]> {
  if (!isTauriEnvironment()) return [];

  try {
    const results = await invoke<TimeTrack[]>("search_tracks_native", { query });
    return results || [];
  } catch (err) {
    console.error("Native search error:", err);
    return [];
  }
}

/**
 * Fetches live search autocomplete query suggestions while typing in the Topbar.
 */
export async function fetchSearchSuggestions(prefix: string): Promise<string[]> {
  if (!isTauriEnvironment() || prefix.trim().length < 2) return [];
  try {
    const results = await invoke<string[]>("fetch_search_suggestions", { prefix });
    return results || [];
  } catch {
    return [];
  }
}

export interface ArtistPortraitResult {
  name: string;
  artworkUrl: string;
  subtitle: string;
}

export interface ArtistAlbumRelease {
  id: string;
  title: string;
  year: string;
  artworkUrl: string;
  releaseType: string;
}

export interface ArtistProfilePayload {
  name: string;
  artworkUrl: string;
  fansSubtitle: string;
  topTracks: TimeTrack[];
  relatedArtists: ArtistPortraitResult[];
  albums: ArtistAlbumRelease[];
}

/**
 * Searches real artist names and portraits (via Deezer public API in Rust) for Taste Onboarding.
 */
export async function searchOnboardingArtists(query: string): Promise<ArtistPortraitResult[]> {
  if (!isTauriEnvironment() || query.trim().length < 2) return [];
  try {
    const results = await invoke<ArtistPortraitResult[]>("search_onboarding_artists", { query });
    return results || [];
  } catch (err) {
    console.warn("Onboarding artist search error:", err);
    return [];
  }
}

/**
 * Fetches Echoic-style full Artist Hub profile: XL circular portrait, listener count,
 * verified top tracks, Deezer related artists with avatars, and album/single discography.
 */
export async function fetchArtistProfileNative(artistName: string): Promise<ArtistProfilePayload | null> {
  if (!isTauriEnvironment() || !artistName.trim()) return null;
  try {
    return await invoke<ArtistProfilePayload>("fetch_artist_profile_native", { artistName });
  } catch (err) {
    console.warn("Native artist profile error:", err);
    return null;
  }
}

/**
 * Fetches dynamic related artists from Deezer's artist graph for the evolving Smart Queue.
 */
export async function fetchDeezerRelatedArtists(artistName: string): Promise<ArtistPortraitResult[]> {
  if (!isTauriEnvironment() || artistName.trim().length < 2) return [];
  try {
    const results = await invoke<ArtistPortraitResult[]>("fetch_deezer_related_artists", { artistName });
    return results || [];
  } catch {
    return [];
  }
}

/**
 * Fetches collaborative Song-to-Song radio recommendations from JioSaavn's language-aware `reco.getreco`.
 */
export async function fetchJioSaavnRecommendations(
  title: string,
  artist: string,
  limit = 12
): Promise<TimeTrack[]> {
  if (!isTauriEnvironment() || !title.trim()) return [];
  try {
    const results = await invoke<TimeTrack[]>("fetch_jiosaavn_recommendations", {
      title,
      artist,
      limit,
    });
    return results || [];
  } catch {
    return [];
  }
}

/**
 * Fetches collaborative Song-to-Song Up Next radio recommendations via YouTube Music InnerTube Automix (RDAMVM).
 */
export async function fetchYouTubeAutomix(videoId: string): Promise<TimeTrack[]> {
  if (!isTauriEnvironment() || !videoId) return [];

  try {
    const results = await invoke<TimeTrack[]>("fetch_youtube_automix", { videoId });
    return results || [];
  } catch (err) {
    console.warn("YouTube Automix radio error:", err);
    return [];
  }
}

/**
 * Fetches clean music tracks for a Genre / Mood / Artist Smart Radio query via YouTube Music InnerTube Search.
 */
export async function fetchGenreRadioTracks(
  query: string,
  genreLabel?: string,
  limit = 16
): Promise<TimeTrack[]> {
  if (!isTauriEnvironment() || !query.trim()) return [];

  try {
    const results = await invoke<TimeTrack[]>("fetch_genre_radio_tracks", {
      query,
      genreLabel: genreLabel || null,
      limit,
    });
    return results || [];
  } catch (err) {
    console.warn("Genre radio fetch error:", err);
    return [];
  }
}

/**
 * Returns the Rewind Downloads directory in the user's Music folder.
 */
export async function getDownloadsPath(): Promise<string> {
  if (!isTauriEnvironment()) {
    return "Rewind Downloads";
  }

  try {
    return await invoke<string>("get_downloads_folder");
  } catch (err) {
    console.warn("Could not determine audio directory, falling back:", err);
    return "Music\\Rewind Downloads";
  }
}

/**
 * Opens the Rewind Downloads folder in Windows File Explorer.
 */
export async function openDownloadsFolder(): Promise<void> {
  if (!isTauriEnvironment()) return;

  try {
    await invoke("open_downloads_folder");
  } catch (err) {
    console.error("Failed to open downloads folder:", err);
  }
}

export interface DownloadedTrackInfo {
  id: string;
  videoId: string;
  title: string;
  artist: string;
  album?: string;
  year?: number | null;
  genre?: string;
  duration?: number;
  cover?: string;
  downloadedAt: number;
  filePath: string;
  fileName: string;
  fileSize: number;
}

/**
 * Scans the Rewind Downloads folder, reconciles with metadata, and returns existing audio files.
 */
export async function scanDownloadsFolder(): Promise<DownloadedTrackInfo[]> {
  if (!isTauriEnvironment()) return [];
  try {
    const tracks = await invoke<DownloadedTrackInfo[]>("scan_downloads_folder");
    return tracks || [];
  } catch (err) {
    console.error("Failed to scan downloads folder:", err);
    return [];
  }
}

/**
 * Deletes a downloaded audio file from the downloads folder.
 */
export async function deleteDownloadedTrack(filePath: string): Promise<boolean> {
  if (!isTauriEnvironment()) return false;
  try {
    return await invoke<boolean>("delete_downloaded_track", { filePath });
  } catch (err) {
    console.error("Failed to delete downloaded track:", err);
    return false;
  }
}

/**
 * Downloads a track offline directly to Rewind Downloads via native Rust HTTP chunk streaming.
 */
export async function downloadTrackOffline(track: {
  videoId: string;
  title: string;
  artist?: string;
  album?: string;
  year?: number | null;
  genre?: string;
  duration?: number;
  cover?: string;
}): Promise<{ success: boolean; path?: string; error?: string }> {
  if (!isTauriEnvironment()) {
    return { success: false, error: "Offline download is only available in the Rewind desktop app." };
  }

  try {
    const savedPath = await invoke<string>("download_track_native", {
      videoId: track.videoId,
      title: track.title,
      artist: track.artist || null,
      album: track.album || null,
      year: track.year ?? null,
      genre: track.genre || null,
      duration: track.duration ?? null,
      cover: track.cover || null,
    });
    return { success: true, path: savedPath };
  } catch (err: unknown) {
    console.error("Native download error:", err);
    return { success: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Minimizes the desktop application window.
 */
export async function minimizeAppWindow(): Promise<void> {
  if (!isTauriEnvironment()) return;
  try {
    await invoke("app_minimize_window");
  } catch {
    try {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      await getCurrentWindow().minimize();
    } catch (e) {
      console.warn("Failed to minimize window:", e);
    }
  }
}

/**
 * Toggles maximize / restore on the desktop application window.
 */
export async function toggleMaximizeAppWindow(): Promise<boolean> {
  if (!isTauriEnvironment()) return false;
  try {
    await invoke("app_toggle_maximize_window");
    return await invoke<boolean>("app_is_maximized");
  } catch {
    try {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      const win = getCurrentWindow();
      await win.toggleMaximize();
      return await win.isMaximized();
    } catch (e) {
      console.warn("Failed to toggle maximize:", e);
      return false;
    }
  }
}

/**
 * Closes the desktop application window.
 */
export async function closeAppWindow(): Promise<void> {
  if (!isTauriEnvironment()) return;
  try {
    await invoke("app_close_window");
  } catch {
    try {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      await getCurrentWindow().close();
    } catch (e) {
      console.warn("Failed to close window:", e);
    }
  }
}

/**
 * Checks whether the desktop application window is maximized.
 */
export async function isAppWindowMaximized(): Promise<boolean> {
  if (!isTauriEnvironment()) return false;
  try {
    return await invoke<boolean>("app_is_maximized");
  } catch {
    try {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      return await getCurrentWindow().isMaximized();
    } catch {
      return false;
    }
  }
}

export interface ImportedYouTubePlaylist {
  id: string;
  youtubeId: string;
  title: string;
  description: string;
  cover: string;
  trackCount: number;
  totalDuration: number;
  tracks: TimeTrack[];
}

/**
 * Imports a YouTube or YouTube Music playlist by URL or playlist ID via pure InnerTube browse.
 */
export async function fetchYouTubePlaylist(urlOrId: string): Promise<ImportedYouTubePlaylist> {
  const trimmed = urlOrId.trim();
  if (!trimmed) {
    throw new Error("Please enter a YouTube playlist URL or ID");
  }

  if (isTauriEnvironment()) {
    return await invoke<ImportedYouTubePlaylist>("import_youtube_playlist", {
      urlOrId: trimmed,
    });
  }

  throw new Error("YouTube playlist import requires the Rewind desktop app.");
}

/**
 * Fetches a public Spotify playlist metadata & tracks via embed endpoint.
 */
export async function fetchSpotifyPlaylist(urlOrId: string): Promise<SpotifyPlaylistResult> {
  const trimmed = urlOrId.trim();
  if (!trimmed) {
    throw new Error("Please enter a Spotify playlist link or ID");
  }

  if (isTauriEnvironment()) {
    return await invoke<SpotifyPlaylistResult>("fetch_spotify_playlist", {
      urlOrId: trimmed,
    });
  }

  throw new Error("Spotify playlist import requires the Rewind desktop app.");
}

/**
 * Searches and matches a Spotify song to a playable audio track via fast InnerTube + JioSaavn scoring.
 */
export async function matchTrackToYouTube(
  artist: string,
  title: string
): Promise<MatchedYouTubeTrack> {
  if (isTauriEnvironment()) {
    return await invoke<MatchedYouTubeTrack>("match_track_to_youtube", {
      artist,
      title,
    });
  }

  throw new Error("Track matching requires the Rewind desktop app.");
}

/**
 * Batch matches Spotify songs to playable tracks in parallel.
 */
export async function matchSpotifyTracksBatch(
  tracks: SpotifyTrackItem[]
): Promise<(MatchedYouTubeTrack | null)[]> {
  if (isTauriEnvironment()) {
    return await invoke<(MatchedYouTubeTrack | null)[]>("match_spotify_tracks_batch", {
      tracks,
    });
  }

  throw new Error("Batch track matching requires the Rewind desktop app.");
}

export interface DiscordPresenceStatus {
  status: "connected" | "not_running" | "invalid_client_id" | "cleared" | string;
  detail: string;
}

export interface LocalScannedTrack {
  id: string;
  videoId: string;
  title: string;
  artist: string;
  album: string;
  year: number | null;
  genre: string;
  duration: number;
  coverPath: string;
  filePath: string;
  fileSize: number;
  modifiedAt: number;
}

export interface LyricsSearchHit {
  id: number;
  title: string;
  artist: string;
  album: string;
  duration: number;
  snippet: string;
  hasSynced: boolean;
}

export async function setCloseToTrayPreference(enabled: boolean): Promise<void> {
  if (!isTauriEnvironment()) return;
  try {
    await invoke("set_close_to_tray", { enabled });
  } catch {
    /* optional */
  }
}

export async function updateTrayTooltip(text: string): Promise<void> {
  if (!isTauriEnvironment()) return;
  try {
    await invoke("update_tray_tooltip", { text });
  } catch {
    /* optional */
  }
}

export async function quitDesktopApp(): Promise<void> {
  if (!isTauriEnvironment()) return;
  await invoke("quit_app");
}

export async function updateDiscordPresence(payload: {
  clientId: string;
  title: string;
  artist: string;
  album: string;
  artworkUrl: string;
  isPlaying: boolean;
  positionSeconds: number;
  durationSeconds: number;
}): Promise<DiscordPresenceStatus | null> {
  if (!isTauriEnvironment()) return null;
  try {
    return await invoke<DiscordPresenceStatus>("update_discord_presence", payload);
  } catch {
    return null;
  }
}

export async function clearDiscordPresence(): Promise<void> {
  if (!isTauriEnvironment()) return;
  try {
    await invoke("clear_discord_presence");
  } catch {
    /* optional */
  }
}

export async function scanLocalMusicFolders(folders: string[]): Promise<TimeTrack[]> {
  if (!isTauriEnvironment() || folders.length === 0) return [];
  const raw = await invoke<LocalScannedTrack[]>("scan_local_music_folders", { folders });
  return (raw || []).map((item) => ({
    id: item.id,
    videoId: item.videoId,
    title: item.title,
    artist: item.artist,
    album: item.album,
    year: item.year,
    genre: item.genre,
    duration: item.duration || 180,
    cover: item.coverPath ? convertFileSrc(item.coverPath) : "",
    source: "local",
    filePath: item.filePath,
  }));
}

export async function searchTracksByLyrics(query: string): Promise<LyricsSearchHit[]> {
  if (query.trim().length < 3) return [];
  if (isTauriEnvironment()) {
    try {
      return await invoke<LyricsSearchHit[]>("search_tracks_by_lyrics", { query });
    } catch {
      /* fallback below */
    }
  }
  try {
    const res = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(query.trim())}`);
    if (!res.ok) return [];
    const list = (await res.json()) as Array<{
      id?: number;
      trackName?: string;
      artistName?: string;
      albumName?: string;
      duration?: number;
      plainLyrics?: string;
      syncedLyrics?: string;
    }>;
    const words = query
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length >= 2);
    const out: LyricsSearchHit[] = [];
    const seen = new Set<string>();
    for (const item of list) {
      const title = (item.trackName || "").trim();
      const artist = (item.artistName || "").trim();
      if (!title || !artist) continue;
      const key = `${title.toLowerCase()}::${artist.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const rawText = (item.plainLyrics || item.syncedLyrics || "").trim();
      const cleanLines = rawText
        .split("\n")
        .map((l) => l.replace(/^\[\d+:\d+(?:\.\d+)?\]\s*/, "").trim())
        .filter(Boolean);
      const bestLine =
        cleanLines.find((l) => words.some((w) => l.toLowerCase().includes(w))) ||
        cleanLines.slice(0, 2).join(" / ");
      if (!bestLine) continue;
      out.push({
        id: item.id || out.length + 1,
        title,
        artist,
        album: (item.albumName || "Single").trim() || "Single",
        duration: Math.max(0, Math.round(item.duration || 180)),
        snippet: bestLine,
        hasSynced: Boolean(item.syncedLyrics),
      });
      if (out.length >= 16) break;
    }
    return out;
  } catch {
    return [];
  }
}
