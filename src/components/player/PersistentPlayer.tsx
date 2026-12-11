"use client";

import React, { type CSSProperties } from "react";
import {
  ArrowDownToLine,
  Check,
  Clock3,
  Heart,
  ListMusic,
  LoaderCircle,
  Moon,
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  ScrollText,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from "lucide-react";
import { clock, type TimeTrack } from "@/lib/time/types";
import type { RepeatMode } from "@/lib/time/smart-queue";
import { Artwork } from "@/components/time/album-object";
import type { SleepTimerMinutes } from "@/components/time/use-sleep-timer";
import type { TrackDownloadStatus } from "@/components/track/TrackRow";
import {
  fetchAlternateStreams,
  type SponsorSegment,
  type StreamMetaInfo,
} from "@/lib/tauri-audio";

interface PersistentPlayerProps {
  track: TimeTrack;
  playing: boolean;
  status: "idle" | "loading" | "playing" | "paused" | "error";
  position: number;
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeatMode: RepeatMode;
  autoQueueEnabled: boolean;
  queueCount: number;
  isRefillingAutoQueue: boolean;
  eqEnabled: boolean;
  dspActive?: boolean;
  playbackSpeed: number;
  streamMeta?: { provider: string; codec: string; bitrateKbps: number } | null;
  sponsorSegments?: SponsorSegment[];
  onSampleVisualizerLevels?: (bars?: number) => number[] | null;
  onSwitchStreamSource?: (stream: StreamMetaInfo) => void;
  isSaved: boolean;
  downloadStatus?: TrackDownloadStatus;
  queueOpen: boolean;
  lyricsOpen: boolean;
  onTogglePlay: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onSeek: (position: number) => void;
  onSetVolume: (vol: number) => void;
  onSetMuted: (muted: boolean) => void;
  onSetShuffle: (shuffle: boolean) => void;
  onCycleRepeat: () => void;
  onToggleFavorite: (track: TimeTrack) => void;
  onDownload: (track: TimeTrack) => void;
  onOpenDetails: (track: TimeTrack) => void;
  onOpenArtist: (artist: string) => void;
  onOpenEq: () => void;
  onToggleLyrics: () => void;
  onToggleQueue: () => void;
  onStartRadio: () => void;
  sleepTimerActive: boolean;
  sleepTimerStopAfterCurrent: boolean;
  sleepTimerIsFading: boolean;
  sleepTimerRemainingSeconds: number;
  sleepTimerDurations: readonly SleepTimerMinutes[];
  onStartSleepTimer: (minutes: SleepTimerMinutes) => void;
  onStartSleepStopAfterCurrent: () => void;
  onCancelSleepTimer: () => void;
}

export function PersistentPlayer({
  track,
  playing,
  status,
  position,
  duration,
  volume,
  muted,
  shuffle,
  repeatMode,
  autoQueueEnabled,
  queueCount,
  isRefillingAutoQueue,
  eqEnabled,
  dspActive = false,
  playbackSpeed,
  streamMeta,
  sponsorSegments = [],
  onSampleVisualizerLevels,
  onSwitchStreamSource,
  isSaved,
  downloadStatus = "idle",
  queueOpen,
  lyricsOpen,
  onTogglePlay,
  onPrevious,
  onNext,
  onSeek,
  onSetVolume,
  onSetMuted,
  onSetShuffle,
  onCycleRepeat,
  onToggleFavorite,
  onDownload,
  onOpenDetails,
  onOpenArtist,
  onOpenEq,
  onToggleLyrics,
  onToggleQueue,
  onStartRadio,
  sleepTimerActive,
  sleepTimerStopAfterCurrent,
  sleepTimerIsFading,
  sleepTimerRemainingSeconds,
  sleepTimerDurations,
  onStartSleepTimer,
  onStartSleepStopAfterCurrent,
  onCancelSleepTimer,
}: PersistentPlayerProps) {
  const [sleepMenuOpen, setSleepMenuOpen] = React.useState(false);
  const [selectedSleepMinutes, setSelectedSleepMinutes] = React.useState<SleepTimerMinutes | null>(null);
  const [hoverRatio, setHoverRatio] = React.useState<number | null>(null);
  const [fftLevels, setFftLevels] = React.useState<number[] | null>(null);
  const [sourceMenuOpen, setSourceMenuOpen] = React.useState(false);
  const [altStreams, setAltStreams] = React.useState<StreamMetaInfo[]>([]);
  const [altLoading, setAltLoading] = React.useState(false);
  const sleepTimerControlRef = React.useRef<HTMLDivElement>(null);
  const sourceControlRef = React.useRef<HTMLDivElement>(null);
  const sleepClock = `${Math.floor(sleepTimerRemainingSeconds / 60)}:${String(
    sleepTimerRemainingSeconds % 60
  ).padStart(2, "0")}`;

  React.useEffect(() => {
    if (!playing || !dspActive || !onSampleVisualizerLevels) {
      const clearTimer = window.setTimeout(() => setFftLevels(null), 0);
      return () => window.clearTimeout(clearTimer);
    }
    let rafId = 0;
    const tick = () => {
      const levels = onSampleVisualizerLevels(7);
      setFftLevels(levels);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [playing, dspActive, onSampleVisualizerLevels]);

  React.useEffect(() => {
    if (!sourceMenuOpen) return;
    const onDown = (event: PointerEvent) => {
      if (!sourceControlRef.current?.contains(event.target as Node)) setSourceMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSourceMenuOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [sourceMenuOpen]);

  const waveformBars = React.useMemo(() => {
    const seedText = `${track?.videoId || ""}:${track?.id || ""}:${track?.title || "rewind"}`;
    let hash = 2166136261;
    for (let i = 0; i < seedText.length; i++) {
      hash ^= seedText.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const count = 38;
    const bars: number[] = [];
    for (let i = 0; i < count; i++) {
      hash ^= i + 0x9e3779b9;
      hash = Math.imul(hash, 2246822519);
      const rand = ((hash >>> 0) % 1000) / 1000;
      // Gentle envelope tapering slightly at intro/outro for an organic audio silhouette
      const pos = i / (count - 1);
      const envelope = Math.sin(pos * Math.PI) * 0.35 + 0.65;
      const height = Math.max(0.24, Math.min(1, (0.3 + rand * 0.7) * envelope));
      bars.push(Math.round(height * 100));
    }
    return bars;
  }, [track?.id, track?.title, track?.videoId]);

  const playedRatio = duration > 0 ? Math.min(1, Math.max(0, position / duration)) : 0;
  const hoverSeconds = hoverRatio !== null && duration > 0 ? Math.round(hoverRatio * duration) : null;
  const effectiveVolumePct = Math.round((muted ? 0 : volume) * 100);

  React.useEffect(() => {
    if (!sleepMenuOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (!sleepTimerControlRef.current?.contains(event.target as Node)) {
        setSleepMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSleepMenuOpen(false);
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [sleepMenuOpen]);

  return (
    <section className="persistent-player" aria-label="Music player">
      <div className="player-current">
        <button
          className="player-artwork"
          onClick={() => onOpenDetails(track)}
          aria-label="View current album"
        >
          <Artwork track={track} eager />
        </button>
        <div>
          <strong title={track.title}>{track.title}</strong>
          <button
            type="button"
            className="player-artist-link"
            onClick={() => onOpenArtist(track.artist)}
            title={`Open ${track.artist} Artist Hub`}
          >
            {track.artist}
          </button>
        </div>
        <div className="player-current-actions">
          <button
            className={`icon-button player-save ${isSaved ? "saved" : ""}`}
            onClick={() => onToggleFavorite(track)}
            aria-label={`${isSaved ? "Remove" : "Save"} current song`}
            title={isSaved ? "Remove from collection" : "Save to collection"}
          >
            <Heart size={17} fill={isSaved ? "currentColor" : "none"} />
          </button>
          {track.videoId && (
            <button
              type="button"
              className={`icon-button player-download-btn ${
                Boolean(track.filePath) || downloadStatus === "downloaded" ? "is-downloaded" : ""
              }`}
              disabled={downloadStatus === "downloading"}
              onClick={() => onDownload(track)}
              aria-label={`Download ${track.title}`}
              title={
                downloadStatus === "downloading"
                  ? `Downloading ${track.title}…`
                  : Boolean(track.filePath) || downloadStatus === "downloaded"
                  ? `${track.title} is saved offline`
                  : `Download audio for ${track.title}`
              }
            >
              {downloadStatus === "downloading" ? (
                <LoaderCircle size={16} className="spinner" />
              ) : Boolean(track.filePath) || downloadStatus === "downloaded" ? (
                <Check size={16} strokeWidth={2.5} />
              ) : (
                <ArrowDownToLine size={17} />
              )}
            </button>
          )}
        </div>
      </div>

      <div className="player-center">
        <div className="player-transport">
          <button
            className={`icon-button ${shuffle ? "enabled" : ""}`}
            onClick={() => onSetShuffle(!shuffle)}
            aria-label="Shuffle"
            aria-pressed={shuffle}
          >
            <Shuffle size={16} />
          </button>
          <button
            className="icon-button"
            onClick={() => onPrevious()}
            aria-label="Previous track"
          >
            <SkipBack size={19} fill="currentColor" />
          </button>
          <button
            className="main-play-button"
            onClick={() => onTogglePlay()}
             aria-label={playing ? "Pause playback" : "Play current track"}
          >
            {status === "loading" ? (
              <LoaderCircle size={21} className="spinner" />
            ) : playing ? (
              <Pause size={20} fill="currentColor" />
            ) : (
              <Play size={20} fill="currentColor" />
            )}
          </button>
          <button
            className="icon-button"
            onClick={() => onNext()}
            aria-label="Next track"
          >
            <SkipForward size={19} fill="currentColor" />
          </button>
          <button
            className={`icon-button ${repeatMode !== "off" ? "enabled" : ""}`}
            onClick={onCycleRepeat}
            aria-label={
              repeatMode === "one"
                ? "Repeat one track"
                : repeatMode === "all"
                ? "Repeat queue"
                : "Repeat off"
            }
            aria-pressed={repeatMode !== "off"}
            title={
              repeatMode === "one"
                ? "Repeat: Track (click to turn off)"
                : repeatMode === "all"
                ? "Repeat: Queue (click for single track)"
                : "Repeat: Off (click to repeat queue)"
            }
          >
            {repeatMode === "one" ? <Repeat1 size={17} /> : <Repeat size={17} />}
          </button>
        </div>

        <div
          className={`player-visualizer ${playing ? "is-active" : ""} ${fftLevels ? "is-real-fft" : ""}`}
          aria-label={fftLevels ? "Real-time FFT audio visualizer" : playing ? "Audio visualizer active" : "Audio visualizer paused"}
        >
          {[0, 1, 2, 3, 4, 5, 6].map((idx) => (
            <i
              key={idx}
              style={
                fftLevels
                  ? { height: `${Math.round(fftLevels[idx] * 14)}px`, animation: "none" }
                  : ({ "--bar-delay": `${(idx + 1) * 0.08}s` } as React.CSSProperties)
              }
            />
          ))}
        </div>

        <div className="player-timeline">
          <span>{clock(position)}</span>
          <div
            className="player-timeline-track-wrap"
            onPointerMove={(event) => {
              if (!duration) return;
              const rect = event.currentTarget.getBoundingClientRect();
              if (rect.width <= 0) return;
              const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
              setHoverRatio(ratio);
            }}
            onPointerLeave={() => setHoverRatio(null)}
          >
            <div className="player-waveform-bars" aria-hidden="true">
              {waveformBars.map((barHeight, idx) => {
                const barPos = idx / Math.max(1, waveformBars.length - 1);
                const isPlayed = barPos <= playedRatio;
                const isHoverPreview =
                  hoverRatio !== null &&
                  ((barPos > playedRatio && barPos <= hoverRatio) ||
                    (barPos <= playedRatio && barPos >= hoverRatio));
                return (
                  <i
                    key={idx}
                    className={
                      isPlayed
                        ? "is-played"
                        : isHoverPreview
                        ? "is-hover-preview"
                        : ""
                    }
                    style={{ height: `${barHeight}%` }}
                  />
                );
              })}
            </div>
            {duration > 0 && sponsorSegments.length > 0 && (
              <div className="player-sponsor-ticks" aria-hidden="true">
                {sponsorSegments.map((seg, idx) => {
                  const leftPct = Math.min(99, Math.max(0, (seg.startTime / duration) * 100));
                  const widthPct = Math.max(0.8, Math.min(100 - leftPct, ((seg.endTime - seg.startTime) / duration) * 100));
                  return (
                    <span
                      key={`${seg.category}-${idx}`}
                      className="player-sponsor-tick"
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      title={`SponsorBlock: ${seg.category.replace("_", " ")} (${clock(seg.startTime)}–${clock(seg.endTime)})`}
                    />
                  );
                })}
              </div>
            )}
            {hoverRatio !== null && hoverSeconds !== null && (
              <span
                className="player-hover-timestamp"
                style={{ left: `${Math.min(93, Math.max(7, hoverRatio * 100))}%` }}
                aria-hidden="true"
              >
                {clock(hoverSeconds)}
              </span>
            )}
            <input
              type="range"
              aria-label="Seek through current track"
              min={0}
              max={duration || 1}
              value={Math.min(position, duration || 1)}
              disabled={!track}
              onChange={(event) => onSeek(Number(event.target.value))}
              style={
                {
                  "--played": `${playedRatio * 100}%`,
                } as CSSProperties
              }
            />
          </div>
          <span>{clock(duration)}</span>
        </div>
      </div>

      <div className="player-extra">
        <div className="source-quality-control" ref={sourceControlRef}>
          <button
            type="button"
            className={`source-label ${playbackSpeed !== 1 ? "is-speed-badge" : "is-interactive-source"}`}
            onClick={() => {
              const nextOpen = !sourceMenuOpen;
              setSourceMenuOpen(nextOpen);
              if (nextOpen && track?.videoId) {
                setAltLoading(true);
                void fetchAlternateStreams(track.videoId, track.title, track.artist)
                  .then((list) => setAltStreams(list))
                  .finally(() => setAltLoading(false));
              }
            }}
            title="Inspect audio stream quality & switch provider"
            aria-expanded={sourceMenuOpen}
          >
            <i />
            {playbackSpeed !== 1
              ? `${playbackSpeed}x`
              : streamMeta
              ? `${streamMeta.bitrateKbps}k ${streamMeta.codec}`
              : "HQ AUDIO"}
          </button>
          {sourceMenuOpen && (
            <div className="sleep-timer-menu source-quality-menu" role="dialog" aria-label="Stream source and quality">
              <div className="sleep-timer-menu-header">
                <strong>Audio stream</strong>
                <span className="sleep-timer-menu-hint">
                  {streamMeta ? `${streamMeta.bitrateKbps}k ${streamMeta.codec}` : "Auto"}
                </span>
              </div>
              {altLoading ? (
                <span className="source-menu-note">Probing available audio providers…</span>
              ) : altStreams.length > 0 ? (
                altStreams.map((cand, idx) => {
                  const isCurrent =
                    streamMeta?.provider === cand.provider && streamMeta?.codec === cand.codec;
                  return (
                    <button
                      key={`${cand.provider}-${idx}`}
                      type="button"
                      className={isCurrent ? "is-active-timer" : ""}
                      onClick={() => {
                        onSwitchStreamSource?.(cand);
                        setSourceMenuOpen(false);
                      }}
                    >
                      <span>{cand.provider} · {cand.bitrateKbps}k {cand.codec}</span>
                      {isCurrent && <Check size={15} aria-hidden="true" />}
                    </button>
                  );
                })
              ) : (
                <span className="source-menu-note">Using optimal cached audio stream.</span>
              )}
            </div>
          )}
        </div>
        <button
          type="button"
          className={`icon-button ${lyricsOpen ? "enabled" : ""}`}
          onClick={onToggleLyrics}
          aria-label="Open Synced Lyrics Theater"
          aria-pressed={lyricsOpen}
          title="Synced Lyrics (L)"
        >
          <ScrollText size={17} />
        </button>
        <button
          type="button"
          className={`icon-button ${eqEnabled ? "enabled" : ""}`}
          onClick={onOpenEq}
          aria-label="Open Studio Equalizer"
          title={eqEnabled ? "Studio Equalizer ON" : "Open Studio Equalizer"}
        >
          <SlidersHorizontal size={16} />
        </button>
        <button
          className={`icon-button queue-toggle-btn ${queueOpen ? "enabled" : ""}`}
          onClick={onToggleQueue}
          aria-label="Toggle play queue"
          aria-expanded={queueOpen}
          title={`Play Queue (${queueCount} tracks${autoQueueEnabled ? " · Auto-Queue ON" : ""})`}
        >
          <ListMusic size={19} />
          {autoQueueEnabled && <span className="queue-auto-dot" aria-hidden="true" />}
        </button>
        <button
          className={`icon-button ${isRefillingAutoQueue ? "enabled" : ""}`}
          onClick={onStartRadio}
          aria-label="Start Song Radio"
          title="Start Song Radio from current track"
        >
          {isRefillingAutoQueue ? <LoaderCircle size={17} className="spinner" /> : <Radio size={17} />}
        </button>
        <div className="sleep-timer-control" ref={sleepTimerControlRef}>
          <button
            type="button"
            className={`icon-button ${sleepTimerActive ? "enabled" : ""}`}
            onClick={() => setSleepMenuOpen((open) => !open)}
            aria-label={
              sleepTimerStopAfterCurrent
                ? "Stopping after current track"
                : sleepTimerActive
                ? `Sleep timer ${sleepClock} remaining`
                : "Set sleep timer"
            }
            aria-expanded={sleepMenuOpen}
            aria-controls="sleep-timer-options"
            aria-haspopup="dialog"
            title={
              sleepTimerStopAfterCurrent
                ? "Stops after this song"
                : sleepTimerIsFading
                ? `Fading out (${sleepClock})`
                : sleepTimerActive
                ? `Sleep timer: ${sleepClock}`
                : "Sleep timer"
            }
          >
            {sleepTimerActive ? <Clock3 size={18} /> : <Moon size={17} />}
          </button>
          {sleepMenuOpen && (
            <div
              id="sleep-timer-options"
              className="sleep-timer-menu"
              role="dialog"
              aria-label="Sleep timer options"
            >
              <div className="sleep-timer-menu-header">
                <strong>
                  <Clock3 size={15} aria-hidden="true" />
                  <span>Sleep timer</span>
                </strong>
                <span className="sleep-timer-menu-hint" aria-live="polite">
                  {sleepTimerStopAfterCurrent
                    ? "After track"
                    : sleepTimerIsFading
                    ? `Fading · ${sleepClock}`
                    : sleepTimerActive
                    ? `${sleepClock} left`
                    : "10s fade-out"}
                </span>
              </div>
              <button
                type="button"
                className={sleepTimerStopAfterCurrent ? "is-active-timer" : ""}
                onClick={() => {
                  setSelectedSleepMinutes(null);
                  onStartSleepStopAfterCurrent();
                  setSleepMenuOpen(false);
                }}
              >
                <span>End of current track</span>
                {sleepTimerStopAfterCurrent && <Check size={15} aria-hidden="true" />}
              </button>
              {sleepTimerDurations.map((minutes) => {
                const isSelected =
                  sleepTimerActive && !sleepTimerStopAfterCurrent && selectedSleepMinutes === minutes;
                return (
                  <button
                    key={minutes}
                    type="button"
                    className={isSelected ? "is-active-timer" : ""}
                    onClick={() => {
                      setSelectedSleepMinutes(minutes);
                      onStartSleepTimer(minutes);
                      setSleepMenuOpen(false);
                    }}
                  >
                    <span>{minutes} minutes</span>
                    {isSelected && <Check size={15} aria-hidden="true" />}
                  </button>
                );
              })}
              {sleepTimerActive && (
                <button
                  type="button"
                  className="sleep-timer-cancel"
                  onClick={() => {
                    setSelectedSleepMinutes(null);
                    onCancelSleepTimer();
                    setSleepMenuOpen(false);
                  }}
                >
                  <span>Cancel sleep timer</span>
                </button>
              )}
            </div>
          )}
        </div>
        <div
          className="player-volume"
          title={`Volume: ${effectiveVolumePct}% (scroll wheel to adjust)`}
          onWheel={(event) => {
            event.preventDefault();
            const delta = event.deltaY < 0 ? 0.05 : -0.05;
            const current = muted ? 0 : volume;
            const nextVol = Math.min(1, Math.max(0, Math.round((current + delta) * 100) / 100));
            if (nextVol > 0 && muted) {
              onSetMuted(false);
            }
            onSetVolume(nextVol);
          }}
        >
          <button
            className="icon-button"
            onClick={() => onSetMuted(!muted)}
            aria-label={muted ? "Unmute" : "Mute"}
          >
            {muted || volume === 0 ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
          <input
            type="range"
            aria-label="Playback volume"
            min={0}
            max={1}
            step={0.01}
            value={muted ? 0 : volume}
            onChange={(event) => {
              onSetMuted(false);
              onSetVolume(Number(event.target.value));
            }}
          />
          <span className="player-volume-pct" aria-hidden="true">
            {effectiveVolumePct}%
          </span>
        </div>
      </div>
    </section>
  );
}
