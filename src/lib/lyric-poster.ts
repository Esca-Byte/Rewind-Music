export type LyricPosterThemeId = "obsidian" | "emerald" | "glow" | "parchment";
export type LyricPosterAspect = "square" | "story";

export interface LyricPosterOptions {
  title: string;
  artist: string;
  album: string;
  coverUrl: string;
  lines: string[];
  sublines?: string[];
  themeId: LyricPosterThemeId;
  aspect: LyricPosterAspect;
}

const POSTER_THEMES: Record<
  LyricPosterThemeId,
  {
    name: string;
    bgTop: string;
    bgBottom: string;
    cardBg: string;
    ink: string;
    muted: string;
    accent: string;
    border: string;
  }
> = {
  obsidian: {
    name: "Midnight Obsidian",
    bgTop: "#0b0e16",
    bgBottom: "#171c2b",
    cardBg: "rgba(22, 27, 40, 0.92)",
    ink: "#f8fafc",
    muted: "#94a3b8",
    accent: "#ff3366",
    border: "rgba(255, 255, 255, 0.14)",
  },
  emerald: {
    name: "Emerald Studio",
    bgTop: "#05140f",
    bgBottom: "#0c2b21",
    cardBg: "rgba(10, 32, 25, 0.92)",
    ink: "#f1fbf6",
    muted: "#8da99c",
    accent: "#5ce8bc",
    border: "rgba(92, 232, 188, 0.22)",
  },
  glow: {
    name: "Royal Violet",
    bgTop: "#13092b",
    bgBottom: "#2a1252",
    cardBg: "rgba(22, 14, 46, 0.9)",
    ink: "#f8fafc",
    muted: "#c4b5fd",
    accent: "#38bdf8",
    border: "rgba(196, 181, 253, 0.24)",
  },
  parchment: {
    name: "Warm Parchment",
    bgTop: "#efe9dd",
    bgBottom: "#f8f6ef",
    cardBg: "rgba(255, 255, 255, 0.96)",
    ink: "#232520",
    muted: "#707368",
    accent: "#e11d48",
    border: "rgba(35, 37, 32, 0.12)",
  },
};

export const LYRIC_POSTER_THEMES = POSTER_THEMES;

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.trim().split(/\s+/);
  const out: string[] = [];
  let line = "";
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      out.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) out.push(line);
  return out.length ? out : [text];
}

async function loadPosterImage(url: string): Promise<HTMLImageElement | null> {
  if (!url) return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export async function renderLyricPosterCanvas(
  options: LyricPosterOptions
): Promise<HTMLCanvasElement> {
  const width = 1080;
  const height = options.aspect === "story" ? 1920 : 1080;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable.");

  const palette = POSTER_THEMES[options.themeId];
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, palette.bgTop);
  grad.addColorStop(1, palette.bgBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle ambient glow orb
  const radial = ctx.createRadialGradient(width * 0.8, height * 0.16, 40, width * 0.8, height * 0.16, 620);
  radial.addColorStop(0, `${palette.accent}33`);
  radial.addColorStop(1, "transparent");
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, width, height);

  const cardMarginX = 92;
  const cardWidth = width - cardMarginX * 2;
  const cardHeight = options.aspect === "story" ? 1320 : 880;
  const cardY = Math.round((height - cardHeight) / 2);

  drawRoundedRect(ctx, cardMarginX, cardY, cardWidth, cardHeight, 44);
  ctx.fillStyle = palette.cardBg;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = palette.border;
  ctx.stroke();

  const innerPad = 68;
  const artSize = 132;
  const headerX = cardMarginX + innerPad;
  const headerY = cardY + innerPad;

  const img = await loadPosterImage(options.coverUrl);
  ctx.save();
  drawRoundedRect(ctx, headerX, headerY, artSize, artSize, 24);
  ctx.clip();
  if (img) {
    ctx.drawImage(img, headerX, headerY, artSize, artSize);
  } else {
    ctx.fillStyle = palette.accent;
    ctx.fillRect(headerX, headerY, artSize, artSize);
  }
  ctx.restore();

  const metaX = headerX + artSize + 28;
  const metaMaxW = cardWidth - innerPad * 2 - artSize - 28;
  ctx.fillStyle = palette.ink;
  ctx.font = "800 34px Manrope, system-ui, sans-serif";
  const titleLines = wrapTextLines(ctx, options.title, metaMaxW).slice(0, 2);
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, metaX, headerY + 46 + idx * 40);
  });

  ctx.fillStyle = palette.muted;
  ctx.font = "600 25px Manrope, system-ui, sans-serif";
  ctx.fillText(options.artist.slice(0, 48), metaX, headerY + 46 + titleLines.length * 40 + 8);

  // Selected lyric lines
  const textMaxW = cardWidth - innerPad * 2;
  let cursorY = headerY + artSize + (options.aspect === "story" ? 110 : 76);
  const lineCount = options.lines.length;
  const fontSize = lineCount >= 4 ? 38 : lineCount === 3 ? 44 : 50;
  const lineHeight = Math.round(fontSize * 1.38);

  ctx.fillStyle = palette.accent;
  ctx.fillRect(headerX, cursorY - 30, 54, 6);
  cursorY += 28;

  for (let i = 0; i < options.lines.length; i += 1) {
    const rawLine = options.lines[i];
    ctx.fillStyle = palette.ink;
    ctx.font = `700 ${fontSize}px Manrope, system-ui, sans-serif`;
    const wrapped = wrapTextLines(ctx, rawLine, textMaxW);
    for (const seg of wrapped) {
      if (cursorY > cardY + cardHeight - 140) break;
      ctx.fillText(seg, headerX, cursorY);
      cursorY += lineHeight;
    }
    const sub = options.sublines?.[i];
    if (sub && cursorY <= cardY + cardHeight - 130) {
      ctx.fillStyle = palette.muted;
      ctx.font = "500 24px Manrope, system-ui, sans-serif";
      const subWrapped = wrapTextLines(ctx, sub, textMaxW).slice(0, 2);
      for (const s of subWrapped) {
        ctx.fillText(s, headerX, cursorY);
        cursorY += 32;
      }
    }
    cursorY += 16;
  }

  // Footer Rewind watermark
  const footerY = cardY + cardHeight - 54;
  ctx.fillStyle = palette.accent;
  ctx.beginPath();
  ctx.arc(headerX + 12, footerY - 8, 10, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = palette.muted;
  ctx.font = "700 24px Manrope, system-ui, sans-serif";
  ctx.fillText("rewind. · Lyrics Card", headerX + 34, footerY);

  return canvas;
}
