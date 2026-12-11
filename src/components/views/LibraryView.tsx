"use client";

import React, { useState } from "react";
import {
  ArrowRight,
  CalendarDays,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Heart,
  History,
  LoaderCircle,
  Play,
  Radio,
  RefreshCw,
  X,
} from "lucide-react";
import { TrackRow, type TrackDownloadStatus } from "@/components/track/TrackRow";
import type { TimeTrack } from "@/lib/time/types";
import type { FavoriteArtist, View } from "@/types/music";

interface LibraryViewProps {
  mode: "collection" | "memories";
  favorites: TimeTrack[];
  favoriteArtists?: FavoriteArtist[];
  history: Array<{ id: string; playedAt: number | string | Date; track: TimeTrack }>;
  memoryDate: string;
  today: string;
  currentTrackVideoId?: string;
  isPlaying: boolean;
  isSaved: (track: TimeTrack) => boolean;
  getDownloadStatus?: (track: TimeTrack) => TrackDownloadStatus;
  onSetMemoryDate: (date: string) => void;
  onNavigate: (view: View) => void;
  onChooseTrack: (track: TimeTrack, list: TimeTrack[]) => void;
  onPlayNext: (track: TimeTrack) => void;
  onAddToQueue: (track: TimeTrack) => void;
  onStartRadio: (track: TimeTrack) => void;
  onOpenAddToPlaylist: (track: TimeTrack) => void;
  onToggleFavorite: (track: TimeTrack) => void;
  onDownload: (track: TimeTrack) => void;
  onOpenDetails: (track: TimeTrack) => void;
  onOpenArtist: (artist: string) => void;
  onOpenAlbum?: (album: { title: string; artist: string; artworkUrl?: string }) => void;
  onPlayLikedRadio: () => void;
  localTracks?: TimeTrack[];
  localFolders?: string[];
  scanningLocal?: boolean;
  onAddLocalFolder?: () => void;
  onRemoveLocalFolder?: (folder: string) => void;
  onRescanLocalFolders?: () => void;
}

function localDay(value: string | Date | number) {
  const date = typeof value === "string" || typeof value === "number" ? new Date(value) : value;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function LibraryView({
  mode,
  favorites,
  favoriteArtists = [],
  history,
  memoryDate,
  today,
  currentTrackVideoId,
  isPlaying,
  isSaved,
  getDownloadStatus,
  onSetMemoryDate,
  onNavigate,
  onChooseTrack,
  onPlayNext,
  onAddToQueue,
  onStartRadio,
  onOpenAddToPlaylist,
  onToggleFavorite,
  onDownload,
  onOpenDetails,
  onOpenArtist,
  onOpenAlbum,
  onPlayLikedRadio,
  localTracks = [],
  localFolders = [],
  scanningLocal = false,
  onAddLocalFolder,
  onRemoveLocalFolder,
  onRescanLocalFolders,
}: LibraryViewProps) {
  const [collectionTab, setCollectionTab] = useState<"liked" | "local">("liked");

  if (mode === "collection") {
    return (
      <>
        <div className="page-intro">
          <div>
            <h1>Your Collection</h1>
            <p className="intro-description">
              {favorites.length} saved songs, {favoriteArtists.length} followed artist{favoriteArtists.length === 1 ? "" : "s"}, and {localTracks.length} local library file{localTracks.length === 1 ? "" : "s"}.
            </p>
          </div>
          <div className="library-heading-actions">
            {onAddLocalFolder && (
              <button type="button" className="quiet-button" onClick={onAddLocalFolder}>
                <FolderPlus size={14} /> Add Local Folder
              </button>
            )}
            <button className="quiet-button" onClick={onPlayLikedRadio} disabled={!favorites.length}>
              <Radio size={14} /> Liked radio
            </button>
            <Heart size={28} strokeWidth={1.3} />
          </div>
        </div>

        <div className="search-filter-row" role="tablist" aria-label="Collection sections">
          <button
            type="button"
            role="tab"
            aria-selected={collectionTab === "liked"}
            className={`queue-vibe-chip ${collectionTab === "liked" ? "active" : ""}`}
            onClick={() => setCollectionTab("liked")}
          >
            <Heart size={13} /> Liked Songs ({favorites.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={collectionTab === "local"}
            className={`queue-vibe-chip ${collectionTab === "local" ? "active" : ""}`}
            onClick={() => setCollectionTab("local")}
          >
            <HardDrive size={13} /> Local Music Files ({localTracks.length})
          </button>
        </div>

        {collectionTab === "local" ? (
          <section className="local-library-section" aria-label="Local music library">
            <div className="download-folder-banner">
              <div className="download-folder-info">
                <FolderOpen size={20} className="folder-icon" />
                <div>
                  <strong>Indexed Music Folders ({localFolders.length})</strong>
                  <span className="folder-path">
                    Reads ID3, FLAC, M4A, OGG &amp; WAV metadata + embedded cover artwork from your PC.
                  </span>
                </div>
              </div>
              <div className="folder-banner-actions">
                {onAddLocalFolder && (
                  <button type="button" className="quiet-button" onClick={onAddLocalFolder}>
                    <FolderPlus size={14} /> Add Folder
                  </button>
                )}
                {onRescanLocalFolders && (
                  <button
                    type="button"
                    className="quiet-button"
                    onClick={onRescanLocalFolders}
                    disabled={scanningLocal || localFolders.length === 0}
                  >
                    {scanningLocal ? <LoaderCircle size={14} className="spinner" /> : <RefreshCw size={14} />}
                    {scanningLocal ? "Scanning…" : "Rescan"}
                  </button>
                )}
              </div>
            </div>

            {localFolders.length > 0 && (
              <div className="local-folders-chips">
                {localFolders.map((folder) => (
                  <span key={folder} className="local-folder-chip">
                    <FolderOpen size={12} />
                    <span title={folder}>{folder}</span>
                    {onRemoveLocalFolder && (
                      <button
                        type="button"
                        onClick={() => onRemoveLocalFolder(folder)}
                        aria-label={`Remove folder ${folder}`}
                      >
                        <X size={11} />
                      </button>
                    )}
                  </span>
                ))}
              </div>
            )}

            {localTracks.length > 0 ? (
              <div className="recording-list collection-list">
                {localTracks.map((track, index) => (
                  <TrackRow
                    key={`${track.id}-${index}`}
                    track={track}
                    index={index}
                    list={localTracks}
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
                    onOpenAlbum={onOpenAlbum}
                  />
                ))}
              </div>
            ) : (
              <div className="empty-state">
                <HardDrive size={34} />
                <h2>Bring your local music collection here.</h2>
                <p>Add any folder on your computer containing MP3, FLAC, M4A, OGG, or WAV tracks.</p>
                {onAddLocalFolder && (
                  <button type="button" className="primary-button" onClick={onAddLocalFolder}>
                    <FolderPlus size={15} /> Choose Music Folder
                  </button>
                )}
              </div>
            )}
          </section>
        ) : (
          <>

        {favoriteArtists.length > 0 && (
          <section className="followed-artists-section" aria-label="Followed artists">
            <div className="section-header">
              <div>
                <h2>
                  Followed Artists <span className="small-count">{favoriteArtists.length}</span>
                </h2>
                <p>Click any artist to open their discography, albums &amp; top tracks.</p>
              </div>
            </div>
            <div className="artist-peers-avatar-grid">
              {favoriteArtists.map((artist) => (
                <button
                  key={artist.name}
                  type="button"
                  className="artist-peer-card"
                  onClick={() => onOpenArtist(artist.name)}
                >
                  <span className="artist-peer-avatar">
                    {artist.artworkUrl ? (
                      <img src={artist.artworkUrl} alt={artist.name} loading="lazy" />
                    ) : (
                      <b>{artist.name.slice(0, 2).toUpperCase()}</b>
                    )}
                  </span>
                  <span className="artist-peer-meta">
                    <strong>{artist.name}</strong>
                    <small>Followed Artist</small>
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {favorites.length ? (
          <div className="recording-list collection-list">
            {favorites.map((track, index) => (
              <TrackRow
                key={`${track.id}-${index}`}
                track={track}
                index={index}
                list={favorites}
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
                onOpenAlbum={onOpenAlbum}
              />
            ))}
          </div>
        ) : (
          <div className="empty-state">
            <Heart size={34} />
            <h2>Make room for your favorites.</h2>
            <p>Click the heart icon on any song to add it to your personal collection.</p>
            <button className="primary-button" onClick={() => onNavigate("playlists")}>
              Browse Playlists <ArrowRight size={15} />
            </button>
          </div>
        )}
          </>
        )}
      </>
    );
  }

  // mode === "memories"
  const filteredHistory = history.filter(
    (item) => !memoryDate || localDay(item.playedAt) === memoryDate
  );
  const memoryGroups = filteredHistory.reduce<Record<string, typeof filteredHistory>>(
    (groups, item) => {
      const day = localDay(item.playedAt);
      (groups[day] ??= []).push(item);
      return groups;
    },
    {}
  );

  return (
    <>
      <div className="page-intro">
        <div>
          <h1>Listening History</h1>
          <p className="intro-description">Recent tracks played in Rewind, grouped by day.</p>
        </div>
      </div>

      <div className="memory-date-picker">
        <CalendarDays size={20} />
        <div>
          <strong>Filter by day</strong>
          <span>Pick a date to view past listening</span>
        </div>
        <input
          type="date"
          value={memoryDate}
          max={today || undefined}
          onChange={(event) => onSetMemoryDate(event.target.value)}
          aria-label="Filter memories by date"
        />
        {memoryDate && (
          <button className="quiet-button" onClick={() => onSetMemoryDate("")}>
            All history
            <X size={14} />
          </button>
        )}
      </div>

      {Object.entries(memoryGroups).map(([day, memories]) => (
        <section className="memory-day" key={day}>
          <div className="memory-day-heading">
            <i />
            <h2>
              {new Date(`${day}T12:00:00`).toLocaleDateString("en-US", {
                month: "long",
                day: "numeric",
                year: "numeric",
              })}
            </h2>
            <span>
              {memories.length} {memories.length === 1 ? "song" : "songs"}
            </span>
          </div>
          <div className="recording-list">
            {memories.map((memory, index) => (
              <TrackRow
                key={`${memory.track.id}-${memory.id}-${index}`}
                track={memory.track}
                index={index}
                list={memories.map((m) => m.track)}
                suffix={memory.id}
                isPlayingCurrent={currentTrackVideoId === memory.track.videoId}
                isPlaying={isPlaying}
                isSaved={isSaved(memory.track)}
                downloadStatus={getDownloadStatus?.(memory.track)}
                onChoose={onChooseTrack}
                onPlayNext={onPlayNext}
                onAddToQueue={onAddToQueue}
                onStartRadio={onStartRadio}
                onOpenAddToPlaylist={onOpenAddToPlaylist}
                onToggleFavorite={onToggleFavorite}
                onDownload={onDownload}
                onOpenDetails={onOpenDetails}
                onOpenArtist={onOpenArtist}
                onOpenAlbum={onOpenAlbum}
              />
            ))}
          </div>
        </section>
      ))}

      {!filteredHistory.length && (
        <div className="empty-state">
          <History size={34} />
          <h2>{memoryDate ? "No listening on this date." : "Your history starts now."}</h2>
          <p>Songs are recorded here as soon as you press play.</p>
          <button className="primary-button" onClick={() => onNavigate("explore")}>
            Start Listening <Play size={14} fill="currentColor" />
          </button>
        </div>
      )}
    </>
  );
}
