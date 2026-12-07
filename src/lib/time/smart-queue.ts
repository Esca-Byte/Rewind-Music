import type { TimeTrack } from "./types";
import {
  fetchDeezerRelatedArtists,
  fetchGenreRadioTracks,
  fetchJioSaavnRecommendations,
  fetchYouTubeAutomix,
  isTauriEnvironment,
} from "@/lib/tauri-audio";

export type RepeatMode = "off" | "all" | "one";

export type SmartQueueModeId =
  | "auto"
  | "similar-artist"
  | "chill"
  | "energetic"
  | "late-night"
  | "focus"
  | "indie"
  | "pop"
  | "hip-hop"
  | "kpop"
  | "desi"
  | "throwback";

export interface SmartQueueModeOption {
  id: SmartQueueModeId;
  label: string;
  shortLabel: string;
  description: string;
  queries: string[];
  keywords: string[];
  allowSlowed?: boolean;
}

export const SMART_QUEUE_MODES: readonly SmartQueueModeOption[] = [
  {
    id: "auto",
    label: "Match Vibe",
    shortLabel: "Match Vibe",
    description: "Collaborative radio matching the current song & your taste",
    queries: [],
    keywords: [],
  },
  {
    id: "similar-artist",
    label: "Artist Radio",
    shortLabel: "Artist",
    description: "More from this artist, collaborators & scene peers",
    queries: [],
    keywords: [],
  },
  {
    id: "chill",
    label: "Chill & Lo-Fi",
    shortLabel: "Chill",
    description: "Warm acoustic, lo-fi beats & laid-back grooves",
    queries: ["chill indie lofi acoustic songs", "soft chill vibes music", "aesthetic lofi chill songs"],
    keywords: ["chill", "lofi", "lo-fi", "acoustic", "ambient", "soft", "calm", "mellow", "warm", "unplugged", "indie"],
    allowSlowed: true,
  },
  {
    id: "energetic",
    label: "High Energy",
    shortLabel: "Energy",
    description: "Upbeat bangers, dance floor & workout momentum",
    queries: ["upbeat energetic pop dance hits", "high energy party workout songs", "viral dance bangers"],
    keywords: ["dance", "party", "energy", "workout", "gym", "edm", "phonk", "banger", "club", "upbeat", "hype", "pop"],
  },
  {
    id: "late-night",
    label: "Late Night",
    shortLabel: "Late Night",
    description: "Nocturnal R&B, atmospheric synth & midnight drives",
    queries: ["late night drive rnb synth pop songs", "midnight moody chill rnb", "2am late night vibes music"],
    keywords: ["night", "midnight", "r&b", "rnb", "synth", "moody", "dark", "1 am", "2 am", "drive", "after hours", "soul"],
    allowSlowed: true,
  },
  {
    id: "focus",
    label: "Deep Focus",
    shortLabel: "Focus",
    description: "Ambient, cinematic, neo-classical & study flow",
    queries: ["deep focus ambient study music", "minimal piano cinematic chill beats", "lofi study beats"],
    keywords: ["focus", "study", "ambient", "piano", "classical", "minimal", "cinematic", "beats", "calm"],
  },
  {
    id: "indie",
    label: "Indie & Alt",
    shortLabel: "Indie",
    description: "Independent singer-songwriters & alternative cuts",
    queries: ["best indie pop alternative songs", "indian indie acoustic hits", "modern indie rock essentials"],
    keywords: ["indie", "alternative", "alt", "bedroom", "folk", "singer", "dream pop", "shoegaze"],
  },
  {
    id: "pop",
    label: "Pop Hits",
    shortLabel: "Pop",
    description: "Chart-topping global pop & modern anthems",
    queries: ["global top pop hits songs", "modern pop essentials", "viral pop anthems"],
    keywords: ["pop", "chart", "viral", "hits", "top", "mainstream", "synthpop"],
  },
  {
    id: "hip-hop",
    label: "Hip-Hop & Rap",
    shortLabel: "Hip-Hop",
    description: "Modern rap, melodic trap & desi hip-hop flows",
    queries: ["modern hip hop rap hits", "melodic rap trap essentials", "desi hip hop top tracks"],
    keywords: ["hip hop", "hip-hop", "rap", "trap", "drill", "bars", "dhh", "r&b"],
  },
  {
    id: "kpop",
    label: "K-Pop",
    shortLabel: "K-Pop",
    description: "Seoul chart hits, idol anthems & K-R&B",
    queries: ["kpop top hits songs", "korean pop trending songs", "k-pop essential tracks"],
    keywords: ["k-pop", "kpop", "korean", "seoul", "bts", "blackpink", "newjeans", "aespa", "stray kids", "twice", "seventeen", "treasure"],
  },
  {
    id: "desi",
    label: "Desi & Bollywood",
    shortLabel: "Desi",
    description: "Hindi romance, Punjabi pop & South Indian hits",
    queries: ["trending hindi bollywood romantic songs", "punjabi pop hits", "top indian songs"],
    keywords: ["bollywood", "hindi", "punjabi", "desi", "indian", "sufi", "tamil", "telugu", "arijit"],
  },
  {
    id: "throwback",
    label: "Throwback",
    shortLabel: "Throwback",
    description: "Timeless classics from the 80s, 90s & 2000s",
    queries: ["90s 2000s throwback classic hits", "80s retro classics songs", "nostalgic timeless hits"],
    keywords: ["retro", "classic", "throwback", "80s", "90s", "2000s", "oldies", "nostalgia", "vintage"],
  },
];

export function getSmartQueueMode(modeId: SmartQueueModeId): SmartQueueModeOption {
  return SMART_QUEUE_MODES.find((m) => m.id === modeId) ?? SMART_QUEUE_MODES[0];
}

// Curated micro-scenes adapted from Echoic's MusicRepository so Indie, Desi Hip-Hop,
// Punjabi, Sufi, K-Pop, and Global scenes stay pure and cohesive.
const MAINSTREAM_BOLLYWOOD_ARTISTS = new Set([
  "pritam", "tanishk bagchi", "vishal shekhar", "vishal-shekhar", "sachin jigar",
  "sachin-jigar", "mithoon", "arijit singh", "jubin nautiyal", "neha kakkar",
  "tony kakkar", "shreya ghoshal", "sunidhi chauhan", "sonu nigam", "udit narayan",
  "alka yagnik", "kumar sanu", "himesh reshammiya", "bappi lahiri", "amaal mallik",
  "meet bros", "jeet gannguli", "rochak kohli", "tulsi kumar", "palak muchhal",
  "asees kaur", "sachet tandon", "parampara tandon", "sachet-parampara",
  "vishal mishra", "javed-mohsin", "amitabh bhattacharya", "kumaar", "irshad kamil",
]);

const SCENE_POOLS: ReadonlyArray<{ id: string; triggerWords: string[]; artists: string[] }> = [
  {
    id: "indian-indie",
    triggerWords: ["indie", "talwinder", "haseen", "majboor", "khayaal", "wishes", "arz kiya"],
    artists: [
      "Talwiinder", "Aditya Rikhari", "Anuv Jain", "Mitraz", "Abdul Hannan",
      "Hasan Raheem", "Prateek Kuhad", "Kushagra", "Zaeden", "The Local Train",
      "Bayaan", "Kaifi Khalil", "AUR", "Lifafa", "When Chai Met Toast", "King",
      "Bharat Chauhan", "Taba Chake", "Osho Jain", "Ritviz", "Twin Strings",
    ],
  },
  {
    id: "desi-hip-hop",
    triggerWords: ["dhh", "krsna", "desi hip hop", "rap"],
    artists: [
      "Karan Aujla", "Shubh", "DIVINE", "KR$NA", "Seedhe Maut",
      "Talha Anjum", "Talhah Yunus", "Young Stunners", "Sidhu Moose Wala",
      "Raftaar", "Ikka", "Hanumankind", "Paradox", "MC Stan", "Karma",
    ],
  },
  {
    id: "punjabi-pop",
    triggerWords: ["punjabi"],
    artists: [
      "Diljit Dosanjh", "AP Dhillon", "Karan Aujla", "The PropheC", "Shubh",
      "Gurinder Gill", "Amrinder Gill", "Harrdy Sandhu", "Jass Manak",
      "Talwiinder", "Tegi Pannu", "Sukha", "Navaan Sandhu",
    ],
  },
  {
    id: "sufi-soul",
    triggerWords: ["sufi", "coke studio", "qawwali"],
    artists: [
      "Atif Aslam", "Ali Sethi", "Rahat Fateh Ali Khan", "Javed Ali",
      "Nusrat Fateh Ali Khan", "Mohit Chauhan", "Shafqat Amanat Ali",
      "Kailash Kher", "Amit Trivedi", "Papon", "Farhan Saeed", "Asim Azhar",
    ],
  },
  {
    id: "kpop",
    triggerWords: ["k-pop", "kpop", "seoul", "korean"],
    artists: [
      "NewJeans", "aespa", "IVE", "LE SSERAFIM", "SEVENTEEN",
      "Stray Kids", "BLACKPINK", "BTS", "TWICE", "TREASURE",
      "ENHYPEN", "ILLIT", "BABYMONSTER", "TXT", "EXO",
    ],
  },
  {
    id: "global-pop-rnb",
    triggerWords: ["r&b", "pop", "synthpop"],
    artists: [
      "The Weeknd", "Post Malone", "Drake", "Travis Scott", "SZA",
      "Dua Lipa", "Billie Eilish", "Bruno Mars", "Ariana Grande",
      "Frank Ocean", "Sabrina Carpenter", "Lana Del Rey", "Tame Impala",
    ],
  },
  {
    id: "bollywood-modern",
    triggerWords: ["bollywood", "hindi"],
    artists: [
      "Arijit Singh", "Vishal Mishra", "Sachin-Jigar", "Pritam",
      "Darshan Raval", "Jubin Nautiyal", "KK", "Atif Aslam", "Shreya Ghoshal", "Mithoon",
    ],
  },
];

const HARD_JUNK_KEYWORDS = [
  "karaoke", "ringtone", "8d audio", "mashup", "nonstop", "non-stop",
  "jukebox", "medley", "dialogue", "tribute to", "backing track",
  "dj remix", "workout mix", "party mix", "bollywood mix", "viral mix",
  "1 hour", "2 hours", "full album", "top 50", "top 100", "reaction",
  "piano tutorial", "guitar lesson", "how to play", "status video",
];

const UNWANTED_VARIANTS = ["slowed", "reverb", "sped up", "speed up", "nightcore", "8d"];

export function normalizeToken(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "")
    .trim();
}

export function canonicalSongTitle(rawTitle: string): string {
  const cleaned = rawTitle
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\b(official|music|video|audio|lyric|lyrics|mv|m\/v|hd|4k|full song|feat\.?.*|ft\.?.*)\b/gi, " ")
    .replace(/[|•·—–-].*$/, (segment) => {
      const lower = segment.toLowerCase();
      if (lower.includes("official") || lower.includes("lyric") || lower.includes("audio") || lower.includes("video")) {
        return " ";
      }
      return segment;
    });
  return normalizeToken(cleaned);
}

export function splitArtistCredits(rawArtist: string): string[] {
  return rawArtist
    .split(/[,&/]|\b(?:feat|ft|featuring|with|x)\b/i)
    .map((part) => part.replace(/\s*-\s*Topic$/i, "").trim())
    .filter((part) => part.length > 0 && !/^(unknown artist|various artists|youtube artist)$/i.test(part));
}

export function primaryArtistName(rawArtist: string): string {
  return splitArtistCredits(rawArtist)[0] || rawArtist.replace(/\s*-\s*Topic$/i, "").trim();
}

export function songDeduplicationSignature(track: Pick<TimeTrack, "title" | "artist">): string {
  const titleKey = canonicalSongTitle(track.title);
  const artistKey = normalizeToken(primaryArtistName(track.artist));
  return `${titleKey}|${artistKey}`;
}

export function isSeedFilmSoundtrack(seed: TimeTrack): boolean {
  const combined = `${seed.title} ${seed.artist} ${seed.album} ${seed.genre}`.toLowerCase();
  const credits = splitArtistCredits(seed.artist);
  const creditNorms = credits.map(normalizeToken);

  if (
    combined.includes("(from \"") ||
    combined.includes("[from \"") ||
    combined.includes("from \"") ||
    combined.includes("original motion picture") ||
    combined.includes("bollywood")
  ) {
    return true;
  }

  const nonFilmPools = SCENE_POOLS.filter((p) =>
    ["indian-indie", "desi-hip-hop", "punjabi-pop", "kpop", "global-pop-rnb"].includes(p.id)
  );
  const isKnownNonFilm = nonFilmPools.some((pool) =>
    pool.artists.some((artist) => {
      const norm = normalizeToken(artist);
      return norm.length > 0 && creditNorms.some((c) => c === norm || c.includes(norm) || norm.includes(c));
    })
  );
  if (isKnownNonFilm) return false;

  return credits.some((c) => MAINSTREAM_BOLLYWOOD_ARTISTS.has(c.toLowerCase()));
}

export function getCuratedScenePeers(seed: TimeTrack): string[] {
  const combined = `${seed.artist} ${seed.title} ${seed.album} ${seed.genre}`.toLowerCase();
  const primaryLower = primaryArtistName(seed.artist).toLowerCase();

  const matched = SCENE_POOLS.find(
    (pool) =>
      pool.artists.some((artist) => combined.includes(artist.toLowerCase())) ||
      pool.triggerWords.some((word) => combined.includes(word))
  );

  if (!matched) return [];

  return matched.artists
    .filter((peer) => {
      const pLower = peer.toLowerCase();
      return pLower !== primaryLower && !primaryLower.includes(pLower) && !pLower.includes(primaryLower);
    })
    .slice(0, 5);
}

export interface RadioFilterOptions {
  mode: SmartQueueModeId;
  allowSameCanonicalAsSeed?: boolean;
}

export function isCleanRadioCandidate(
  candidate: TimeTrack,
  seed: TimeTrack,
  options: RadioFilterOptions
): boolean {
  const candCanon = canonicalSongTitle(candidate.title);
  const seedCanon = canonicalSongTitle(seed.title);
  if (!candCanon) return false;
  if (!options.allowSameCanonicalAsSeed && candCanon === seedCanon) return false;

  // Reject tiny snippets (< 75s) and mega-compilations (> 12 min)
  if (candidate.duration > 0 && (candidate.duration < 75 || candidate.duration > 720)) {
    return false;
  }

  const lowerTitle = candidate.title.toLowerCase();
  const lowerAlbum = (candidate.album || "").toLowerCase();
  const lowerArtist = (candidate.artist || "").toLowerCase();
  const seedLower = seed.title.toLowerCase();

  if (HARD_JUNK_KEYWORDS.some((kw) => lowerTitle.includes(kw) || lowerAlbum.includes(kw))) {
    return false;
  }

  // Block instrumental unless focus mode or seed is instrumental
  if (
    options.mode !== "focus" &&
    !seedLower.includes("instrumental") &&
    lowerTitle.includes("instrumental")
  ) {
    return false;
  }

  const modeMeta = getSmartQueueMode(options.mode);
  const seedIsSlowedOrLofi =
    seedLower.includes("slowed") ||
    seedLower.includes("reverb") ||
    seedLower.includes("lofi") ||
    seedLower.includes("lo-fi");

  if (!seedIsSlowedOrLofi && !modeMeta.allowSlowed) {
    if (UNWANTED_VARIANTS.some((kw) => lowerTitle.includes(kw))) {
      return false;
    }
  }

  // Echoic's Strict Indie & Non-Film Vibe Separation Gate (only in auto / similar-artist / indie)
  if (
    (options.mode === "auto" || options.mode === "similar-artist" || options.mode === "indie") &&
    !isSeedFilmSoundtrack(seed)
  ) {
    const movieMarkers = [
      'from "', "from '", "(from ", "[from ",
      "original motion picture", "bollywood", "film version",
    ];
    if (movieMarkers.some((m) => lowerTitle.includes(m) || lowerAlbum.includes(m))) {
      return false;
    }

    const seedNorms = splitArtistCredits(seed.artist).map(normalizeToken);
    const candParts = splitArtistCredits(lowerArtist);
    const hasUninvitedBollywood = candParts.some((part) => {
      const pNorm = normalizeToken(part);
      const isOwn = seedNorms.some((s) => s === pNorm || s.includes(pNorm) || pNorm.includes(s));
      return !isOwn && MAINSTREAM_BOLLYWOOD_ARTISTS.has(part.toLowerCase());
    });
    if (hasUninvitedBollywood) return false;
  }

  return true;
}

export function trackMatchesSmartMode(track: TimeTrack, modeId: SmartQueueModeId): boolean {
  if (modeId === "auto" || modeId === "similar-artist") return true;
  if (modeId === "throwback") {
    if (track.year !== null && track.year > 0 && track.year <= 2012) return true;
  }
  const mode = getSmartQueueMode(modeId);
  const haystack = `${track.title} ${track.artist} ${track.album} ${track.genre}`.toLowerCase();
  if (mode.keywords.some((kw) => haystack.includes(kw))) return true;

  if (modeId === "kpop") {
    const pool = SCENE_POOLS.find((p) => p.id === "kpop");
    if (pool?.artists.some((a) => haystack.includes(a.toLowerCase()))) return true;
  }
  if (modeId === "indie") {
    const pool = SCENE_POOLS.find((p) => p.id === "indian-indie");
    if (pool?.artists.some((a) => haystack.includes(a.toLowerCase()))) return true;
  }
  if (modeId === "desi") {
    const desiPools = SCENE_POOLS.filter((p) =>
      ["bollywood-modern", "punjabi-pop", "sufi-soul"].includes(p.id)
    );
    if (desiPools.some((p) => p.artists.some((a) => haystack.includes(a.toLowerCase())))) return true;
  }
  return false;
}

export function scoreLocalSmartCandidate(
  candidate: TimeTrack,
  seed: TimeTrack,
  mode: SmartQueueModeId,
  tasteGenres: readonly string[] = [],
  tasteArtists: readonly string[] = []
): number {
  let score = 0;
  const seedGenre = (seed.genre || "").trim().toLowerCase();
  const candGenre = (candidate.genre || "").trim().toLowerCase();
  const seedArtist = normalizeToken(primaryArtistName(seed.artist));
  const candArtist = normalizeToken(primaryArtistName(candidate.artist));

  if (mode === "similar-artist") {
    if (seedArtist && seedArtist === candArtist) score += 10;
    const peers = getCuratedScenePeers(seed).map(normalizeToken);
    if (candArtist && peers.some((p) => p === candArtist || candArtist.includes(p))) score += 6;
  } else if (mode !== "auto") {
    if (trackMatchesSmartMode(candidate, mode)) score += 9;
  }

  if (seedGenre && candGenre && seedGenre === candGenre && seedGenre !== "search discovery" && seedGenre !== "smart radio") {
    score += 4;
  }

  if (seed.year !== null && candidate.year !== null) {
    if (Math.floor(seed.year / 10) === Math.floor(candidate.year / 10)) {
      score += 2.5;
      score += (10 - Math.min(Math.abs(seed.year - candidate.year), 10)) / 10;
    }
  }

  if (seedArtist && candArtist && seedArtist === candArtist) {
    score += mode === "auto" ? 2.5 : 1.5;
  }

  const peerNorms = getCuratedScenePeers(seed).map(normalizeToken);
  if (candArtist && peerNorms.some((p) => p === candArtist)) {
    score += 3.5;
  }

  if (tasteGenres.some((g) => g.toLowerCase() === candGenre)) score += 1.5;
  if (tasteArtists.some((a) => normalizeToken(a) === candArtist)) score += 1.5;

  // Slight organic jitter so repeated waves stay fresh
  score += Math.random() * 0.65;

  return score;
}

/**
 * Prevents the same artist from monopolizing consecutive slots in the queue.
 */
function paceArtists(tracks: TimeTrack[], maxConsecutive = 2): TimeTrack[] {
  const remaining = [...tracks];
  const paced: TimeTrack[] = [];
  let lastArtist = "";
  let streak = 0;

  while (remaining.length > 0) {
    let pickIndex = 0;
    if (streak >= maxConsecutive) {
      const altIndex = remaining.findIndex(
        (t) => normalizeToken(primaryArtistName(t.artist)) !== lastArtist
      );
      if (altIndex >= 0) pickIndex = altIndex;
    }
    const [picked] = remaining.splice(pickIndex, 1);
    const artistKey = normalizeToken(primaryArtistName(picked.artist));
    if (artistKey && artistKey === lastArtist) {
      streak += 1;
    } else {
      lastArtist = artistKey;
      streak = 1;
    }
    paced.push(picked);
  }

  return paced;
}

function dedupeTracks(
  candidates: readonly TimeTrack[],
  excludeIds: ReadonlySet<string>,
  excludeSignatures: ReadonlySet<string>,
  seed: TimeTrack,
  mode: SmartQueueModeId
): TimeTrack[] {
  const seenIds = new Set<string>(excludeIds);
  const seenSigs = new Set<string>(excludeSignatures);
  seenSigs.add(songDeduplicationSignature(seed));
  if (seed.id) seenIds.add(seed.id);
  if (seed.videoId) seenIds.add(seed.videoId);

  const output: TimeTrack[] = [];
  for (const track of candidates) {
    if (!track.videoId && !track.filePath) continue;
    if (seenIds.has(track.id) || (track.videoId && seenIds.has(track.videoId))) continue;
    const sig = songDeduplicationSignature(track);
    if (seenSigs.has(sig)) continue;
    if (!isCleanRadioCandidate(track, seed, { mode })) continue;

    output.push(track);
    seenIds.add(track.id);
    if (track.videoId) seenIds.add(track.videoId);
    seenSigs.add(sig);
  }
  return output;
}

export interface GenerateSmartQueueParams {
  seedTrack: TimeTrack;
  evolvingSeeds?: TimeTrack[];
  mode: SmartQueueModeId;
  localPool: readonly TimeTrack[];
  excludeIds: ReadonlySet<string>;
  excludeSignatures: ReadonlySet<string>;
  tasteGenres?: readonly string[];
  tasteArtists?: readonly string[];
  offlineOnly?: boolean;
  limit?: number;
}

function filterVerifiedArtistSongs(tracks: readonly TimeTrack[], targetArtist: string): TimeTrack[] {
  const targetNorm = normalizeToken(targetArtist);
  if (!targetNorm) return [...tracks];
  const targetWords = targetNorm.split(" ").filter((w) => w.length >= 3);
  const verified = tracks.filter((track) => {
    const candNorm = normalizeToken(track.artist);
    if (candNorm.includes(targetNorm) || targetNorm.includes(candNorm)) return true;
    return targetWords.some((word) => candNorm.includes(word));
  });
  return verified.length >= 2 ? verified : [...tracks];
}

/**
 * Dynamically discovers real peer artists from:
 * 1. Live Deezer `/artist/{id}/related` graph
 * 2. Collaborative Song-to-Song radio graph (YouTube RDAMVM + JioSaavn reco)
 * 3. Curated micro-scene peers
 */
function discoverDynamicPeerArtists(
  seed: TimeTrack,
  collaborativeRadioSongs: readonly TimeTrack[],
  deezerRelatedNames: readonly string[],
  curatedPeers: readonly string[]
): string[] {
  const ownNorms = new Set(splitArtistCredits(seed.artist).map(normalizeToken).filter(Boolean));
  const seen = new Set<string>();
  const peers: string[] = [];

  const tryAdd = (rawName: string) => {
    const clean = primaryArtistName(rawName);
    const norm = normalizeToken(clean);
    if (!norm || norm.length < 2) return;
    if (/^(unknown artist|various artists|youtube artist)$/i.test(clean)) return;
    if (Array.from(ownNorms).some((own) => own === norm || own.includes(norm) || norm.includes(own))) return;
    if (seen.has(norm)) return;
    seen.add(norm);
    peers.push(clean);
  };

  deezerRelatedNames.slice(0, 4).forEach(tryAdd);
  collaborativeRadioSongs.slice(0, 12).forEach((song) => tryAdd(song.artist));
  curatedPeers.forEach(tryAdd);

  return peers.slice(0, 6);
}

/**
 * Echoic-inspired 4-Stage Hybrid Smart Queue & Endless Radio Builder:
 * - Stage 1: Parallel fetch of YouTube Music RDAMVM Automix (primary + evolving secondary seed),
 *   JioSaavn collaborative song radio (`reco.getreco`), Same/Co-Artist catalogs, and Deezer's live related-artist graph.
 * - Stage 2: Dynamic peer artist discovery & strict artist-credit verification (`filterVerifiedArtistSongs`).
 * - Stage 3: Priority ordering ([Song-to-Song Radio + Same-Artist Hit] lead, then [Radio, Peer Hit, Same/Co-Artist, Radio]).
 * - Stage 4: Deep-session Music Taste expansion (Wave 3+ after 24+ session exclusions) + offline local scoring fallback.
 */
export async function generateSmartQueueTracks(
  params: GenerateSmartQueueParams
): Promise<TimeTrack[]> {
  const {
    seedTrack,
    evolvingSeeds = [],
    mode,
    localPool,
    excludeIds,
    excludeSignatures,
    tasteGenres = [],
    tasteArtists = [],
    offlineOnly = false,
    limit = 12,
  } = params;

  const modeMeta = getSmartQueueMode(mode);
  const credits = splitArtistCredits(seedTrack.artist);
  const primaryArtist = credits[0] || primaryArtistName(seedTrack.artist);
  const coArtist = credits[1] || "";
  const curatedPeers = getCuratedScenePeers(seedTrack);
  const canUseRemote = !offlineOnly && isTauriEnvironment();
  const isValidArtist = Boolean(
    primaryArtist && !/^(unknown artist|various artists|youtube artist)$/i.test(primaryArtist)
  );

  let songRadioPool: TimeTrack[] = [];
  let sameArtistPool: TimeTrack[] = [];
  let peerArtistPool: TimeTrack[] = [];

  if (canUseRemote) {
    const isYtId = Boolean(
      seedTrack.videoId &&
      seedTrack.videoId.length === 11 &&
      !seedTrack.videoId.startsWith("local-") &&
      !seedTrack.videoId.startsWith("saavn_")
    );

    if (mode === "auto" || mode === "similar-artist") {
      const secondarySeed = evolvingSeeds.find(
        (t) =>
          t.videoId &&
          t.videoId.length === 11 &&
          !t.videoId.startsWith("saavn_") &&
          t.videoId !== seedTrack.videoId &&
          songDeduplicationSignature(t) !== songDeduplicationSignature(seedTrack)
      );

      // Stage 1: Parallel Graph Fetch (Automix + JioSaavn Reco + Primary/Co-Artist + Deezer Related Graph + Evolving Seed)
      const [
        ytAutomixRes,
        evolvingAutomixRes,
        saavnRecoRes,
        primaryCatalogRes,
        coCatalogRes,
        deezerRelatedRes,
      ] = await Promise.allSettled([
        isYtId ? fetchYouTubeAutomix(seedTrack.videoId) : Promise.resolve([]),
        mode === "auto" && secondarySeed ? fetchYouTubeAutomix(secondarySeed.videoId) : Promise.resolve([]),
        fetchJioSaavnRecommendations(seedTrack.title, primaryArtist || seedTrack.artist, 12),
        isValidArtist
          ? fetchGenreRadioTracks(`${primaryArtist} top songs`, seedTrack.genre || "Artist Radio", 10)
          : Promise.resolve([]),
        coArtist
          ? fetchGenreRadioTracks(`${coArtist} top songs`, seedTrack.genre || "Artist Radio", 6)
          : Promise.resolve([]),
        isValidArtist ? fetchDeezerRelatedArtists(primaryArtist) : Promise.resolve([]),
      ]);

      const ytAutomix = ytAutomixRes.status === "fulfilled" ? ytAutomixRes.value : [];
      const evolvingAutomix = evolvingAutomixRes.status === "fulfilled" ? evolvingAutomixRes.value : [];
      const saavnReco = saavnRecoRes.status === "fulfilled" ? saavnRecoRes.value : [];
      const primaryRaw = primaryCatalogRes.status === "fulfilled" ? primaryCatalogRes.value : [];
      const coRaw = coCatalogRes.status === "fulfilled" ? coCatalogRes.value : [];
      const deezerRelated =
        deezerRelatedRes.status === "fulfilled" ? deezerRelatedRes.value.map((r) => r.name) : [];

      // Interleave YouTube RDAMVM Automix and JioSaavn Song Radio for collaborative Song-to-Song matches
      const ytCombined = [...ytAutomix, ...evolvingAutomix];
      const maxRadioLen = Math.max(ytCombined.length, saavnReco.length);
      const mergedRadio: TimeTrack[] = [];
      for (let i = 0; i < maxRadioLen; i += 1) {
        if (i < ytCombined.length) mergedRadio.push(ytCombined[i]);
        if (i < saavnReco.length) mergedRadio.push(saavnReco[i]);
      }
      songRadioPool = dedupeTracks(mergedRadio, excludeIds, excludeSignatures, seedTrack, mode);

      // Verify artist credits on same-artist and co-artist hits
      const verifiedPrimary = isValidArtist
        ? filterVerifiedArtistSongs(primaryRaw, primaryArtist).slice(0, mode === "similar-artist" ? 8 : 5)
        : [];
      const verifiedCo = coArtist ? filterVerifiedArtistSongs(coRaw, coArtist).slice(0, 3) : [];
      sameArtistPool = dedupeTracks(
        [...verifiedPrimary, ...verifiedCo],
        excludeIds,
        excludeSignatures,
        seedTrack,
        mode
      );

      // Stage 2: Dynamic Peer Discovery from Deezer related graph + live collaborative radio
      const dynamicPeers = discoverDynamicPeerArtists(
        seedTrack,
        songRadioPool,
        deezerRelated,
        curatedPeers
      );
      const peerFetchCount = songRadioPool.length + sameArtistPool.length < 10 ? 3 : 2;
      if (dynamicPeers.length > 0) {
        const pickedPeers = dynamicPeers.slice(0, peerFetchCount);
        const peerSettled = await Promise.allSettled(
          pickedPeers.map(async (peerName) => {
            const raw = await fetchGenreRadioTracks(`${peerName} top songs`, seedTrack.genre || "Smart Radio", 6);
            return filterVerifiedArtistSongs(raw, peerName).slice(0, 4);
          })
        );
        const rawPeers = peerSettled.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
        peerArtistPool = dedupeTracks(rawPeers, excludeIds, excludeSignatures, seedTrack, mode);
      }

      // Stage 4: Deep-Session Music Taste Expansion (Wave 3+ or thin niche seed)
      if (
        songRadioPool.length + sameArtistPool.length + peerArtistPool.length < 8 ||
        excludeIds.size >= 24
      ) {
        const expansionQueries: string[] = [];
        if (tasteArtists.length > 0) {
          const pick = tasteArtists[Math.floor(Math.random() * tasteArtists.length)];
          expansionQueries.push(`${pick} top songs`);
        }
        if (tasteGenres.length > 0) {
          const gPick = tasteGenres[Math.floor(Math.random() * tasteGenres.length)];
          expansionQueries.push(`${gPick} hits`);
        }
        if (expansionQueries.length === 0 && isValidArtist) {
          expansionQueries.push(`${primaryArtist} radio mix songs`);
        }
        if (expansionQueries.length > 0) {
          const expSettled = await Promise.allSettled(
            expansionQueries.slice(0, 2).map((q) => fetchGenreRadioTracks(q, "Taste Discovery", 8))
          );
          const expTracks = expSettled.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
          peerArtistPool = [
            ...peerArtistPool,
            ...dedupeTracks(expTracks, excludeIds, excludeSignatures, seedTrack, mode),
          ];
        }
      }
    } else {
      // Genre / Mood Smart Queue Mode
      const queries = modeMeta.queries;
      const pickedQuery = queries[Math.floor(Math.random() * queries.length)] || `${modeMeta.label} songs`;
      const altQuery =
        queries.length > 1
          ? queries[(queries.indexOf(pickedQuery) + 1) % queries.length]
          : `${modeMeta.label} essentials`;

      const settled = await Promise.allSettled([
        fetchGenreRadioTracks(pickedQuery, modeMeta.label, 14),
        fetchGenreRadioTracks(altQuery, modeMeta.label, 10),
      ]);
      const primaryGenre = settled[0].status === "fulfilled" ? settled[0].value : [];
      const secondaryGenre = settled[1].status === "fulfilled" ? settled[1].value : [];
      songRadioPool = dedupeTracks(primaryGenre, excludeIds, excludeSignatures, seedTrack, mode);
      peerArtistPool = dedupeTracks(secondaryGenre, excludeIds, excludeSignatures, seedTrack, mode);
    }
  }

  // Local pool scoring (instant fallback for offline, web preview, and enrichment)
  const localCandidates = localPool
    .filter((track) => !offlineOnly || Boolean(track.filePath))
    .map((track) => ({
      track,
      score: scoreLocalSmartCandidate(track, seedTrack, mode, tasteGenres, tasteArtists),
    }))
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.track);

  const cleanLocal = dedupeTracks(localCandidates, excludeIds, excludeSignatures, seedTrack, mode);

  // Stage 3: Echoic Priority Ordering
  // Lead with [Song-to-Song Radio, Same-Artist Hit] x2, then blend [Radio, Peer Hit, Same-Artist, Radio]
  const interleaved: TimeTrack[] = [];
  let rIdx = 0;
  let aIdx = 0;
  let pIdx = 0;
  let lIdx = 0;

  for (let lead = 0; lead < 2; lead += 1) {
    if (rIdx < songRadioPool.length) interleaved.push(songRadioPool[rIdx++]);
    if (aIdx < sameArtistPool.length) interleaved.push(sameArtistPool[aIdx++]);
  }

  while (
    interleaved.length < limit * 2 &&
    (rIdx < songRadioPool.length ||
      aIdx < sameArtistPool.length ||
      pIdx < peerArtistPool.length ||
      (songRadioPool.length < 5 && lIdx < cleanLocal.length))
  ) {
    if (rIdx < songRadioPool.length) interleaved.push(songRadioPool[rIdx++]);
    if (pIdx < peerArtistPool.length) interleaved.push(peerArtistPool[pIdx++]);
    if (aIdx < sameArtistPool.length) interleaved.push(sameArtistPool[aIdx++]);
    if (rIdx < songRadioPool.length) interleaved.push(songRadioPool[rIdx++]);
    if (songRadioPool.length < 5 && lIdx < cleanLocal.length) interleaved.push(cleanLocal[lIdx++]);
  }

  // Append remaining local fallback if remote didn't fill enough
  while (interleaved.length < limit * 2 && lIdx < cleanLocal.length) {
    interleaved.push(cleanLocal[lIdx++]);
  }

  // Final strict dedupe across merged streams
  let finalUnique = dedupeTracks(interleaved, excludeIds, excludeSignatures, seedTrack, mode);

  // Never-end safety net: if strict filtering/exclusions left 0 tracks, fall back to
  // any clean remote/local candidate other than the seed track itself so playback never stops.
  if (finalUnique.length === 0) {
    const fallbackPool = [...songRadioPool, ...sameArtistPool, ...peerArtistPool, ...localCandidates];
    const seedKey = seedTrack.videoId || seedTrack.id;
    const seenFallback = new Set<string>([seedTrack.id, seedTrack.videoId, seedKey].filter(Boolean));
    finalUnique = fallbackPool.filter((track) => {
      const key = track.videoId || track.id;
      if (!key || seenFallback.has(key) || seenFallback.has(track.id)) return false;
      seenFallback.add(key);
      if (track.id) seenFallback.add(track.id);
      return true;
    });
  }

  const paced = paceArtists(finalUnique, mode === "similar-artist" ? 3 : 2);

  return paced.slice(0, limit);
}
