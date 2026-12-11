"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ArrowDownToLine,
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
  SkipBack,
  SkipForward,
  Sparkles,
  X,
} from "lucide-react";
import { Artwork, getTrackCoverUrl } from "@/components/time/album-object";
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
  onDownload: (track: TimeTrack) => void;
  onStartRadio: (track: TimeTrack) => void;
  onOpenArtist?: (artist: string) => void;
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
  onDownload,
  onStartRadio,
  onOpenArtist,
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

  const activeLineRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!trackKey) return;
    const timer = window.setTimeout(() => {
      setSyncOffset(readLyricsOffset(trackKey));
      setTranslatedLines(null);
      setTranslateError("");
      setShowTranslated(false);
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
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, track, onClose]);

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
    activeLineRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [open, activeIndex]);

  if (!open) return null;

  const coverUrl = getTrackCoverUrl(track);
  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (position / duration) * 100)) : 0;

  return (
    <div
      className="lyrics-theater-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Now playing lyrics for ${track.title}`}
    >
      <div
        className="lyrics-theater-ambient"
        style={{ backgroundImage: coverUrl ? `url(${JSON.stringify(coverUrl)})` : undefined }}
        aria-hidden="true"
      />
      <div className="lyrics-theater-shell">
        <header className="lyrics-theater-header">
          <span className="lyrics-theater-badge">
            <ScrollText size={14} /> SYNCED LYRICS THEATER
          </span>
          <div className="lyrics-toolbar-controls">
            <div className="lyrics-offset-pill" role="group" aria-label="Lyrics sync offset">
              <button type="button" onClick={() => adjustOffset(-0.25)} title="Delay lyrics 0.25s">
                <Minus size={12} />
              </button>
              <span>{syncOffset > 0 ? `+${syncOffset.toFixed(2)}s` : `${syncOffset.toFixed(2)}s`}</span>
              <button type="button" onClick={() => adjustOffset(0.25)} title="Advance lyrics 0.25s">
                <Plus size={12} />
              </button>
              {syncOffset !== 0 && (
                <button type="button" onClick={resetOffset} title="Reset sync offset">
                  <RotateCcw size={11} />
                </button>
              )}
            </div>
            {canRomanize && (
              <button
                type="button"
                className={`lyrics-tool-chip ${showRomanized ? "active" : ""}`}
                onClick={() => setShowRomanized((v) => !v)}
                title="Show offline phonetic romanization"
              >
                <Sparkles size={13} /> Romanize
              </button>
            )}
            <button
              type="button"
              className={`lyrics-tool-chip ${showTranslated ? "active" : ""}`}
              onClick={() => void toggleTranslate()}
              disabled={translating || isLoading || (!lyricsState.synced.length && !lyricsState.plain)}
              title="Translate lyrics to English (online service)"
            >
              <Languages size={13} /> {translating ? "Translating…" : showTranslated ? "Translated" : "Translate (Online)"}
            </button>
          </div>
          <button
            type="button"
            className="icon-button lyrics-theater-close"
            onClick={onClose}
            aria-label="Close lyrics theater"
          >
            <X size={20} />
          </button>
        </header>

        <div className="lyrics-theater-grid">
          <section className="lyrics-theater-left">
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
              <small>
                {track.album}
                {track.genre ? ` · ${track.genre}` : ""}
              </small>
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
                title={isSaved ? "Remove from collection" : "Save to collection"}
              >
                <Heart size={18} fill={isSaved ? "currentColor" : "none"} />
              </button>
              <button type="button" className="icon-button" onClick={() => onPrevious()} aria-label="Previous">
                <SkipBack size={20} fill="currentColor" />
              </button>
              <button type="button" className="main-play-button" onClick={() => onTogglePlay()} aria-label={playing ? "Pause" : "Play"}>
                {playing ? <Pause size={21} fill="currentColor" /> : <Play size={21} fill="currentColor" />}
              </button>
              <button type="button" className="icon-button" onClick={() => onNext()} aria-label="Next">
                <SkipForward size={20} fill="currentColor" />
              </button>
              <button
                type="button"
                className="icon-button"
                onClick={() => onStartRadio(track)}
                title="Start Song Radio"
              >
                <Radio size={18} />
              </button>
              {track.videoId && (
                <button
                  type="button"
                  className="icon-button"
                  onClick={() => onDownload(track)}
                  title="Download offline"
                >
                  <ArrowDownToLine size={18} />
                </button>
              )}
            </div>
          </section>

          <section className="lyrics-theater-right" aria-label="Lyrics lines">
            {translateError && <p className="lyrics-translate-error">{translateError}</p>}
            {isLoading ? (
              <div className="lyrics-theater-empty">
                <LoaderCircle size={22} className="spinner" />
                <p>Fetching synced lyrics…</p>
              </div>
            ) : lyricsState.synced.length > 0 ? (
              <div className="lyrics-theater-scroll">
                {lyricsState.synced.map((line, index) => {
                  const isActive = index === activeIndex;
                  const isPast = index < activeIndex;
                  const rom = showRomanized ? romanizeLyricLine(line.text) : "";
                  const trans = showTranslated && translatedLines ? translatedLines[index] : "";
                  return (
                    <button
                      key={`${line.time}-${index}`}
                      ref={isActive ? activeLineRef : null}
                      type="button"
                      className={`lyrics-theater-line ${isActive ? "is-active" : ""} ${isPast ? "is-past" : ""}`}
                      onClick={() => onSeek(Math.max(0, line.time - syncOffset))}
                      title={`Jump to ${clock(Math.max(0, line.time - syncOffset))}`}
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
              <div className="lyrics-theater-scroll">
                {lyricsState.plain.split("\n").map((line, index) => {
                  const rom = showRomanized ? romanizeLyricLine(line) : "";
                  const trans = showTranslated && translatedLines ? translatedLines[index] : "";
                  return (
                    <div key={`plain-${index}`} className="lyrics-plain-row">
                      <span>{line || "\u00A0"}</span>
                      {rom && <small className="lyrics-subline lyrics-rom-subline">{rom}</small>}
                      {trans && trans !== line && (
                        <small className="lyrics-subline lyrics-trans-subline">{trans}</small>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="lyrics-theater-empty">
                <ScrollText size={28} />
                <p>No synced lyrics found for this track yet.</p>
                <small>Try playing the official studio recording for best LRCLIB matches.</small>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
