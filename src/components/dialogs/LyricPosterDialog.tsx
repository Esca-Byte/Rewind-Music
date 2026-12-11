"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, Copy, Download, Palette, Sparkles, X } from "lucide-react";
import {
  LYRIC_POSTER_THEMES,
  renderLyricPosterCanvas,
  type LyricPosterAspect,
  type LyricPosterThemeId,
} from "@/lib/lyric-poster";

interface LyricPosterDialogProps {
  open: boolean;
  title: string;
  artist: string;
  album: string;
  coverUrl: string;
  lines: string[];
  sublines?: string[];
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

export function LyricPosterDialog({
  open,
  title,
  artist,
  album,
  coverUrl,
  lines,
  sublines,
  onClose,
  onNotify,
}: LyricPosterDialogProps) {
  const [themeId, setThemeId] = useState<LyricPosterThemeId>("obsidian");
  const [aspect, setAspect] = useState<LyricPosterAspect>("square");
  const [previewUrl, setPreviewUrl] = useState<string>("");
  const [rendering, setRendering] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!open || !lines.length) return;
    let cancelled = false;
    const timer = window.setTimeout(() => setRendering(true), 0);
    void renderLyricPosterCanvas({
      title,
      artist,
      album,
      coverUrl,
      lines,
      sublines,
      themeId,
      aspect,
    })
      .then((canvas) => {
        if (cancelled) return;
        canvasRef.current = canvas;
        setPreviewUrl(canvas.toDataURL("image/png"));
        setRendering(false);
      })
      .catch(() => {
        if (!cancelled) setRendering(false);
      });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, title, artist, album, coverUrl, lines, sublines, themeId, aspect]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleDownload = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL("image/png");
    const safeName = `${title}-${artist}`.replace(/[^a-z0-9-_]+/gi, "-").replace(/^-|-$/g, "").slice(0, 48);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${safeName || "rewind-lyrics"}-card.png`;
    a.click();
    onNotify?.("Lyric poster card downloaded as PNG.");
  };

  const handleCopy = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (blob && typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
        onNotify?.("Lyric card copied to clipboard.");
        return;
      }
    } catch {
      /* fallback to download */
    }
    handleDownload();
  };

  return (
    <div className="rewind-dialog-backdrop poster-dialog-backdrop" role="dialog" aria-modal="true" aria-label="Shareable Lyric Poster">
      <div className="rewind-dialog poster-dialog">
        <div className="poster-dialog-header">
          <div>
            <h2 className="dialog-title">Share Lyric Card</h2>
            <p className="dialog-subtitle">{lines.length} selected line{lines.length === 1 ? "" : "s"} · {title}</p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close lyric card designer">
            <X size={18} />
          </button>
        </div>

        <div className="poster-dialog-grid">
          <div className="poster-preview-stage">
            {rendering && !previewUrl ? (
              <div className="poster-preview-loading"><Sparkles size={20} /> Rendering card…</div>
            ) : previewUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={previewUrl}
                alt={`Lyric card for ${title}`}
                className={`poster-preview-img ${aspect === "story" ? "is-story" : ""}`}
              />
            ) : null}
          </div>

          <div className="poster-controls-col">
            <div className="poster-control-group">
              <span><Palette size={13} /> Card Style</span>
              <div className="poster-theme-grid">
                {(Object.keys(LYRIC_POSTER_THEMES) as LyricPosterThemeId[]).map((id) => {
                  const t = LYRIC_POSTER_THEMES[id];
                  return (
                    <button
                      key={id}
                      type="button"
                      className={`poster-style-btn ${themeId === id ? "active" : ""}`}
                      onClick={() => setThemeId(id)}
                    >
                      <span className="poster-swatch" style={{ background: `linear-gradient(135deg, ${t.bgTop}, ${t.accent})` }} />
                      <span>{t.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="poster-control-group">
              <span>Format Ratio</span>
              <div className="poster-aspect-row">
                <button
                  type="button"
                  className={`poster-style-btn ${aspect === "square" ? "active" : ""}`}
                  onClick={() => setAspect("square")}
                >
                  1:1 Square
                </button>
                <button
                  type="button"
                  className={`poster-style-btn ${aspect === "story" ? "active" : ""}`}
                  onClick={() => setAspect("story")}
                >
                  9:16 Story
                </button>
              </div>
            </div>

            <div className="poster-actions">
              <button type="button" className="quiet-button" onClick={() => void handleCopy()}>
                {copied ? <Check size={15} /> : <Copy size={15} />}
                {copied ? "Copied!" : "Copy Image"}
              </button>
              <button type="button" className="primary-button" onClick={handleDownload}>
                <Download size={15} /> Save PNG
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
