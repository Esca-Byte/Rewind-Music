const COLOR_CACHE_KEY = "rewind_dynamic_album_colors_v1";
const memoryAccentCache = new Map<string, string>();

function readSessionColor(url: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(COLOR_CACHE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, string>;
    return map[url] || null;
  } catch {
    return null;
  }
}

function writeSessionColor(url: string, hex: string): void {
  if (typeof window === "undefined") return;
  try {
    const raw = window.sessionStorage.getItem(COLOR_CACHE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    const entries = Object.entries({ ...map, [url]: hex }).slice(-60);
    window.sessionStorage.setItem(COLOR_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    /* optional */
  }
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      default:
        h = (r - g) / d + 4;
        break;
    }
    h /= 6;
  }
  return [h * 360, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(1, s));
  const lig = Math.max(0, Math.min(1, l));
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lig - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  const toHex = (n: number) => Math.round((n + m) * 255).toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Computes a deterministic vibrant fallback hex when cross-origin pixel sampling
 * isn't permitted by a CDN host, keeping the dynamic player glow lively cleanly.
 */
function deterministicTintFromUrl(seed: string, isDark: boolean): string {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hue = (hash >>> 0) % 360;
  return hslToHex(hue, 0.72, isDark ? 0.62 : 0.42);
}

/**
 * Tunes extracted RGB accent so text & UI controls remain WCAG legible on either
 * dark studio surfaces or light parchment themes.
 */
export function tuneAccentForTheme(hex: string, isDark: boolean): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return isDark ? "#5ce8bc" : "#0f766e";
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const [h, s] = rgbToHsl(r, g, b);
  const tunedSat = Math.max(0.55, Math.min(0.88, s < 0.2 ? 0.68 : s));
  const tunedLig = isDark ? 0.63 : 0.4;
  return hslToHex(h, tunedSat, tunedLig);
}

/**
 * Extracts a vivid dominant accent hex color from an album cover image using an offscreen
 * 48x48 canvas, caching results per cover URL.
 */
export async function extractAlbumAccentHex(
  coverUrl: string | undefined,
  isDark: boolean
): Promise<string | null> {
  if (!coverUrl || typeof window === "undefined") return null;
  const cached = memoryAccentCache.get(coverUrl) || readSessionColor(coverUrl);
  if (cached) return tuneAccentForTheme(cached, isDark);

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    let settled = false;

    const finish = (rawHex: string | null) => {
      if (settled) return;
      settled = true;
      if (rawHex) {
        memoryAccentCache.set(coverUrl, rawHex);
        writeSessionColor(coverUrl, rawHex);
        resolve(tuneAccentForTheme(rawHex, isDark));
      } else {
        resolve(deterministicTintFromUrl(coverUrl, isDark));
      }
    };

    const timeout = window.setTimeout(() => finish(null), 2200);

    img.onload = () => {
      window.clearTimeout(timeout);
      try {
        const size = 48;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) {
          finish(null);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;

        let bestHueBucket = -1;
        let bestWeight = 0;
        const buckets = Array.from({ length: 36 }, () => ({ r: 0, g: 0, b: 0, w: 0 }));

        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          if (a < 180) continue;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const [h, s, l] = rgbToHsl(r, g, b);
          // Favor rich mid-tone vibrant hues over near-black or washed-out whites
          if (l < 0.12 || l > 0.9 || s < 0.18) continue;
          const weight = s * (1 - Math.abs(l - 0.5) * 1.3);
          const idx = Math.floor((h % 360) / 10);
          const bucket = buckets[idx];
          bucket.r += r * weight;
          bucket.g += g * weight;
          bucket.b += b * weight;
          bucket.w += weight;
          if (bucket.w > bestWeight) {
            bestWeight = bucket.w;
            bestHueBucket = idx;
          }
        }

        if (bestHueBucket >= 0 && bestWeight > 0) {
          const bkt = buckets[bestHueBucket];
          const avgR = Math.round(bkt.r / bkt.w);
          const avgG = Math.round(bkt.g / bkt.w);
          const avgB = Math.round(bkt.b / bkt.w);
          const hex = `#${avgR.toString(16).padStart(2, "0")}${avgG
            .toString(16)
            .padStart(2, "0")}${avgB.toString(16).padStart(2, "0")}`;
          finish(hex);
          return;
        }
        finish(null);
      } catch {
        finish(null);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timeout);
      finish(null);
    };

    img.src = coverUrl;
  });
}
