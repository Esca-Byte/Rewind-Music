import type { ListeningStatsSnapshot } from "@/components/time/use-listening-stats";
import type { TimeTrack } from "@/lib/time/types";

export type WrappedPeriod = "month" | "year" | "all";

export interface WrappedSummary {
  periodLabel: string;
  totalMinutes: number;
  playSessions: number;
  topArtist: { name: string; plays: number; cover: string } | null;
  topArtists: Array<{ name: string; plays: number }>;
  topGenres: Array<{ name: string; plays: number }>;
  topTracks: Array<{ title: string; artist: string; cover: string; plays: number }>;
  vibeTitle: string;
  vibeTagline: string;
}

function rankMap(map: Record<string, number>, limit: number): Array<{ name: string; plays: number }> {
  return Object.entries(map)
    .filter(([k, v]) => Boolean(k.trim()) && v > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([name, plays]) => ({ name, plays }));
}

function deriveVibe(topGenre: string, minutes: number): { title: string; tagline: string } {
  const g = topGenre.toLowerCase();
  if (/lofi|chill|indie|acoustic/.test(g)) {
    return { title: "The Quiet Curator", tagline: "Steady focus sessions and late-afternoon acoustics." };
  }
  if (/hip|rap|phonk|punjabi/.test(g)) {
    return { title: "The Tempo Driver", tagline: "High-energy basslines and zero-skip momentum." };
  }
  if (/r&b|soul|sufi/.test(g)) {
    return { title: "The Night Listener", tagline: "Rich melodies brewed for after-hours playback." };
  }
  if (minutes >= 600) {
    return { title: "Always In Motion", tagline: "Your soundtrack never sits still." };
  }
  return { title: "Genre Explorer", tagline: "Curious ears sampling across moods and eras." };
}

export function buildWrappedSummary(
  stats: ListeningStatsSnapshot,
  period: WrappedPeriod,
  allTracks: readonly TimeTrack[],
  artistPortraits: Record<string, string> = {}
): WrappedSummary {
  const now = new Date();
  const currentYear = String(now.getFullYear());
  const currentMonth = `${currentYear}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const months = stats.months || {};

  let seconds = 0;
  let plays = 0;
  const artistsAcc: Record<string, number> = {};
  const genresAcc: Record<string, number> = {};
  const tracksAcc: Record<string, number> = {};
  let periodLabel = "All-Time Rewind";

  const addBucket = (bucket: {
    seconds: number;
    plays: number;
    artists: Record<string, number>;
    genres: Record<string, number>;
    tracks: Record<string, number>;
  }) => {
    seconds += Number(bucket.seconds) || 0;
    plays += Number(bucket.plays) || 0;
    for (const [k, v] of Object.entries(bucket.artists || {})) {
      artistsAcc[k] = (artistsAcc[k] || 0) + (Number(v) || 0);
    }
    for (const [k, v] of Object.entries(bucket.genres || {})) {
      genresAcc[k] = (genresAcc[k] || 0) + (Number(v) || 0);
    }
    for (const [k, v] of Object.entries(bucket.tracks || {})) {
      tracksAcc[k] = (tracksAcc[k] || 0) + (Number(v) || 0);
    }
  };

  if (period === "month") {
    const monthName = now.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    periodLabel = monthName;
    if (months[currentMonth]) {
      addBucket(months[currentMonth]);
    }
  } else if (period === "year") {
    periodLabel = `${currentYear} Rewind`;
    const matchingKeys = Object.keys(months).filter((k) => k.startsWith(`${currentYear}-`));
    if (matchingKeys.length > 0) {
      matchingKeys.forEach((k) => addBucket(months[k]));
    } else {
      addBucket({
        seconds: stats.totalSeconds,
        plays: stats.playCount,
        artists: stats.artists,
        genres: stats.genres,
        tracks: stats.tracks,
      });
    }
  } else {
    addBucket({
      seconds: stats.totalSeconds,
      plays: stats.playCount,
      artists: stats.artists,
      genres: stats.genres,
      tracks: stats.tracks,
    });
  }

  const topArtists = rankMap(artistsAcc, 5);
  const topGenres = rankMap(genresAcc, 5);
  const trackMap = new Map<string, TimeTrack>();
  for (const t of allTracks) {
    if (t.videoId && !trackMap.has(t.videoId)) trackMap.set(t.videoId, t);
    if (t.id && !trackMap.has(t.id)) trackMap.set(t.id, t);
  }

  const topTracks = rankMap(tracksAcc, 5).map(({ name, plays: count }) => {
    const matched = trackMap.get(name);
    return {
      title: matched?.title || name,
      artist: matched?.artist || "Saved Track",
      cover: matched?.cover || (matched?.videoId ? `https://i.ytimg.com/vi/${matched.videoId}/hqdefault.jpg` : ""),
      plays: count,
    };
  });

  const topArtistEntry = topArtists[0]
    ? {
        name: topArtists[0].name,
        plays: topArtists[0].plays,
        cover:
          artistPortraits[topArtists[0].name.trim().toLowerCase()] ||
          allTracks.find((t) => t.artist.toLowerCase().includes(topArtists[0].name.toLowerCase()))?.cover ||
          "",
      }
    : null;

  const vibe = deriveVibe(topGenres[0]?.name || "", Math.round(seconds / 60));

  return {
    periodLabel,
    totalMinutes: Math.max(0, Math.round(seconds / 60)),
    playSessions: plays,
    topArtist: topArtistEntry,
    topArtists,
    topGenres,
    topTracks,
    vibeTitle: vibe.title,
    vibeTagline: vibe.tagline,
  };
}

export async function renderWrappedSummaryCanvas(summary: WrappedSummary): Promise<HTMLCanvasElement> {
  const width = 1080;
  const height = 1350;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable.");

  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, "#05140f");
  grad.addColorStop(0.55, "#0d2920");
  grad.addColorStop(1, "#0b111c");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  const glow = ctx.createRadialGradient(840, 220, 40, 840, 220, 560);
  glow.addColorStop(0, "rgba(92, 232, 188, 0.28)");
  glow.addColorStop(1, "transparent");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  const padX = 88;
  ctx.fillStyle = "#5ce8bc";
  ctx.font = "800 28px Manrope, system-ui, sans-serif";
  ctx.fillText("REWIND WRAPPED", padX, 118);

  ctx.fillStyle = "#f8fafc";
  ctx.font = "800 62px Manrope, system-ui, sans-serif";
  ctx.fillText(summary.periodLabel, padX, 198);

  ctx.fillStyle = "#94a3b8";
  ctx.font = "600 28px Manrope, system-ui, sans-serif";
  ctx.fillText(`${summary.totalMinutes.toLocaleString()} minutes listened · ${summary.playSessions} plays`, padX, 250);

  // Top Artist Box
  ctx.beginPath();
  ctx.roundRect(padX, 306, width - padX * 2, 210, 32);
  ctx.fillStyle = "rgba(255, 255, 255, 0.06)";
  ctx.fill();
  ctx.strokeStyle = "rgba(92, 232, 188, 0.26)";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = "#5ce8bc";
  ctx.font = "700 22px Manrope, system-ui, sans-serif";
  ctx.fillText("#1 ARTIST", padX + 36, 360);

  ctx.fillStyle = "#f8fafc";
  ctx.font = "800 46px Manrope, system-ui, sans-serif";
  ctx.fillText((summary.topArtist?.name || "Start Listening").slice(0, 28), padX + 36, 422);

  ctx.fillStyle = "#cbd5e1";
  ctx.font = "600 24px Manrope, system-ui, sans-serif";
  ctx.fillText(
    summary.topArtist ? `${summary.topArtist.plays} plays` : "Play tracks to unlock stats",
    padX + 36,
    468
  );

  // Top Artists List & Top Genres
  ctx.fillStyle = "#5ce8bc";
  ctx.font = "700 22px Manrope, system-ui, sans-serif";
  ctx.fillText("TOP ARTISTS", padX, 588);

  summary.topArtists.slice(0, 5).forEach((item, idx) => {
    const y = 642 + idx * 54;
    ctx.fillStyle = "#64748b";
    ctx.font = "700 24px monospace";
    ctx.fillText(`0${idx + 1}`, padX, y);
    ctx.fillStyle = "#f8fafc";
    ctx.font = "700 28px Manrope, system-ui, sans-serif";
    ctx.fillText(item.name.slice(0, 28), padX + 54, y);
  });

  ctx.fillStyle = "#5ce8bc";
  ctx.font = "700 22px Manrope, system-ui, sans-serif";
  ctx.fillText("LISTENING PERSONALITY", padX, 976);

  ctx.beginPath();
  ctx.roundRect(padX, 1004, width - padX * 2, 196, 28);
  ctx.fillStyle = "rgba(92, 232, 188, 0.12)";
  ctx.fill();
  ctx.fillStyle = "#f8fafc";
  ctx.font = "800 40px Manrope, system-ui, sans-serif";
  ctx.fillText(summary.vibeTitle, padX + 36, 1080);
  ctx.fillStyle = "#cbd5e1";
  ctx.font = "500 25px Manrope, system-ui, sans-serif";
  ctx.fillText(summary.vibeTagline.slice(0, 56), padX + 36, 1136);

  ctx.fillStyle = "#8da99c";
  ctx.font = "700 24px Manrope, system-ui, sans-serif";
  ctx.fillText("rewind. · Personal Music Recap", padX, 1280);

  return canvas;
}
