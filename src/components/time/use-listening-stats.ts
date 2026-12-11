"use client";

import { useCallback, useEffect, useState } from "react";
import type { TimeTrack } from "@/lib/time/types";

const STORAGE_KEY = "rewind_listening_stats_v1";

export interface MonthlyListeningBucket {
  seconds: number;
  plays: number;
  artists: Record<string, number>;
  genres: Record<string, number>;
  tracks: Record<string, number>;
}

export interface ListeningStatsSnapshot {
  totalSeconds: number;
  playCount: number;
  artists: Record<string, number>;
  genres: Record<string, number>;
  days: Record<string, number>;
  tracks: Record<string, number>;
  months?: Record<string, MonthlyListeningBucket>;
}

const EMPTY_STATS: ListeningStatsSnapshot = {
  totalSeconds: 0,
  playCount: 0,
  artists: {},
  genres: {},
  days: {},
  tracks: {},
  months: {},
};

function readStats(): ListeningStatsSnapshot {
  if (typeof window === "undefined") return EMPTY_STATS;
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    return {
      totalSeconds: Number(parsed?.totalSeconds) || 0,
      playCount: Number(parsed?.playCount) || 0,
      artists: parsed?.artists && typeof parsed.artists === "object" ? parsed.artists : {},
      genres: parsed?.genres && typeof parsed.genres === "object" ? parsed.genres : {},
      days: parsed?.days && typeof parsed.days === "object" ? parsed.days : {},
      tracks: parsed?.tracks && typeof parsed.tracks === "object" ? parsed.tracks : {},
      months: parsed?.months && typeof parsed.months === "object" ? parsed.months : {},
    };
  } catch {
    return EMPTY_STATS;
  }
}

function monthKey() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function dayKey() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate()
  ).padStart(2, "0")}`;
}

export function useListeningStats() {
  const [stats, setStats] = useState<ListeningStatsSnapshot>(EMPTY_STATS);

  useEffect(() => {
    const timer = window.setTimeout(() => setStats(readStats()), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const record = useCallback((track: TimeTrack) => {
    setStats((previous) => {
      const trackKey = track.videoId || track.id;
      const genreKey = track.genre || "Unknown";
      const mKey = monthKey();
      const dKey = dayKey();
      const prevMonths = previous.months || {};
      const currMonth = prevMonths[mKey] || {
        seconds: 0,
        plays: 0,
        artists: {},
        genres: {},
        tracks: {},
      };
      const nextTracks = trackKey
        ? {
            ...previous.tracks,
            [trackKey]: (previous.tracks[trackKey] || 0) + 1,
          }
        : previous.tracks;
      const nextMonthTracks = trackKey
        ? {
            ...currMonth.tracks,
            [trackKey]: (currMonth.tracks[trackKey] || 0) + 1,
          }
        : currMonth.tracks;
      const next: ListeningStatsSnapshot = {
        totalSeconds: previous.totalSeconds + Math.max(0, track.duration || 0),
        playCount: previous.playCount + 1,
        artists: {
          ...previous.artists,
          [track.artist]: (previous.artists[track.artist] || 0) + 1,
        },
        genres: {
          ...previous.genres,
          [genreKey]: (previous.genres[genreKey] || 0) + 1,
        },
        days: {
          ...previous.days,
          [dKey]: (previous.days[dKey] || 0) + 1,
        },
        tracks: nextTracks,
        months: {
          ...prevMonths,
          [mKey]: {
            seconds: currMonth.seconds + Math.max(0, track.duration || 0),
            plays: currMonth.plays + 1,
            artists: {
              ...currMonth.artists,
              [track.artist]: (currMonth.artists[track.artist] || 0) + 1,
            },
            genres: {
              ...currMonth.genres,
              [genreKey]: (currMonth.genres[genreKey] || 0) + 1,
            },
            tracks: nextMonthTracks,
          },
        },
      };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Statistics remain available for the current session.
      }
      return next;
    });
  }, []);

  const restoreStats = useCallback((snapshot: ListeningStatsSnapshot, mode: "merge" | "replace") => {
    setStats((prev) => {
      const mergeCounts = (left: Record<string, number>, right: Record<string, number>) => {
        const out = { ...left };
        for (const [k, v] of Object.entries(right)) {
          out[k] = (out[k] || 0) + (Number(v) || 0);
        }
        return out;
      };
      const next: ListeningStatsSnapshot =
        mode === "replace"
          ? {
              totalSeconds: Number(snapshot.totalSeconds) || 0,
              playCount: Number(snapshot.playCount) || 0,
              artists: snapshot.artists || {},
              genres: snapshot.genres || {},
              days: snapshot.days || {},
              tracks: snapshot.tracks || {},
              months: snapshot.months || {},
            }
          : {
              totalSeconds: prev.totalSeconds + (Number(snapshot.totalSeconds) || 0),
              playCount: prev.playCount + (Number(snapshot.playCount) || 0),
              artists: mergeCounts(prev.artists, snapshot.artists || {}),
              genres: mergeCounts(prev.genres, snapshot.genres || {}),
              days: mergeCounts(prev.days, snapshot.days || {}),
              tracks: mergeCounts(prev.tracks, snapshot.tracks || {}),
              months: { ...(prev.months || {}), ...(snapshot.months || {}) },
            };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* optional */
      }
      return next;
    });
  }, []);

  return { stats, record, restoreStats };
}
