"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  Heart,
  Languages,
  LoaderCircle,
  Minus,
  Pause,
  Play,
  Plus,
  Radio,
  RotateCcw,
  ScrollText,
  Share2,
  SkipBack,
  SkipForward,
  Sparkles,
  X,
} from "lucide-react";
import { Artwork, getTrackCoverUrl } from "@/components/time/album-object";
import { LyricPosterDialog } from "@/components/dialogs/LyricPosterDialog";
import {
  hasRomanizableScript,
  readCachedLyricsTranslation,
  readLyricsOffset,
  romanizeLyricLine,
  writeCachedLyricsTranslation,
  writeLyricsOffset,
} from "@/lib/lyrics-tools";
import { translateLyricsLines } from "@/lib/tauri-audio";
import { clock, type TimeTrack } from "@/lib/time/types";

interface LyricsOverlayProps {
  open: boolean;
  track: TimeTrack;
  playing: boolean;
  position: number;
  duration: number;
  isSaved: boolean;
  onClose: () => void;
  onTogglePlay: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onSeek: (seconds: number) => void;
  onToggleFavorite: (track: TimeTrack) => void;
  onStartRadio: (track: TimeTrack) => void;
  onOpenArtist?: (artist: string) => void;
  onNotify?: (msg: string) => void;
}

type LyricLine = { time: number; text: string };

function parseSyncedLyrics(value: string): LyricLine[] {
  return value.split("\n").flatMap((line) => {
    const match = line.match(/^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/);
    if (!match) return [];
    const text = match[3].trim();
    if (!text) return [];
    return [{ time: Number(match[1]) * 60 + Number(match[2]), text }];
  });
}

function cleanQueryTitle(title: string): string {
  return title
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .replace(/\b(official|music|video|audio|lyric|lyrics|mv|m\/v|hd|4k)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function LyricsOverlay({
  open,
  track,
  playing,
  position,
  duration,
  isSaved,
  onClose,
  onTogglePlay,
  onPrevious,
  onNext,
  onSeek,
  onToggleFavorite,
  onStartRadio,
  onOpenArtist,
  onNotify,
}: LyricsOverlayProps) {
  const [lyricsState, setLyricsState] = useState<{
    trackId: string;
    synced: LyricLine[];
    plain: string;
    error: string;
  }>({ trackId: "", synced: [], plain: "", error: "" });

  const trackKey = track?.videoId || track?.id || "";
  const [syncOffset, setSyncOffset] = useState<number>(0);
  const [showRomanized, setShowRomanized] = useState<boolean>(false);
  const [showTranslated, setShowTranslated] = useState<boolean>(false);
  const [translatedLines, setTranslatedLines] = useState<string[] | null>(null);
  const [translating, setTranslating] = useState<boolean>(false);
  const [translateError, setTranslateError] = useState<string>("");
  const [shareSelectMode, setShareSelectMode] = useState<boolean>(false);
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [posterOpen, setPosterOpen] = useState<boolean>(false);

  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!trackKey) return;
    const timer = window.setTimeout(() => {
      setSyncOffset(readLyricsOffset(trackKey));
      setTranslatedLines(null);
      setTranslateError("");
      setShowTranslated(false);
      setShareSelectMode(false);
      setSelectedIndices([]);
      setPosterOpen(false);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [trackKey]);

  const adjustOffset = (delta: number) => {
    const next = Math.max(-10, Math.min(10, Math.round((syncOffset + delta) * 100) / 100));
    setSyncOffset(next);
    if (trackKey) writeLyricsOffset(trackKey, next);
  };

  const resetOffset = () => {
    setSyncOffset(0);
    if (trackKey) writeLyricsOffset(trackKey, 0);
  };

  const toggleTranslate = async () => {
    if (showTranslated) {
      setShowTranslated(false);
      return;
    }
    const sourceLines =
      lyricsState.synced.length > 0
        ? lyricsState.synced.map((l) => l.text)
        : lyricsState.plain
        ? lyricsState.plain.split("\n")
        : [];
    if (!sourceLines.length) return;

    const cacheKey = `${trackKey}:en`;
    const cached = readCachedLyricsTranslation(cacheKey);
    if (cached) {
      setTranslatedLines(cached);
      setShowTranslated(true);
      setTranslateError("");
      return;
    }

    setTranslating(true);
    setTranslateError("");
    try {
      const translated = await translateLyricsLines(sourceLines, "en");
      if (translated.length > 0) {
        writeCachedLyricsTranslation(cacheKey, translated);
        setTranslatedLines(translated);
        setShowTranslated(true);
      } else {
        setTranslateError("Translation returned empty.");
      }
    } catch (err) {
      setTranslateError(err instanceof Error ? err.message : "Translation unavailable online.");
    } finally {
      setTranslating(false);
    }
  };

  useEffect(() => {
    if (!open || !track) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !posterOpen) {
        if (shareSelectMode) setShareSelectMode(false);
        else onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, track, onClose, posterOpen, shareSelectMode]);

  useEffect(() => {
    if (!open || !track) return;
    if (lyricsState.trackId === track.id) return;

    const controller = new AbortController();
    const cleanedTitle = cleanQueryTitle(track.title) || track.title;
    const primaryArtist = track.artist.split(/[,&/]|\b(?:feat|ft)\b/i)[0]?.trim() || track.artist;

    const params = new URLSearchParams({
      track_name: cleanedTitle,
      artist_name: primaryArtist,
    });

    void fetch(`https://lrclib.net/api/get?${params.toString()}`, { signal: controller.signal })
      .then(async (res) => {
        if (res.ok) {
          return res.json() as Promise<{ syncedLyrics?: string; plainLyrics?: string }>;
        }
        // Fallback: LRCLIB search endpoint for fuzzier matches
        const searchParams = new URLSearchParams({ q: `${cleanedTitle} ${primaryArtist}` });
        const searchRes = await fetch(`https://lrclib.net/api/search?${searchParams.toString()}`, {
          signal: controller.signal,
        });
        if (!searchRes.ok) throw new Error("Lyrics not found");
        const list = (await searchRes.json()) as Array<{ syncedLyrics?: string; plainLyrics?: string }>;
        const best = list.find((item) => item.syncedLyrics) || list[0];
        if (!best) throw new Error("Lyrics not found");
        return best;
      })
      .then((data) => {
        const plain = data.plainLyrics?.trim() || "";
        const synced = data.syncedLyrics ? parseSyncedLyrics(data.syncedLyrics) : [];
        if (!plain && !synced.length) throw new Error("Lyrics not found");
        setLyricsState({ trackId: track.id, synced, plain, error: "" });
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setLyricsState({
            trackId: track.id,
            synced: [],
            plain: "",
            error: err instanceof Error ? err.message : "Lyrics unavailable",
          });
        }
      });

    return () => controller.abort();
  }, [open, track, lyricsState.trackId]);

  const isLoading = open && lyricsState.trackId !== track.id;
  const activeIndex =
    lyricsState.trackId === track.id
      ? lyricsState.synced.reduce((acc, line, idx) => (line.time <= position + 0.35 + syncOffset ? idx : acc), -1)
      : -1;
  const canRomanize =
    lyricsState.synced.some((l) => hasRomanizableScript(l.text)) ||
    hasRomanizableScript(lyricsState.plain);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    activeLineRef.current?.scrollIntoView({
      behavior: prefersReducedMotion ? "auto" : "smooth",
      block: "center",
    });
  }, [open, activeIndex]);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    closeButtonRef.current?.focus();
    return () => {
      previousFocus?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  const coverUrl = getTrackCoverUrl(track);
  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (position / duration) * 100)) : 0;
  const hasSyncedLyrics = !isLoading && lyricsState.synced.length > 0;
  const hasAnyLyrics = hasSyncedLyrics || Boolean(!isLoading && lyricsState.plain);
  const displayRows: Array<{ text: string; time?: number }> = hasSyncedLyrics
    ? lyricsState.synced
    : lyricsState.plain
    ? lyricsState.plain
        .split("\n")
        .map((line) => ({ text: line.trim() }))
        .filter((r) => Boolean(r.text))
    : [];

  const toggleLineForCard = (idx: number) => {
    setSelectedIndices((prev) => {
      if (prev.includes(idx)) return prev.filter((item) => item !== idx);
      if (prev.length >= 5) return [...prev.slice(1), idx];
      return [...prev, idx].sort((a, b) => a - b);
    });
  };

  const enterShareMode = () => {
    if (shareSelectMode) {
      setShareSelectMode(false);
      return;
    }
    const seedIndices =
      activeIndex >= 0
        ? [activeIndex, activeIndex + 1].filter((idx) => idx < displayRows.length)
        : [0, 1].filter((idx) => idx < displayRows.length);
    setSelectedIndices(seedIndices);
    setShareSelectMode(true);
  };

  const posterLines = selectedIndices
    .map((idx) => displayRows[idx]?.text || "")
    .filter(Boolean);
  const posterSublines = selectedIndices.map((idx) => {
    const raw = displayRows[idx]?.text || "";
    if (!raw) return "";
    if (showTranslated && translatedLines?.[idx]) return translatedLines[idx];
    if (showRomanized) return romanizeLyricLine(raw);
    return "";
  });

  return (
    <div
      className="lyrics-theater-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Lyrics theater for ${track.title}`}
    >
      <div
        className="lyrics-theater-ambient"
        style={{ backgroundImage: coverUrl ? `url(${JSON.stringify(coverUrl)})` : undefined }}
        aria-hidden="true"
      />
      <div className="lyrics-theater-shell">
        <header className="lyrics-theater-header">
          <div className="lyrics-theater-title-row">
            <span className="lyrics-theater-badge">
              <ScrollText size={14} aria-hidden="true" />
              <span>Lyrics</span>
            </span>
            {!isLoading && hasAnyLyrics && (
              <span className="lyrics-mode-pill">
                {hasSyncedLyrics ? "Synced · LRCLIB" : "Plain lyrics"}
              </span>
            )}
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className="lyrics-theater-close"
            onClick={onClose}
            aria-label="Close lyrics theater"
          >
            <span>Close</span>
            <kbd aria-hidden="true">Esc</kbd>
            <X size={16} aria-hidden="true" />
          </button>
        </header>

        <div className="lyrics-theater-grid">
          <section className="lyrics-theater-left" aria-label="Current track controls">
            <div className="lyrics-theater-player-card">
              <div className="lyrics-theater-cover">
                <Artwork track={track} eager />
              </div>
              <div className="lyrics-theater-meta">
                <h2>{track.title}</h2>
                {onOpenArtist ? (
                  <button
                    type="button"
                    className="lyrics-artist-link"
                    onClick={() => {
                      onOpenArtist(track.artist);
                      onClose();
                    }}
                  >
                    {track.artist}
                  </button>
                ) : (
                  <p>{track.artist}</p>
                )}
                {(track.album || track.genre) && (
                  <small>
                    {track.album}
                    {track.album && track.genre ? " · " : ""}
                    {track.genre || ""}
                  </small>
                )}
              </div>

              <div className="lyrics-theater-timeline">
                <span>{clock(position)}</span>
                <input
                  type="range"
                  min={0}
                  max={duration || 1}
                  value={Math.min(position, duration || 1)}
                  onChange={(event) => onSeek(Number(event.target.value))}
                  style={{ "--played": `${progressPct}%` } as React.CSSProperties}
                  aria-label="Seek track position"
                />
                <span>{clock(duration)}</span>
              </div>

              <div className="lyrics-theater-controls">
                <button
                  type="button"
                  className={`icon-button ${isSaved ? "saved" : ""}`}
                  onClick={() => onToggleFavorite(track)}
                  aria-label={isSaved ? "Remove from collection" : "Save to collection"}
                  aria-pressed={isSaved}
                  title={isSaved ? "Remove from collection" : "Save to collection"}
                >
                  <Heart size={18} fill={isSaved ? "currentColor" : "none"} />
                </button>
                <div className="lyrics-transport-main">
                  <button
                    type="button"
                    className="icon-button"
                    onClick={() => onPrevious()}
                    aria-label="Previous track"
                  >
                    <SkipBack size={20} fill="currentColor" />
                  </button>
                  <button
                    type="button"
                    className="main-play-button"
                    onClick={() => onTogglePlay()}
                    aria-label={playing ? "Pause playback" : "Resume playback"}
                  >
                    {playing ? <Pause size={21} fill="currentColor" /> : <Play size={21} fill="currentColor" />}
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    onClick={() => onNext()}
                    aria-label="Next track"
                  >
                    <SkipForward size={20} fill="currentColor" />
                  </button>
                </div>
                <button
                  type="button"
                  className="icon-button"
                  onClick={() => onStartRadio(track)}
                  aria-label="Start song radio"
                  title="Start Song Radio"
                >
                  <Radio size={18} />
                </button>
              </div>
            </div>
          </section>

          <section className="lyrics-theater-right" aria-label="Lyrics lines">
            {hasAnyLyrics && (
              <div className="lyrics-theater-toolbar" role="toolbar" aria-label="Lyrics tools">
                {hasSyncedLyrics && (
                  <div className="lyrics-offset-pill" role="group" aria-label="Lyrics sync offset">
                    <span className="lyrics-offset-label">Sync</span>
                    <button
                      type="button"
                      onClick={() => adjustOffset(-0.25)}
                      aria-label="Delay lyrics by 0.25 seconds"
                      title="Delay lyrics 0.25s"
                    >
                      <Minus size={14} />
                    </button>
                    <span className="lyrics-offset-value">
                      {syncOffset > 0 ? `+${syncOffset.toFixed(2)}s` : `${syncOffset.toFixed(2)}s`}
                    </span>
                    <button
                      type="button"
                      onClick={() => adjustOffset(0.25)}
                      aria-label="Advance lyrics by 0.25 seconds"
                      title="Advance lyrics 0.25s"
                    >
                      <Plus size={14} />
                    </button>
                    {syncOffset !== 0 && (
                      <button
                        type="button"
                        onClick={resetOffset}
                        aria-label="Reset lyrics sync offset"
                        title="Reset sync offset"
                      >
                        <RotateCcw size={13} />
                      </button>
                    )}
                  </div>
                )}
                <div className="lyrics-tool-actions">
                  {canRomanize && (
                    <button
                      type="button"
                      className={`lyrics-tool-chip ${showRomanized ? "active" : ""}`}
                      onClick={() => setShowRomanized((v) => !v)}
                      aria-pressed={showRomanized}
                      title="Show offline phonetic romanization"
                    >
                      <Sparkles size={14} aria-hidden="true" />
                      <span>Romanize</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className={`lyrics-tool-chip ${showTranslated ? "active" : ""}`}
                    onClick={() => void toggleTranslate()}
                    disabled={translating || isLoading || !hasAnyLyrics}
                    aria-pressed={showTranslated}
                    title="Translate lyrics to English (online service)"
                  >
                    <Languages size={14} aria-hidden="true" />
                    <span>{translating ? "Translating…" : showTranslated ? "Translated" : "Translate"}</span>
                  </button>
                  <button
                    type="button"
                    className={`lyrics-tool-chip ${shareSelectMode ? "active" : ""}`}
                    onClick={enterShareMode}
                    disabled={isLoading || !hasAnyLyrics}
                    aria-pressed={shareSelectMode}
                    title="Pick up to 5 lines and export a shareable PNG poster card"
                  >
                    <Share2 size={14} aria-hidden="true" />
                    <span>{shareSelectMode ? "Done Picking" : "Share Card"}</span>
                  </button>
                  {shareSelectMode && (
                    <button
                      type="button"
                      className="lyrics-tool-chip lyrics-create-card-btn"
                      disabled={posterLines.length === 0}
                      onClick={() => setPosterOpen(true)}
                    >
                      <Check size={14} aria-hidden="true" />
                      <span>Create Card ({posterLines.length})</span>
                    </button>
                  )}
                </div>
              </div>
            )}
            {shareSelectMode && (
              <div className="lyrics-share-banner">
                <span>Tap 1–5 lyric lines below to include on your poster card.</span>
                <button type="button" className="text-link" onClick={() => setShareSelectMode(false)}>
                  Cancel
                </button>
              </div>
            )}
            {translateError && <p className="lyrics-translate-error" role="alert">{translateError}</p>}
            {isLoading ? (
              <div className="lyrics-theater-empty">
                <LoaderCircle size={24} className="spinner" />
                <p>Fetching synced lyrics…</p>
              </div>
            ) : lyricsState.synced.length > 0 ? (
              <div className="lyrics-theater-scroll">
                {lyricsState.synced.map((line, index) => {
                  const isActive = index === activeIndex;
                  const isPast = index < activeIndex;
                  const isSelectedForCard = shareSelectMode && selectedIndices.includes(index);
                  const rom = showRomanized ? romanizeLyricLine(line.text) : "";
                  const trans = showTranslated && translatedLines ? translatedLines[index] : "";
                  return (
                    <button
                      key={`${line.time}-${index}`}
                      ref={isActive ? activeLineRef : null}
                      type="button"
                      className={`lyrics-theater-line ${isActive ? "is-active" : ""} ${isPast ? "is-past" : ""} ${isSelectedForCard ? "is-card-selected" : ""}`}
                      aria-current={isActive ? "true" : undefined}
                      onClick={() => {
                        if (shareSelectMode) toggleLineForCard(index);
                        else onSeek(Math.max(0, line.time - syncOffset));
                      }}
                      title={
                        shareSelectMode
                          ? "Click to toggle line for lyric card"
                          : `Jump to ${clock(Math.max(0, line.time - syncOffset))}`
                      }
                    >
                      <span>{line.text}</span>
                      {rom && <small className="lyrics-subline lyrics-rom-subline">{rom}</small>}
                      {trans && trans !== line.text && (
                        <small className="lyrics-subline lyrics-trans-subline">{trans}</small>
                      )}
                    </button>
                  );
                })}
              </div>
            ) : lyricsState.plain ? (
              <div className="lyrics-theater-scroll is-plain-lyrics">
                {displayRows.map((row, index) => {
                  const rom = showRomanized ? romanizeLyricLine(row.text) : "";
                  const trans = showTranslated && translatedLines ? translatedLines[index] : "";
                  const isSelectedForCard = shareSelectMode && selectedIndices.includes(index);
                  return shareSelectMode ? (
                    <button
                      key={`plain-pick-${index}`}
                      type="button"
                      className={`lyrics-plain-row lyrics-plain-selectable ${isSelectedForCard ? "is-card-selected" : ""}`}
                      onClick={() => toggleLineForCard(index)}
                    >
                      <span>{row.text}</span>
                      {rom && <small className="lyrics-subline lyrics-rom-subline">{rom}</small>}
                      {trans && trans !== row.text && (
                        <small className="lyrics-subline lyrics-trans-subline">{trans}</small>
                      )}
                    </button>
                  ) : (
                    <div key={`plain-${index}`} className="lyrics-plain-row">
                      <span>{row.text}</span>
                      {rom && <small className="lyrics-subline lyrics-rom-subline">{rom}</small>}
                      {trans && trans !== row.text && (
                        <small className="lyrics-subline lyrics-trans-subline">{trans}</small>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="lyrics-theater-empty">
                <ScrollText size={28} aria-hidden="true" />
                <p>No synced lyrics found for this track yet.</p>
                <small>Try playing the official studio recording for best LRCLIB matches.</small>
              </div>
            )}
          </section>
        </div>
      </div>
      <LyricPosterDialog
        open={posterOpen}
        title={track.title}
        artist={track.artist}
        album={track.album}
        coverUrl={coverUrl}
        lines={posterLines}
        sublines={posterSublines}
        onClose={() => setPosterOpen(false)}
        onNotify={onNotify}
      />
    </div>
  );
}
