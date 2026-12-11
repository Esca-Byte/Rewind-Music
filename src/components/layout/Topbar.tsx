"use client";

import React, { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  ArrowUpLeft,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Command,
  Copy,
  CircleUserRound,
  Minus,
  Search,
  Shuffle,
  Square,
  Users,
  X,
} from "lucide-react";
import type { View, ActivePlaylistDisplay } from "@/types/music";
import { fetchSearchSuggestions, isTauriEnvironment } from "@/lib/tauri-audio";
import { primaryArtistName } from "@/lib/time/smart-queue";
import type { TimeTrack } from "@/lib/time/types";

interface TopbarProps {
  view: View;
  query: string;
  setQuery: (q: string) => void;
  activePlaylist: ActivePlaylistDisplay;
  selectedArtist?: string;
  selectedAlbumTitle?: string;
  recentSearches?: string[];
  allTracks?: TimeTrack[];
  isMaximized: boolean;
  isElectron: boolean;
  totalTracksCount: number;
  canGoBack: boolean;
  canGoForward: boolean;
  searchInputRef: RefObject<HTMLInputElement | null>;
  onNavigate: (view: View) => void;
  onGoBack: () => void;
  onGoForward: () => void;
  onOpenCommandPalette: () => void;
  onRunSearch: (query: string, autoplay?: boolean) => void;
  onOpenArtist?: (artist: string) => void;
  onShuffleAll: () => void;
  onMinimize: (e?: React.MouseEvent) => void;
  onToggleMaximize: (e?: React.MouseEvent) => void;
  onClose: (e?: React.MouseEvent) => void;
}

const navLabels: Record<View, string> = {
  explore: "Explore",
  playlists: "Playlists",
  collection: "My Collection",
  memories: "History",
  downloads: "Downloads",
  stats: "Listening Stats",
  search: "Search",
  settings: "Settings",
  artist: "Artist Hub",
  album: "Album",
};

type AutocompleteItem =
  | { kind: "query"; label: string; isRecent?: boolean }
  | { kind: "artist"; label: string };

export function Topbar({
  view,
  query,
  setQuery,
  activePlaylist,
  selectedArtist,
  selectedAlbumTitle,
  recentSearches = [],
  allTracks = [],
  isMaximized,
  isElectron,
  totalTracksCount,
  canGoBack,
  canGoForward,
  searchInputRef,
  onNavigate,
  onGoBack,
  onGoForward,
  onOpenCommandPalette,
  onRunSearch,
  onOpenArtist,
  onShuffleAll,
  onMinimize,
  onToggleMaximize,
  onClose,
}: TopbarProps) {
  const isDesktop = isElectron || isTauriEnvironment();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [remoteSuggestions, setRemoteSuggestions] = useState<string[]>([]);
  const [highlightIndex, setHighlightIndex] = useState(-1);
  const searchWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2 || !dropdownOpen) {
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void fetchSearchSuggestions(trimmed).then((list) => {
        if (!cancelled) {
          setRemoteSuggestions(list);
        }
      });
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, dropdownOpen]);

  useEffect(() => {
    if (!dropdownOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!searchWrapRef.current?.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [dropdownOpen]);

  const autocompleteItems = useMemo<AutocompleteItem[]>(() => {
    const trimmed = query.trim();
    const lower = trimmed.toLowerCase();

    if (trimmed.length < 2) {
      return recentSearches.slice(0, 5).map((term) => ({
        kind: "query",
        label: term,
        isRecent: true,
      }));
    }

    const items: AutocompleteItem[] = [];
    const seen = new Set<string>([lower]);

    // 1. Matching local artists (up to 2)
    const artistMatches = new Set<string>();
    for (const track of allTracks) {
      const primary = primaryArtistName(track.artist);
      if (primary && primary.toLowerCase().includes(lower) && !artistMatches.has(primary.toLowerCase())) {
        artistMatches.add(primary.toLowerCase());
        items.push({ kind: "artist", label: primary });
        if (artistMatches.size >= 2) break;
      }
    }

    // 2. Live remote YouTube Music autocomplete suggestions
    for (const term of remoteSuggestions) {
      const key = term.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        items.push({ kind: "query", label: term });
      }
      if (items.length >= 7) break;
    }

    // 3. Supplement with matching local song titles if remote hasn't populated yet
    if (items.length < 6) {
      for (const track of allTracks) {
        if (track.title.toLowerCase().includes(lower)) {
          const cleanTitle = track.title.replace(/\s*\([^)]*\)|\s*\[[^\]]*\]/g, "").trim();
          const key = cleanTitle.toLowerCase();
          if (cleanTitle.length >= 2 && !seen.has(key)) {
            seen.add(key);
            items.push({ kind: "query", label: `${cleanTitle} ${primaryArtistName(track.artist)}`.trim() });
          }
          if (items.length >= 6) break;
        }
      }
    }

    return items.slice(0, 7);
  }, [query, recentSearches, remoteSuggestions, allTracks]);

  const breadcrumbSubtitle = (() => {
    switch (view) {
      case "explore":
        return "Trending & For You";
      case "playlists":
        return activePlaylist.title;
      case "collection":
        return "Saved Favorites";
      case "memories":
        return "Listening Timeline";
      case "downloads":
        return "Offline Audio Vault";
      case "stats":
        return "Insights & Streaks";
      case "search":
        return query.trim() ? `Results for “${query.trim()}”` : "Catalog Discovery";
      case "settings":
        return "Preferences & Studio EQ";
      case "artist":
        return selectedArtist || "Artist Spotlight";
      case "album":
        return selectedAlbumTitle || "Album Details";
      default:
        return "Your Music";
    }
  })();

  const applyAutocompleteItem = (item: AutocompleteItem) => {
    setDropdownOpen(false);
    setHighlightIndex(-1);
    if (item.kind === "artist" && onOpenArtist) {
      onOpenArtist(item.label);
      return;
    }
    setQuery(item.label);
    onRunSearch(item.label, false);
  };

  return (
    <header className="rewind-topbar unified-top-menu">
      {/* Full-width drag surface behind controls */}
      <div
        className="topbar-drag-surface"
        data-tauri-drag-region
        onDoubleClick={onToggleMaximize}
      />

      <div className="topbar-left">
        <div className="topbar-nav-arrows" role="group" aria-label="Navigation history">
          <button
            type="button"
            className="topbar-icon-button"
            onClick={onGoBack}
            disabled={!canGoBack}
            aria-label="Go back"
            title="Back"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            className="topbar-icon-button"
            onClick={onGoForward}
            disabled={!canGoForward}
            aria-label="Go forward"
            title="Forward"
          >
            <ChevronRight size={16} />
          </button>
        </div>
        <div className="page-breadcrumb">
          <span>{navLabels[view] || "Explore"}</span>
          <strong>{breadcrumbSubtitle}</strong>
        </div>
      </div>

      {/* Drag handle spacer between left and center */}
      <div
        className="topbar-drag-spacer"
        data-tauri-drag-region
        onDoubleClick={onToggleMaximize}
      />

      <div className="topbar-center" ref={searchWrapRef}>
        <form
          className="global-search"
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            if (highlightIndex >= 0 && highlightIndex < autocompleteItems.length) {
              applyAutocompleteItem(autocompleteItems[highlightIndex]);
              return;
            }
            setDropdownOpen(false);
            onRunSearch(query, true);
          }}
        >
          <Search size={15} />
          <input
            ref={searchInputRef}
            role="combobox"
            value={query}
            maxLength={120}
            placeholder="Search any song, artist, or mood…"
            aria-label="Search songs and artists"
            aria-autocomplete="list"
            aria-controls="topbar-search-listbox"
            aria-expanded={dropdownOpen && autocompleteItems.length > 0}
            onFocus={() => setDropdownOpen(true)}
            onChange={(event) => {
              const val = event.target.value;
              setQuery(val);
              setHighlightIndex(-1);
              setDropdownOpen(true);
              if (val.trim().length < 2) {
                setRemoteSuggestions([]);
              }
              if (val.trim().length >= 2 && view !== "search") {
                onNavigate("search");
              }
            }}
            onKeyDown={(event) => {
              if (!dropdownOpen || autocompleteItems.length === 0) return;
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setHighlightIndex((prev) => (prev + 1) % autocompleteItems.length);
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                setHighlightIndex((prev) => (prev <= 0 ? autocompleteItems.length - 1 : prev - 1));
              } else if (event.key === "Escape") {
                setDropdownOpen(false);
                setHighlightIndex(-1);
              }
            }}
          />
          {query ? (
            <button
              className="clear-search"
              type="button"
              onClick={() => {
                setQuery("");
                setRemoteSuggestions([]);
                setHighlightIndex(-1);
                onNavigate("explore");
              }}
              aria-label="Clear search"
            >
              <X size={14} />
            </button>
          ) : (
            <button
              type="button"
              className="search-cmd-hint"
              onClick={onOpenCommandPalette}
              title="Open Command Palette (Ctrl+K)"
            >
              <Command size={11} />K
            </button>
          )}
        </form>

        {dropdownOpen && autocompleteItems.length > 0 && (
          <div
            id="topbar-search-listbox"
            className="topbar-search-autocomplete"
            role="listbox"
            aria-label="Search suggestions"
          >
            {autocompleteItems.map((item, idx) => (
              <button
                key={`${item.kind}-${item.label}`}
                type="button"
                role="option"
                aria-selected={idx === highlightIndex}
                className={`topbar-suggest-item ${idx === highlightIndex ? "is-highlighted" : ""}`}
                onMouseEnter={() => setHighlightIndex(idx)}
                onClick={() => applyAutocompleteItem(item)}
              >
                <span className="topbar-suggest-icon">
                  {item.kind === "artist" ? (
                    <Users size={13} />
                  ) : item.isRecent ? (
                    <Clock3 size={13} />
                  ) : (
                    <Search size={13} />
                  )}
                </span>
                <span className="topbar-suggest-text">
                  <strong>{item.label}</strong>
                  {item.kind === "artist" && <small>Artist Hub</small>}
                  {item.kind === "query" && item.isRecent && <small>Recent</small>}
                </span>
                <ArrowUpLeft size={12} className="topbar-suggest-arrow" />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Drag handle spacer between center and right */}
      <div
        className="topbar-drag-spacer"
        data-tauri-drag-region
        onDoubleClick={onToggleMaximize}
      />

      <div className="topbar-right">
        <button
          type="button"
          className="topbar-profile-button"
          onClick={() => onNavigate("settings")}
          aria-label="Open profile settings"
        >
          <span><CircleUserRound size={17} /></span>
          <strong>Rewind listener</strong>
        </button>
        <button
          type="button"
          className="today-button"
          onClick={onShuffleAll}
        >
          <Shuffle size={14} />
          Shuffle All ({totalTracksCount})
        </button>

        {isDesktop ? (
          <div className="window-controls-deck">
            <button
              type="button"
              className="win-ctrl-btn win-minimize-btn"
              onClick={onMinimize}
              title="Minimize Window"
              aria-label="Minimize Window"
            >
              <Minus size={13} strokeWidth={2} />
            </button>
            <button
              type="button"
              className="win-ctrl-btn win-maximize-btn"
              onClick={onToggleMaximize}
              title={isMaximized ? "Restore Window" : "Maximize Window"}
              aria-label={isMaximized ? "Restore Window" : "Maximize Window"}
            >
              {isMaximized ? (
                <Copy size={11} strokeWidth={2} />
              ) : (
                <Square size={11} strokeWidth={2} />
              )}
            </button>
            <button
              type="button"
              className="win-ctrl-btn win-close-btn"
              onClick={onClose}
              title="Close Window"
              aria-label="Close Window"
            >
              <X size={14} strokeWidth={2} />
            </button>
          </div>
        ) : (
          <div className="web-stream-pill">WEB</div>
        )}
      </div>
    </header>
  );
}
