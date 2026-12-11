import type { TimeTrack } from "./types";
import {
  fetchGenreRadioTracks,
  isTauriEnvironment,
  searchOnboardingArtists,
} from "@/lib/tauri-audio";
import {
  isCleanRadioCandidate,
  normalizeToken,
  primaryArtistName,
  songDeduplicationSignature,
} from "./smart-queue";

export interface OnboardingGenreOption {
  id: string;
  title: string;
  subtitle: string;
  queryKeyword: string;
}

export interface OnboardingArtistOption {
  name: string;
  regionTag: string;
  genreIds: string[];
  artworkUrl?: string;
}

export interface TasteProfile {
  completed: boolean;
  genres: string[];
  artists: string[];
  updatedAt: number;
}

export const TASTE_PROFILE_STORAGE_KEY = "rewind-taste-profile-v1";
export const TASTE_TRACKS_CACHE_KEY = "rewind-taste-tracks-v1";
export const ARTIST_PORTRAITS_CACHE_KEY = "rewind-artist-portraits-v1";

export function readCachedArtistPortraits(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(ARTIST_PORTRAITS_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "string" && /^https?:\/\//i.test(v)) {
        clean[k.toLowerCase()] = v;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function writeCachedArtistPortraits(map: Record<string, string>): void {
  if (typeof window === "undefined") return;
  try {
    const entries = Object.entries(map)
      .filter(([, v]) => typeof v === "string" && /^https?:\/\//i.test(v))
      .slice(-160);
    window.localStorage.setItem(ARTIST_PORTRAITS_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    /* optional */
  }
}

/**
 * Hydrates real artist portraits via Deezer search in small concurrent waves and caches them locally.
 */
export async function hydrateArtistPortraits(
  artistNames: readonly string[],
  onBatchResolved: (updates: Record<string, string>) => void,
  isCancelled: () => boolean = () => false
): Promise<void> {
  if (!isTauriEnvironment()) return;
  const cached = readCachedArtistPortraits();
  const missing = artistNames.filter((name) => !cached[name.trim().toLowerCase()]);
  if (!missing.length) return;

  const workingCache = { ...cached };
  const batchSize = 4;

  for (let i = 0; i < missing.length; i += batchSize) {
    if (isCancelled()) return;
    const chunk = missing.slice(i, i + batchSize);
    const updates: Record<string, string> = {};

    await Promise.all(
      chunk.map(async (name) => {
        try {
          const results = await searchOnboardingArtists(name);
          if (isCancelled() || !results.length) return;
          const lower = name.trim().toLowerCase();
          const exact =
            results.find((r) => r.name.trim().toLowerCase() === lower && r.artworkUrl) ||
            results.find((r) => Boolean(r.artworkUrl));
          if (exact?.artworkUrl) {
            updates[lower] = exact.artworkUrl;
            workingCache[lower] = exact.artworkUrl;
          }
        } catch {
          /* ignore single artist lookup failures */
        }
      })
    );

    if (isCancelled()) return;
    if (Object.keys(updates).length > 0) {
      writeCachedArtistPortraits(workingCache);
      onBatchResolved(updates);
    }
  }
}

export const ONBOARDING_GENRES: readonly OnboardingGenreOption[] = [
  { id: "bollywood_hits", title: "Bollywood Hits", subtitle: "Hindi Film & Romance", queryKeyword: "Bollywood Hot Hits Hindi" },
  { id: "punjabi_pop", title: "Punjabi Pop", subtitle: "Bhangra & Urban Desi", queryKeyword: "Diljit Dosanjh Karan Aujla Punjabi Hits" },
  { id: "desi_hiphop", title: "Desi Hip-Hop", subtitle: "Indian Rap & Bars", queryKeyword: "Divine KRSNA Seedhe Maut Desi Hip Hop" },
  { id: "indian_indie", title: "Indian Indie", subtitle: "Acoustic & Unplugged", queryKeyword: "Anuv Jain Prateek Kuhad Indian Indie" },
  { id: "tamil_telugu", title: "Tamil & Telugu", subtitle: "Kollywood & Tollywood", queryKeyword: "Anirudh Ravichander Tamil Telugu Hits" },
  { id: "sufi_soul", title: "Sufi & Soul", subtitle: "Ghazal, Folk & Sufi", queryKeyword: "Rahat Fateh Ali Khan Sufi Hits" },
  { id: "global_pop", title: "Global Pop", subtitle: "Charting Pop Anthems", queryKeyword: "Today Top Hits Pop Global" },
  { id: "hiphop_rap", title: "Hip-Hop & Rap", subtitle: "Global Trap & Rap", queryKeyword: "Drake Kendrick Lamar Hip Hop Hits" },
  { id: "rnb_soul", title: "R&B & Soul", subtitle: "Late Night & Smooth", queryKeyword: "The Weeknd SZA R&B Hits" },
  { id: "lofi_chill", title: "Lo-Fi & Chill", subtitle: "Study, Focus & Vibes", queryKeyword: "Lofi Beats Chill Study Acoustic" },
  { id: "kpop", title: "K-Pop", subtitle: "Seoul Charts & Idols", queryKeyword: "K-Pop Top Hits NewJeans aespa BTS" },
  { id: "rock_alt", title: "Rock & Alt", subtitle: "Indie Rock & Anthems", queryKeyword: "Coldplay Imagine Dragons Rock Hits" },
];

export const ONBOARDING_ARTISTS: readonly OnboardingArtistOption[] = [
  { name: "Arijit Singh", regionTag: "India · Bollywood", genreIds: ["bollywood_hits", "sufi_soul"] },
  { name: "Diljit Dosanjh", regionTag: "India · Punjabi", genreIds: ["punjabi_pop", "bollywood_hits"] },
  { name: "Anuv Jain", regionTag: "India · Indie", genreIds: ["indian_indie", "lofi_chill"] },
  { name: "Talwiinder", regionTag: "India · Indie / Punjabi", genreIds: ["indian_indie", "punjabi_pop"] },
  { name: "AP Dhillon", regionTag: "India · Punjabi", genreIds: ["punjabi_pop", "rnb_soul"] },
  { name: "Karan Aujla", regionTag: "India · Punjabi / DHH", genreIds: ["punjabi_pop", "desi_hiphop"] },
  { name: "Pritam", regionTag: "India · Bollywood", genreIds: ["bollywood_hits"] },
  { name: "Shreya Ghoshal", regionTag: "India · Playback", genreIds: ["bollywood_hits", "sufi_soul"] },
  { name: "DIVINE", regionTag: "India · Desi Rap", genreIds: ["desi_hiphop", "hiphop_rap"] },
  { name: "Seedhe Maut", regionTag: "India · Desi Rap", genreIds: ["desi_hiphop"] },
  { name: "A.R. Rahman", regionTag: "India · Classical & Film", genreIds: ["tamil_telugu", "bollywood_hits", "sufi_soul"] },
  { name: "Anirudh Ravichander", regionTag: "India · Tamil / Telugu", genreIds: ["tamil_telugu"] },
  { name: "Atif Aslam", regionTag: "South Asia · Sufi & Pop", genreIds: ["sufi_soul", "bollywood_hits"] },
  { name: "The Weeknd", regionTag: "Global · R&B / Pop", genreIds: ["rnb_soul", "global_pop"] },
  { name: "Taylor Swift", regionTag: "Global · Pop", genreIds: ["global_pop", "indian_indie"] },
  { name: "Drake", regionTag: "Global · Hip-Hop", genreIds: ["hiphop_rap", "rnb_soul"] },
  { name: "Billie Eilish", regionTag: "Global · Alt Pop", genreIds: ["global_pop", "lofi_chill", "rock_alt"] },
  { name: "Bruno Mars", regionTag: "Global · Pop & Funk", genreIds: ["global_pop", "rnb_soul"] },
  { name: "Kendrick Lamar", regionTag: "Global · Rap", genreIds: ["hiphop_rap"] },
  { name: "Coldplay", regionTag: "Global · Alt Rock", genreIds: ["rock_alt", "global_pop"] },
  { name: "NewJeans", regionTag: "Korea · K-Pop", genreIds: ["kpop", "global_pop"] },
  { name: "BTS", regionTag: "Korea · K-Pop", genreIds: ["kpop", "global_pop"] },
];

export const EMPTY_TASTE_PROFILE: TasteProfile = {
  completed: false,
  genres: [],
  artists: [],
  updatedAt: 0,
};

export function readTasteProfile(): TasteProfile {
  if (typeof window === "undefined") return EMPTY_TASTE_PROFILE;
  try {
    const raw = window.localStorage.getItem(TASTE_PROFILE_STORAGE_KEY);
    if (!raw) return EMPTY_TASTE_PROFILE;
    const parsed = JSON.parse(raw) as Partial<TasteProfile>;
    return {
      completed: Boolean(parsed.completed),
      genres: Array.isArray(parsed.genres) ? parsed.genres.filter((g): g is string => typeof g === "string") : [],
      artists: Array.isArray(parsed.artists) ? parsed.artists.filter((a): a is string => typeof a === "string") : [],
      updatedAt: Number(parsed.updatedAt) || 0,
    };
  } catch {
    return EMPTY_TASTE_PROFILE;
  }
}

export function writeTasteProfile(profile: TasteProfile): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(TASTE_PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    /* optional */
  }
}

function sanitizeTrackAlbum(album?: string): string {
  const trimmed = (album || "").trim();
  if (!trimmed || /^[&,•·\-–—/|]+$/.test(trimmed)) return "Single";
  return trimmed;
}

export function readCachedTasteTracks(): TimeTrack[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(TASTE_TRACKS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((track: TimeTrack) => ({
      ...track,
      album: sanitizeTrackAlbum(track.album),
    }));
  } catch {
    return [];
  }
}

export function writeCachedTasteTracks(tracks: TimeTrack[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(TASTE_TRACKS_CACHE_KEY, JSON.stringify(tracks.slice(0, 24)));
  } catch {
    /* optional */
  }
}

/**
 * Generates personalized song recommendations based on the user's selected onboarding genres and artists.
 * Fetches live YouTube Music tracks in parallel on desktop and blends cleanly with matching local library tracks.
 */
export async function fetchTasteRecommendations(
  profile: TasteProfile,
  localPool: readonly TimeTrack[],
  limit = 16
): Promise<TimeTrack[]> {
  const selectedArtists = profile.artists.filter(Boolean);
  const selectedGenres = profile.genres.filter(Boolean);
  if (!selectedArtists.length && !selectedGenres.length) return [];

  const genreObjects = selectedGenres.map(
    (title) =>
      ONBOARDING_GENRES.find((g) => g.title.toLowerCase() === title.toLowerCase() || g.id === title) ?? {
        id: title.toLowerCase(),
        title,
        subtitle: title,
        queryKeyword: `${title} top songs`,
      }
  );

  let remoteBatches: TimeTrack[][] = [];

  if (isTauriEnvironment()) {
    const queries: Array<{ query: string; label: string }> = [];
    selectedArtists.slice(0, 4).forEach((artist) => {
      queries.push({ query: `${artist} top songs`, label: artist });
    });
    genreObjects.slice(0, 3).forEach((genre) => {
      queries.push({ query: genre.queryKeyword, label: genre.title });
    });

    const settled = await Promise.allSettled(
      queries.map((q) => fetchGenreRadioTracks(q.query, q.label, 8))
    );
    remoteBatches = settled
      .filter((r): r is PromiseFulfilledResult<TimeTrack[]> => r.status === "fulfilled")
      .map((r) => r.value);
  }

  // Score local library tracks against user's picked artists & genres
  const artistNorms = selectedArtists.map(normalizeToken).filter(Boolean);
  const genreLowers = selectedGenres.map((g) => g.toLowerCase());
  const localMatches = localPool
    .map((track) => {
      let score = 0;
      const trackArtist = normalizeToken(primaryArtistName(track.artist));
      const haystack = `${track.title} ${track.artist} ${track.album} ${track.genre}`.toLowerCase();
      if (artistNorms.some((a) => trackArtist.includes(a) || a.includes(trackArtist))) score += 10;
      if (genreLowers.some((g) => haystack.includes(g.split(" ")[0]))) score += 4;
      return { track, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.track);

  // Round-robin interleave across remote batches so every selected artist & genre shines
  const interleaved: TimeTrack[] = [];
  const maxLen = Math.max(0, ...remoteBatches.map((b) => b.length));
  for (let i = 0; i < maxLen; i += 1) {
    for (const batch of remoteBatches) {
      if (batch[i]) interleaved.push(batch[i]);
    }
  }
  interleaved.push(...localMatches);

  const dummySeed: TimeTrack = {
    id: "taste-seed",
    videoId: "",
    title: "__taste__",
    artist: selectedArtists[0] || "",
    album: "",
    genre: selectedGenres[0] || "",
    year: null,
    duration: 180,
    cover: "",
    source: "youtube",
  };

  const seenIds = new Set<string>();
  const seenSigs = new Set<string>();
  const finalList: TimeTrack[] = [];

  for (const track of interleaved) {
    const key = track.videoId || track.id;
    if (!key || seenIds.has(key)) continue;
    const sig = songDeduplicationSignature(track);
    if (seenSigs.has(sig)) continue;
    if (!isCleanRadioCandidate(track, dummySeed, { mode: "pop", allowSameCanonicalAsSeed: true })) continue;

    seenIds.add(key);
    seenSigs.add(sig);
    finalList.push(track);
    if (finalList.length >= limit) break;
  }

  if (finalList.length > 0) {
    writeCachedTasteTracks(finalList);
  }
  return finalList;
}
