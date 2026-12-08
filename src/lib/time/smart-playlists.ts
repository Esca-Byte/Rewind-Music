import { getTrackCoverUrl } from "@/components/time/album-object";
import type { DownloadedSong, UserPlaylist } from "@/types/music";
import type { Playlist } from "./playlists";
import type { ListeningMemory, TimeTrack } from "./types";

export interface SmartPlaylistInput {
  favorites: readonly TimeTrack[];
  history: readonly ListeningMemory[];
  downloadedSongs: readonly DownloadedSong[];
  customPlaylists: readonly UserPlaylist[];
  allTracks: readonly TimeTrack[];
  trackPlayCounts: Readonly<Record<string, number>>;
}

function trackKey(track: Pick<TimeTrack, "id" | "videoId">): string {
  return track.videoId || track.id;
}

function uniqueTracks(list: readonly TimeTrack[], max = 25): TimeTrack[] {
  const seen = new Set<string>();
  const out: TimeTrack[] = [];
  for (const track of list) {
    const k = trackKey(track);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(track);
    if (out.length >= max) break;
  }
  return out;
}

function toPlaylist(
  id: string,
  title: string,
  tagline: string,
  accent: string,
  fallbackCover: string,
  tracks: TimeTrack[]
): Playlist {
  const firstCover = tracks[0] ? getTrackCoverUrl(tracks[0]) : "";
  return {
    id,
    youtubeId: id,
    title,
    tagline,
    accent,
    icon: "Sparkles",
    url: "",
    cover: firstCover || fallbackCover,
    trackCount: tracks.length,
    totalDuration: tracks.reduce((sum, t) => sum + (t.duration || 180), 0),
    tracks,
  };
}

/**
 * Generates 4 live, zero-config Smart Auto-Playlists automatically from the user's
 * listening history, play counts, favorites, and offline downloads:
 * 1. On Repeat
 * 2. Recently Added
 * 3. Late Night Favorites
 * 4. Forgotten Gems
 */
export function buildSmartAutoPlaylists(input: SmartPlaylistInput): Playlist[] {
  const { favorites, history, downloadedSongs, customPlaylists, allTracks, trackPlayCounts } = input;

  const offlineAsTracks: TimeTrack[] = downloadedSongs
    .filter((s) => (s.downloadStatus || "downloaded") === "downloaded")
    .map((s) => ({
      id: s.id,
      videoId: s.videoId,
      title: s.title,
      artist: s.artist,
      album: s.album || "Rewind Downloads",
      year: s.year ?? null,
      genre: s.genre || "Offline Music",
      duration: s.duration || 180,
      cover:
        s.cover ||
        (s.videoId && !s.videoId.startsWith("local-")
          ? `https://i.ytimg.com/vi/${s.videoId}/hqdefault.jpg`
          : "/time/palm-sunset.jpg"),
      source: s.filePath ? "local" : "youtube",
      filePath: s.filePath,
    }));

  const customTracks = customPlaylists.flatMap((pl) => pl.tracks);
  const historyTracks = history.map((m) => m.track);

  // Master lookup table of known tracks
  const pool = uniqueTracks(
    [...favorites, ...historyTracks, ...offlineAsTracks, ...customTracks, ...allTracks],
    800
  );

  // 1. ON REPEAT — Highest play-count songs + recent favorites
  const favSet = new Set(favorites.map(trackKey));
  const recentOrder = new Map<string, number>();
  historyTracks.forEach((t, idx) => {
    const k = trackKey(t);
    if (!recentOrder.has(k)) recentOrder.set(k, idx);
  });

  const onRepeatTracks = uniqueTracks(
    [...pool]
      .map((track) => {
        const k = trackKey(track);
        const plays = trackPlayCounts[k] || 0;
        const recencyRank = recentOrder.has(k) ? Math.max(0, 20 - (recentOrder.get(k) ?? 99)) * 0.25 : 0;
        const favBonus = favSet.has(k) ? 1.5 : 0;
        return { track, score: plays * 4 + recencyRank + favBonus };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((item) => item.track),
    24
  );
  const finalOnRepeat = onRepeatTracks.length >= 4 ? onRepeatTracks : uniqueTracks([...favorites, ...historyTracks, ...allTracks], 18);

  // 2. RECENTLY ADDED — Newest saved favorites, offline downloads & custom playlist additions
  const recentlyAddedRaw = uniqueTracks(
    [...favorites, ...offlineAsTracks, ...customTracks.slice().reverse()],
    24
  );
  const finalRecentlyAdded =
    recentlyAddedRaw.length >= 3
      ? recentlyAddedRaw
      : uniqueTracks([...recentlyAddedRaw, ...historyTracks, ...allTracks.slice(0, 12)], 16);

  // 3. LATE NIGHT FAVORITES — Tracks played between 9 PM and 5 AM + nocturnal chill/soulful picks
  const lateNightPlayed = history
    .filter((entry) => {
      const d = new Date(entry.playedAt);
      const hr = d.getHours();
      return Number.isFinite(hr) && (hr >= 21 || hr <= 4);
    })
    .map((entry) => entry.track);

  const nocturnalMatches = pool.filter((track) => {
    const text = `${track.title} ${track.artist} ${track.album} ${track.genre}`.toLowerCase();
    return ["chill", "lofi", "lo-fi", "night", "1 am", "soul", "sufi", "acoustic", "indie", "slow", "moon", "dream"].some(
      (kw) => text.includes(kw)
    );
  });

  const finalLateNight = uniqueTracks(
    [...lateNightPlayed, ...favorites.filter((t) => nocturnalMatches.some((n) => trackKey(n) === trackKey(t))), ...nocturnalMatches],
    22
  );

  // 4. FORGOTTEN GEMS — Older history & saved tracks that haven't been played in your last 12 plays
  const veryRecentKeys = new Set(historyTracks.slice(0, 12).map(trackKey));
  const olderHistory = historyTracks.slice(12).filter((t) => !veryRecentKeys.has(trackKey(t)));
  const unplayedFavorites = favorites.filter((t) => !veryRecentKeys.has(trackKey(t)));
  const deepCuts = allTracks.filter((t, idx) => idx % 5 === 3 && !veryRecentKeys.has(trackKey(t)));
  const finalForgotten = uniqueTracks([...unplayedFavorites, ...olderHistory, ...deepCuts], 20);

  return [
    toPlaylist(
      "smart-on-repeat",
      "On Repeat",
      "Songs you keep coming back to right now.",
      "#10b981",
      "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=600&q=80",
      finalOnRepeat
    ),
    toPlaylist(
      "smart-recently-added",
      "Recently Added",
      "Your latest saved favorites, offline downloads & custom picks.",
      "#06b6d4",
      "https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=600&q=80",
      finalRecentlyAdded
    ),
    toPlaylist(
      "smart-late-night",
      "Late Night Favorites",
      "After-hours tracks, midnight melodies & soft acoustic moods.",
      "#6366f1",
      "https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=600&q=80",
      finalLateNight.length > 0 ? finalLateNight : finalOnRepeat
    ),
    toPlaylist(
      "smart-forgotten-gems",
      "Forgotten Gems",
      "Saved favorites and earlier discoveries ready for a fresh spin.",
      "#f59e0b",
      "https://images.unsplash.com/photo-1459749411175-04bf5292ceea?w=600&q=80",
      finalForgotten.length > 0 ? finalForgotten : uniqueTracks(allTracks.slice().reverse(), 18)
    ),
  ];
}
