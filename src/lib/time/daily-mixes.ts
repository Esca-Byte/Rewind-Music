import type { TimeTrack, ListeningMemory } from "./types";
import type { TasteProfile } from "./taste-onboarding";
import { fetchGenreRadioTracks, isTauriEnvironment } from "@/lib/tauri-audio";
import {
  isCleanRadioCandidate,
  normalizeToken,
  primaryArtistName,
  songDeduplicationSignature,
} from "./smart-queue";

export type DailyMixId = "rewind-weekly" | "focus-flow" | "late-night" | "workout-boost";

export interface DailyMoodMix {
  id: DailyMixId;
  title: string;
  subtitle: string;
  moodLabel: string;
  accent: string;
  cover: string;
  tracks: TimeTrack[];
}

const DAILY_MIX_CACHE_KEY = "rewind-daily-mixes-v1";

interface DailyMixCachePayload {
  dateKey: string;
  signature: string;
  mixes: DailyMoodMix[];
}

export function currentDailySeedKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate()
  ).padStart(2, "0")}`;
}

function deterministicScore(seed: string, input: string): number {
  let h = 2166136261;
  const full = `${seed}:${input}`;
  for (let i = 0; i < full.length; i += 1) {
    h ^= full.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 10_000;
}

function readCachedDailyMixes(dateKey: string, signature: string): DailyMoodMix[] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(DAILY_MIX_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DailyMixCachePayload>;
    if (parsed.dateKey === dateKey && parsed.signature === signature && Array.isArray(parsed.mixes)) {
      return parsed.mixes;
    }
    return null;
  } catch {
    return null;
  }
}

function writeCachedDailyMixes(payload: DailyMixCachePayload): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DAILY_MIX_CACHE_KEY, JSON.stringify(payload));
  } catch {
    /* optional */
  }
}

const MIX_DEFINITIONS: Array<{
  id: DailyMixId;
  title: string;
  subtitle: string;
  moodLabel: string;
  accent: string;
  keywords: RegExp;
  defaultQuery: string;
}> = [
  {
    id: "rewind-weekly",
    title: "Rewind Weekly",
    subtitle: "Fresh picks anchored in your top artists & recent rotations",
    moodLabel: "Weekly Mix",
    accent: "#5ce8bc",
    keywords: /hit|mix|pop|indie|bollywood|punjabi|r&b|rock/i,
    defaultQuery: "Best trending songs weekly top hits",
  },
  {
    id: "focus-flow",
    title: "Deep Focus",
    subtitle: "Acoustic, lo-fi, and steady instrumentals for uninterrupted work",
    moodLabel: "Focus",
    accent: "#38bdf8",
    keywords: /lofi|chill|acoustic|unplugged|instrumental|indie|piano|ambient/i,
    defaultQuery: "Lo-fi acoustic chill indie instrumental study mix",
  },
  {
    id: "late-night",
    title: "Late Night Drive",
    subtitle: "Warm R&B, Sufi soul, and mellow after-hours vocals",
    moodLabel: "Late Night",
    accent: "#a855f7",
    keywords: /r&b|soul|sufi|night|dream|slow|reverb|synth|blues/i,
    defaultQuery: "Late night R&B soul mellow drive songs",
  },
  {
    id: "workout-boost",
    title: "Peak Energy",
    subtitle: "High-tempo hip-hop, Punjabi anthems, and adrenaline tracks",
    moodLabel: "Workout",
    accent: "#f97316",
    keywords: /hip|rap|phonk|dance|workout|gym|punjabi|rock|trap|k-pop/i,
    defaultQuery: "High energy workout hip hop punjabi pump songs",
  },
];

function dedupePool(tracks: TimeTrack[], limit: number): TimeTrack[] {
  const seenIds = new Set<string>();
  const seenSigs = new Set<string>();
  const out: TimeTrack[] = [];
  const dummySeed: TimeTrack = {
    id: "daily-mix-seed",
    videoId: "",
    title: "__daily_mix__",
    artist: "",
    album: "",
    genre: "",
    year: null,
    duration: 180,
    cover: "",
    source: "youtube",
  };
  for (const t of tracks) {
    const key = t.videoId || t.id;
    if (!key || seenIds.has(key)) continue;
    const sig = songDeduplicationSignature(t);
    if (seenSigs.has(sig)) continue;
    if (!isCleanRadioCandidate(t, dummySeed, { mode: "auto", allowSameCanonicalAsSeed: true })) {
      continue;
    }
    seenIds.add(key);
    seenSigs.add(sig);
    out.push(t);
    if (out.length >= limit) break;
  }
  return out;
}

export function buildLocalDailyMixes(
  allTracks: readonly TimeTrack[],
  history: readonly ListeningMemory[],
  tasteProfile: TasteProfile
): DailyMoodMix[] {
  const dateKey = currentDailySeedKey();
  const topHistoryArtists = new Set(
    history.slice(0, 25).map((m) => normalizeToken(primaryArtistName(m.track.artist))).filter(Boolean)
  );
  const topTasteArtists = new Set(
    tasteProfile.artists.map((a) => normalizeToken(a)).filter(Boolean)
  );

  const uniqueTracks = dedupePool([...history.map((m) => m.track), ...allTracks], 220);

  return MIX_DEFINITIONS.map((def) => {
    const scored = [...uniqueTracks]
      .map((t) => {
        const hay = `${t.title} ${t.artist} ${t.album} ${t.genre}`.toLowerCase();
        const artistNorm = normalizeToken(primaryArtistName(t.artist));
        let score = 0;
        if (def.keywords.test(hay)) score += 35;
        if (def.id === "rewind-weekly") {
          if (topHistoryArtists.has(artistNorm)) score += 28;
          if (topTasteArtists.has(artistNorm)) score += 32;
        }
        if (def.id === "workout-boost" && t.duration >= 130 && t.duration <= 235) score += 8;
        if (def.id === "late-night" && t.duration >= 190) score += 6;
        score += (deterministicScore(`${dateKey}:${def.id}`, t.videoId || t.id) % 100) / 5;
        return { track: t, score };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 14)
      .map((entry) => entry.track);

    return {
      id: def.id,
      title: def.title,
      subtitle: def.subtitle,
      moodLabel: def.moodLabel,
      accent: def.accent,
      cover: scored.find((t) => t.cover)?.cover || "",
      tracks: scored,
    };
  });
}

export async function loadOrBuildDailyMixes(
  allTracks: readonly TimeTrack[],
  history: readonly ListeningMemory[],
  tasteProfile: TasteProfile,
  forceRefresh = false
): Promise<DailyMoodMix[]> {
  const dateKey = currentDailySeedKey();
  const signature = `${tasteProfile.artists.slice(0, 3).join(",")}|${history.length}`;

  if (!forceRefresh) {
    const cached = readCachedDailyMixes(dateKey, signature);
    if (cached && cached.length === 4 && cached.every((m) => m.tracks.length >= 6)) {
      return cached;
    }
  }

  const localMixes = buildLocalDailyMixes(allTracks, history, tasteProfile);
  if (!isTauriEnvironment()) {
    return localMixes;
  }

  const seedArtists = [
    ...tasteProfile.artists.slice(0, 2),
    ...history
      .slice(0, 8)
      .map((m) => primaryArtistName(m.track.artist))
      .filter(Boolean),
  ];
  const weeklyQuery = seedArtists.length
    ? `${seedArtists.slice(0, 2).join(" ")} top hits songs`
    : MIX_DEFINITIONS[0].defaultQuery;

  const queries = MIX_DEFINITIONS.map((def, idx) =>
    idx === 0 ? weeklyQuery : `${def.defaultQuery} ${tasteProfile.genres[0] || ""}`.trim()
  );

  const fetched = await Promise.allSettled(
    queries.map((q, idx) => fetchGenreRadioTracks(q, MIX_DEFINITIONS[idx].title, 10))
  );

  const enriched = localMixes.map((mix, idx) => {
    const res = fetched[idx];
    const remote = res.status === "fulfilled" ? res.value : [];
    const combined = dedupePool([...remote, ...mix.tracks], 14);
    return {
      ...mix,
      cover: combined.find((t) => t.cover)?.cover || mix.cover,
      tracks: combined,
    };
  });

  writeCachedDailyMixes({ dateKey, signature, mixes: enriched });
  return enriched;
}
