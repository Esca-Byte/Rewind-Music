"use client";

import React, { useMemo, useState } from "react";
import { ArrowUpRight, Clock3, LoaderCircle, Play, ScrollText, Search, Users, X } from "lucide-react";
import { TrackRow, type TrackDownloadStatus } from "@/components/track/TrackRow";
import {
  matchTrackToYouTube,
  searchTracksByLyrics,
  type LyricsSearchHit,
} from "@/lib/tauri-audio";
import { clock, type TimeTrack } from "@/lib/time/types";
import { primaryArtistName } from "@/lib/time/smart-queue";

type SearchFilterTab = "all" | "songs" | "artists" | "lyrics";

interface SearchViewProps {
  query: string;
  searchedFor: string;
  searching: boolean;
  searchError: string;
  results: TimeTrack[];
  recentSearches: string[];
  currentTrackVideoId?: string;
  isPlaying: boolean;
  isSaved: (track: TimeTrack) => boolean;
  getDownloadStatus?: (track: TimeTrack) => TrackDownloadStatus;
  onSetQuery: (q: string) => void;
  onRunSearch: (q: string) => void;
  onRemoveRecentSearch: (q: string) => void;
  onClearRecentSearches: () => void;
  onChooseTrack: (track: TimeTrack, list: TimeTrack[]) => void;
  onPlayNext: (track: TimeTrack) => void;
  onAddToQueue: (track: TimeTrack) => void;
  onStartRadio: (track: TimeTrack) => void;
  onOpenAddToPlaylist: (track: TimeTrack) => void;
  onToggleFavorite: (track: TimeTrack) => void;
  onDownload: (track: TimeTrack) => void;
  onOpenDetails: (track: TimeTrack) => void;
  onOpenArtist: (artist: string) => void;
}

export function SearchView({
  query,
  searchedFor,
  searching,
  searchError,
  results,
  recentSearches,
  currentTrackVideoId,
  isPlaying,
  isSaved,
  getDownloadStatus,
  onSetQuery,
  onRunSearch,
  onRemoveRecentSearch,
  onClearRecentSearches,
  onChooseTrack,
  onPlayNext,
  onAddToQueue,
  onStartRadio,
  onOpenAddToPlaylist,
  onToggleFavorite,
  onDownload,
  onOpenDetails,
  onOpenArtist,
}: SearchViewProps) {
  const [filterTab, setFilterTab] = useState<SearchFilterTab>("all");
  const [lyricsQuery, setLyricsQuery] = useState("");
  const [lyricsHits, setLyricsHits] = useState<LyricsSearchHit[]>([]);
  const [lyricsSearching, setLyricsSearching] = useState(false);
  const [lyricsSearchedFor, setLyricsSearchedFor] = useState("");
  const [matchingHitId, setMatchingHitId] = useState<number | null>(null);

  const runLyricsSearch = async (raw: string) => {
    const clean = raw.trim();
    if (clean.length < 3) return;
    setFilterTab("lyrics");
    setLyricsQuery(clean);
    setLyricsSearching(true);
    setLyricsSearchedFor(clean);
    try {
      const hits = await searchTracksByLyrics(clean);
      setLyricsHits(hits);
    } catch {
      setLyricsHits([]);
    } finally {
      setLyricsSearching(false);
    }
  };

  const playLyricsHit = async (hit: LyricsSearchHit) => {
    setMatchingHitId(hit.id);
    try {
      const matched = await matchTrackToYouTube(hit.artist, hit.title);
      if (matched?.videoId) {
        const track: TimeTrack = {
          id: matched.videoId,
          videoId: matched.videoId,
          title: matched.title || hit.title,
          artist: hit.artist,
          album: hit.album,
          year: null,
          genre: "Lyrics Match",
          duration: matched.duration || hit.duration || 180,
          cover: matched.cover || `https://i.ytimg.com/vi/${matched.videoId}/hqdefault.jpg`,
          source: "youtube",
        };
        onChooseTrack(track, [track]);
        return;
      }
    } catch {
      /* fallback to normal search below */
    } finally {
      setMatchingHitId(null);
    }
    const fallback = `${hit.title} ${hit.artist}`;
    onSetQuery(fallback);
    void onRunSearch(fallback);
    setFilterTab("all");
  };

  const matchedArtists = useMemo(() => {
    const seen = new Map<string, { name: string; count: number; cover: string }>();
    for (const track of results) {
      const name = primaryArtistName(track.artist);
      if (!name || name === "YouTube Artist") continue;
      const key = name.toLowerCase();
      const prev = seen.get(key);
      if (prev) {
        prev.count += 1;
      } else {
        seen.set(key, { name, count: 1, cover: track.cover });
      }
    }
    return Array.from(seen.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [results]);

  return (
    <>
      <div className="page-intro">
        <div>
          <h1>{searching ? "Finding songs…" : "Search"}</h1>
          <p className="intro-description">
            InnerTube &amp; JioSaavn catalog search. Press Enter to play immediately.
          </p>
        </div>
        <span className="full-length-badge">
          <span />
          FULL RECORDINGS
        </span>
      </div>

      {recentSearches.length > 0 && (
        <section className="recent-searches-bar" aria-label="Recent searches">
          <span className="recent-searches-label">
            <Clock3 size={12} /> Recent
          </span>
          <div className="recent-searches-pills">
            {recentSearches.map((term) => (
              <div key={term} className="recent-search-chip">
                <button
                  type="button"
                  onClick={() => {
                    onSetQuery(term);
                    void onRunSearch(term);
                  }}
                >
                  {term}
                </button>
                <button
                  type="button"
                  className="recent-search-remove"
                  onClick={() => onRemoveRecentSearch(term)}
                  aria-label={`Remove ${term}`}
                >
                  <X size={11} />
                </button>
              </div>
            ))}
          </div>
          <button type="button" className="text-link recent-clear-btn" onClick={onClearRecentSearches}>
            Clear
          </button>
        </section>
      )}

      {searchError && (
        <div className="rewind-alert" role="alert">
          {searchError}
          <button onClick={() => void onRunSearch(query)}>Try again</button>
        </div>
      )}

      {searching ? (
        <div className="search-skeletons" aria-label="Searching music tracks">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i}>
              <i />
              <span />
              <b />
            </div>
          ))}
        </div>
      ) : (
        <>
          <div className="search-filter-row" role="tablist" aria-label="Filter search results">
            {(
              [
                ...(results.length > 0
                  ? ([
                      { id: "all", label: `All (${results.length})` },
                      { id: "songs", label: `Songs (${results.length})` },
                      { id: "artists", label: `Artists (${matchedArtists.length})` },
                    ] as const)
                  : []),
                { id: "lyrics", label: `By Lyrics${lyricsHits.length ? ` (${lyricsHits.length})` : ""}` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={filterTab === tab.id}
                className={`queue-vibe-chip ${filterTab === tab.id ? "active" : ""}`}
                onClick={() => {
                  setFilterTab(tab.id);
                  if (tab.id === "lyrics" && query.trim().length >= 3 && query.trim() !== lyricsSearchedFor) {
                    void runLyricsSearch(query);
                  }
                }}
              >
                {tab.id === "lyrics" && <ScrollText size={12} />}
                {tab.label}
              </button>
            ))}
          </div>

          {filterTab === "lyrics" ? (
            <section className="lyrics-search-panel" aria-label="Search songs by remembered lyrics">
              <form
                className="lyrics-search-bar"
                onSubmit={(e) => {
                  e.preventDefault();
                  void runLyricsSearch(lyricsQuery || query);
                }}
              >
                <ScrollText size={16} />
                <input
                  type="text"
                  value={lyricsQuery || query}
                  onChange={(e) => setLyricsQuery(e.target.value)}
                  placeholder="Type any remembered lyric line (e.g. 'say you'll never let me go' or 'kalli kalli reejh')…"
                  aria-label="Search by lyrics line"
                />
                <button type="submit" className="primary-button" disabled={lyricsSearching}>
                  {lyricsSearching ? <LoaderCircle size={14} className="spinner" /> : <Search size={14} />}
                  {lyricsSearching ? "Finding…" : "Find Song"}
                </button>
              </form>

              {lyricsSearching ? (
                <div className="search-skeletons" aria-label="Searching lyrics">
                  {Array.from({ length: 4 }, (_, i) => (
                    <div key={i}>
                      <i />
                      <span />
                      <b />
                    </div>
                  ))}
                </div>
              ) : lyricsHits.length > 0 ? (
                <div className="lyrics-hits-list">
                  {lyricsHits.map((hit) => (
                    <div key={`${hit.id}-${hit.title}`} className="lyrics-hit-card">
                      <div className="lyrics-hit-copy">
                        <div className="lyrics-hit-head">
                          <strong>{hit.title}</strong>
                          <span>
                            {hit.artist} · {clock(hit.duration)}
                            {hit.hasSynced ? " · Synced" : ""}
                          </span>
                        </div>
                        <blockquote className="lyric-search-snippet">
                          &ldquo;{hit.snippet}&rdquo;
                        </blockquote>
                      </div>
                      <div className="lyrics-hit-actions">
                        <button
                          type="button"
                          className="primary-button"
                          onClick={() => void playLyricsHit(hit)}
                          disabled={matchingHitId === hit.id}
                        >
                          {matchingHitId === hit.id ? (
                            <LoaderCircle size={14} className="spinner" />
                          ) : (
                            <Play size={14} fill="currentColor" />
                          )}
                          Play
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="empty-state">
                  <ScrollText size={32} />
                  <h2>{lyricsSearchedFor ? `No lyric matches for “${lyricsSearchedFor}”.` : "Find a song from a lyric line."}</h2>
                  <p>Enter 3 or more words from a chorus or verse to match tracks via LRCLIB and stream them instantly.</p>
                </div>
              )}
            </section>
          ) : (
            <>
              {matchedArtists.length > 0 && (filterTab === "all" || filterTab === "artists") && (
                <section className="search-artists-strip">
                  <div className="results-caption">
                    <span>Artists</span>
                    <span>Click to open Artist Hub</span>
                  </div>
                  <div className="search-artists-grid">
                    {matchedArtists.map((artist) => (
                      <button
                        key={artist.name}
                        type="button"
                        className="search-artist-card"
                        onClick={() => onOpenArtist(artist.name)}
                      >
                        <img src={artist.cover} alt={artist.name} loading="lazy" />
                        <span>
                          <strong>{artist.name}</strong>
                          <small>
                            <Users size={11} /> {artist.count} matched song{artist.count === 1 ? "" : "s"}
                          </small>
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {filterTab !== "artists" && (
                <>
                  {results.length > 0 && (
                    <div className="results-caption">
                      <span>
                        {results.length} results{" "}
                        {searchedFor && (
                          <>
                            for <strong>“{searchedFor}”</strong>
                          </>
                        )}
                      </span>
                      <span>YouTube Music</span>
                    </div>
                  )}

                  <div className="recording-list search-list">
                    {results.map((track, index) => (
                      <TrackRow
                        key={`${track.id}-${index}`}
                        track={track}
                        index={index}
                        list={[track]}
                        isPlayingCurrent={currentTrackVideoId === track.videoId}
                        isPlaying={isPlaying}
                        isSaved={isSaved(track)}
                        downloadStatus={getDownloadStatus?.(track)}
                        onChoose={onChooseTrack}
                        onPlayNext={onPlayNext}
                        onAddToQueue={onAddToQueue}
                        onStartRadio={onStartRadio}
                        onOpenAddToPlaylist={onOpenAddToPlaylist}
                        onToggleFavorite={onToggleFavorite}
                        onDownload={onDownload}
                        onOpenDetails={onOpenDetails}
                        onOpenArtist={onOpenArtist}
                      />
                    ))}
                  </div>
                </>
              )}

              {results.length === 0 && !searchError && (
                <div className="empty-state">
                  <Search size={34} />
                  <h2>Search millions of songs on YouTube Music.</h2>
                  <p>Type any song name, artist, or switch to &ldquo;By Lyrics&rdquo; to find tracks by a remembered line.</p>
                  <div>
                    {[
                      "Arz Kiya Hai Anuv Jain",
                      "Die With A Smile Bruno Mars",
                      "TREASURE NALLY-NA",
                    ].map((suggestion) => (
                      <button
                        key={suggestion}
                        onClick={() => {
                          onSetQuery(suggestion);
                          void onRunSearch(suggestion);
                        }}
                      >
                        {suggestion}
                        <ArrowUpRight size={13} />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}
