"use client";

import React, { useMemo, useState, useEffect } from "react";
import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Download,
  Flame,
  Music2,
  Sparkles,
  X,
} from "lucide-react";
import type { ListeningStatsSnapshot } from "@/components/time/use-listening-stats";
import type { TimeTrack } from "@/lib/time/types";
import { readCachedArtistPortraits } from "@/lib/time/taste-onboarding";
import {
  buildWrappedSummary,
  renderWrappedSummaryCanvas,
  type WrappedPeriod,
} from "@/lib/wrapped-stats";

interface WrappedRecapDialogProps {
  open: boolean;
  stats: ListeningStatsSnapshot;
  allTracks: TimeTrack[];
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

export function WrappedRecapDialog({
  open,
  stats,
  allTracks,
  onClose,
  onNotify,
}: WrappedRecapDialogProps) {
  const [period, setPeriod] = useState<WrappedPeriod>("month");
  const [slide, setSlide] = useState<0 | 1 | 2 | 3>(0);

  const summary = useMemo(() => {
    const portraits = readCachedArtistPortraits();
    return buildWrappedSummary(stats, period, allTracks, portraits);
  }, [stats, period, allTracks]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") setSlide((s) => (s < 3 ? ((s + 1) as 0 | 1 | 2 | 3) : 0));
      else if (e.key === "ArrowLeft") setSlide((s) => (s > 0 ? ((s - 1) as 0 | 1 | 2 | 3) : 3));
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSaveCard = async () => {
    try {
      const canvas = await renderWrappedSummaryCanvas(summary);
      const url = canvas.toDataURL("image/png");
      const a = document.createElement("a");
      a.href = url;
      a.download = `rewind-wrapped-${period}.png`;
      a.click();
      onNotify?.("Saved Rewind Wrapped PNG recap card.");
    } catch {
      onNotify?.("Could not export recap card.");
    }
  };

  return (
    <div className="rewind-dialog-backdrop wrapped-backdrop" role="dialog" aria-modal="true" aria-label="Rewind Wrapped Recap">
      <div className="rewind-dialog wrapped-dialog">
        <div className="wrapped-header">
          <div className="wrapped-period-pills" role="tablist" aria-label="Recap period">
            <button
              type="button"
              className={`wrapped-period-pill ${period === "month" ? "active" : ""}`}
              onClick={() => setPeriod("month")}
            >
              This Month
            </button>
            <button
              type="button"
              className={`wrapped-period-pill ${period === "year" ? "active" : ""}`}
              onClick={() => setPeriod("year")}
            >
              This Year
            </button>
            <button
              type="button"
              className={`wrapped-period-pill ${period === "all" ? "active" : ""}`}
              onClick={() => setPeriod("all")}
            >
              All-Time
            </button>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close Rewind Wrapped">
            <X size={18} />
          </button>
        </div>

        <div className={`wrapped-story-card slide-${slide}`}>
          <div className="wrapped-story-bars" aria-hidden="true">
            {[0, 1, 2, 3].map((idx) => (
              <span key={idx} className={slide >= idx ? "is-filled" : ""} />
            ))}
          </div>

          {slide === 0 && (
            <div className="wrapped-slide-body">
              <span className="wrapped-kicker"><Clock3 size={14} /> {summary.periodLabel}</span>
              <h2>{summary.totalMinutes.toLocaleString()} minutes</h2>
              <p>Across {summary.playSessions} play session{summary.playSessions === 1 ? "" : "s"} in your Rewind listening space.</p>
              <div className="wrapped-stat-pills">
                <span><Music2 size={14} /> {summary.topArtists.length} Top Artists</span>
                <span><BarChart3 size={14} /> {summary.topGenres.length} Core Genres</span>
              </div>
            </div>
          )}

          {slide === 1 && (
            <div className="wrapped-slide-body">
              <span className="wrapped-kicker"><Flame size={14} /> #1 Artist Replay</span>
              {summary.topArtist ? (
                <>
                  {summary.topArtist.cover && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={summary.topArtist.cover} alt={summary.topArtist.name} className="wrapped-hero-avatar" />
                  )}
                  <h2>{summary.topArtist.name}</h2>
                  <p>Anchored your rotation with {summary.topArtist.plays} plays in {summary.periodLabel}.</p>
                </>
              ) : (
                <>
                  <h2>No top artist yet</h2>
                  <p>Play a few songs to generate your #1 artist card for {summary.periodLabel}.</p>
                </>
              )}
            </div>
          )}

          {slide === 2 && (
            <div className="wrapped-slide-body is-list">
              <span className="wrapped-kicker"><Music2 size={14} /> Heavy Rotation</span>
              <div className="wrapped-rank-grid">
                <div>
                  <strong>Top Artists</strong>
                  {summary.topArtists.length ? summary.topArtists.map((a, i) => (
                    <div key={a.name} className="wrapped-rank-row">
                      <b>0{i + 1}</b>
                      <span>{a.name}</span>
                      <small>{a.plays}</small>
                    </div>
                  )) : <small className="wrapped-empty-note">Play music to build artist ranks.</small>}
                </div>
                <div>
                  <strong>Top Genres</strong>
                  {summary.topGenres.length ? summary.topGenres.map((g, i) => (
                    <div key={g.name} className="wrapped-rank-row">
                      <b>0{i + 1}</b>
                      <span>{g.name}</span>
                      <small>{g.plays}</small>
                    </div>
                  )) : <small className="wrapped-empty-note">Genres appear automatically.</small>}
                </div>
              </div>
            </div>
          )}

          {slide === 3 && (
            <div className="wrapped-slide-body">
              <span className="wrapped-kicker"><Sparkles size={14} /> Listening Persona</span>
              <h2>{summary.vibeTitle}</h2>
              <p>{summary.vibeTagline}</p>
              {summary.topTracks[0] && (
                <div className="wrapped-top-song-chip">
                  {summary.topTracks[0].cover && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={summary.topTracks[0].cover} alt="" />
                  )}
                  <div>
                    <strong>Top Song: {summary.topTracks[0].title}</strong>
                    <small>{summary.topTracks[0].artist} · {summary.topTracks[0].plays} plays</small>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="wrapped-footer">
          <div className="wrapped-nav-arrows">
            <button
              type="button"
              className="quiet-button"
              onClick={() => setSlide((s) => (s > 0 ? ((s - 1) as 0 | 1 | 2 | 3) : 3))}
              aria-label="Previous recap card"
            >
              <ChevronLeft size={16} /> Prev
            </button>
            <button
              type="button"
              className="quiet-button"
              onClick={() => setSlide((s) => (s < 3 ? ((s + 1) as 0 | 1 | 2 | 3) : 0))}
              aria-label="Next recap card"
            >
              Next <ChevronRight size={16} />
            </button>
          </div>
          <button type="button" className="primary-button" onClick={() => void handleSaveCard()}>
            <Download size={15} /> Save Recap PNG
          </button>
        </div>
      </div>
    </div>
  );
}
