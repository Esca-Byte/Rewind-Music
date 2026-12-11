"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ListenerLibrary, ListeningMemory, TimeTrack } from "@/lib/time/types";
import type { FavoriteArtist } from "@/types/music";

const LOCAL_STORAGE_KEY = "rewind_local_library_cache";
const ARTISTS_STORAGE_KEY = "rewind_favorite_artists_v1";

function readLocalCache(): ListenerLibrary {
  if (typeof window === "undefined") return { favorites: [], history: [] };
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return { favorites: [], history: [] };
    const parsed = JSON.parse(raw);
    return {
      favorites: Array.isArray(parsed?.favorites) ? parsed.favorites : [],
      history: Array.isArray(parsed?.history) ? parsed.history : [],
    };
  } catch {
    return { favorites: [], history: [] };
  }
}

function writeLocalCache(data: ListenerLibrary) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore quota errors
  }
}

function readFavoriteArtists(): FavoriteArtist[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(ARTISTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((a): a is FavoriteArtist => Boolean(a && typeof a.name === "string"))
      : [];
  } catch {
    return [];
  }
}

function writeFavoriteArtists(artists: FavoriteArtist[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(ARTISTS_STORAGE_KEY, JSON.stringify(artists));
  } catch {
    /* optional */
  }
}

export function useListeningLibrary() {
  const [library, setLibrary] = useState<ListenerLibrary>({ favorites: [], history: [] });
  const [favoriteArtists, setFavoriteArtists] = useState<FavoriteArtist[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(new Set<string>());

  const load = useCallback(() => {
    const cached = readLocalCache();
    setLibrary(cached);
    setFavoriteArtists(readFavoriteArtists());
    setReady(true);
    setError("");
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const favorite = useCallback(async (track: TimeTrack, saved: boolean) => {
    if (pending.current.has(track.id)) return false;
    pending.current.add(track.id);
    try {
      setLibrary((prev) => {
        const updated = {
          ...prev,
          favorites: saved
            ? [track, ...prev.favorites.filter((t) => t.videoId !== track.videoId && t.id !== track.id)]
            : prev.favorites.filter((t) => t.id !== track.id && t.videoId !== track.videoId),
        };
        writeLocalCache(updated);
        return updated;
      });
      setError("");
      return true;
    } finally {
      pending.current.delete(track.id);
    }
  }, []);

  const listen = useCallback(async (track: TimeTrack) => {
    const memory: ListeningMemory = {
      id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      track,
      playedAt: new Date().toISOString(),
    };
    setLibrary((prev) => {
      const updated = {
        ...prev,
        history: [memory, ...prev.history.filter((item) => item.track.videoId !== track.videoId)].slice(0, 500),
      };
      writeLocalCache(updated);
      return updated;
    });
  }, []);

  const isArtistFollowed = useCallback(
    (name: string) => {
      const lower = name.trim().toLowerCase();
      return Boolean(lower && favoriteArtists.some((a) => a.name.toLowerCase() === lower));
    },
    [favoriteArtists]
  );

  const toggleFavoriteArtist = useCallback((name: string, artworkUrl?: string): boolean => {
    const clean = name.trim();
    if (!clean) return false;
    const lower = clean.toLowerCase();
    let nowFollowing = false;
    setFavoriteArtists((prev) => {
      const exists = prev.some((a) => a.name.toLowerCase() === lower);
      const next = exists
        ? prev.filter((a) => a.name.toLowerCase() !== lower)
        : [{ name: clean, artworkUrl, followedAt: Date.now() }, ...prev];
      nowFollowing = !exists;
      writeFavoriteArtists(next);
      return next;
    });
    return nowFollowing;
  }, []);

  const restoreLibrarySnapshot = useCallback(
    (
      snapshot: {
        favorites: TimeTrack[];
        history: ListeningMemory[];
        favoriteArtists: FavoriteArtist[];
      },
      mode: "merge" | "replace"
    ) => {
      if (mode === "replace") {
        const nextLib: ListenerLibrary = {
          favorites: snapshot.favorites.slice(0, 1000),
          history: snapshot.history.slice(0, 500),
        };
        setLibrary(nextLib);
        writeLocalCache(nextLib);
        const nextArtists = snapshot.favoriteArtists.slice(0, 200);
        setFavoriteArtists(nextArtists);
        writeFavoriteArtists(nextArtists);
        return;
      }

      setLibrary((prev) => {
        const favMap = new Map<string, TimeTrack>();
        for (const t of [...prev.favorites, ...snapshot.favorites]) {
          const key = t.videoId || t.id;
          if (!favMap.has(key)) favMap.set(key, t);
        }
        const histMap = new Map<string, ListeningMemory>();
        for (const m of [...prev.history, ...snapshot.history]) {
          const key = m.track.videoId || m.track.id;
          if (!histMap.has(key)) histMap.set(key, m);
        }
        const merged: ListenerLibrary = {
          favorites: Array.from(favMap.values()).slice(0, 1000),
          history: Array.from(histMap.values()).slice(0, 500),
        };
        writeLocalCache(merged);
        return merged;
      });

      setFavoriteArtists((prev) => {
        const artistMap = new Map<string, FavoriteArtist>();
        for (const a of [...prev, ...snapshot.favoriteArtists]) {
          const key = a.name.trim().toLowerCase();
          if (key && !artistMap.has(key)) artistMap.set(key, a);
        }
        const merged = Array.from(artistMap.values()).slice(0, 200);
        writeFavoriteArtists(merged);
        return merged;
      });
    },
    []
  );

  return {
    ...library,
    favoriteArtists,
    ready,
    error,
    reload: load,
    favorite,
    listen,
    isArtistFollowed,
    toggleFavoriteArtist,
    restoreLibrarySnapshot,
  };
}
