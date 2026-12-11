"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowLeft,
  Disc3,
  Heart,
  ListPlus,
  LoaderCircle,
  Pin,
  Play,
  Shuffle,
  Users,
} from "lucide-react";
import { TrackRow, type TrackDownloadStatus } from "@/components/track/TrackRow";
import {
  fetchAlbumDetailsNative,
  isTauriEnvironment,
  type AlbumDetailsPayload,
} from "@/lib/tauri-audio";
import type { TimeTrack } from "@/lib/time/types";

export interface SelectedAlbumRef {
  id?: string;
  title: string;
  artist: string;
  year?: string;
  artworkUrl?: string;
  releaseType?: string;
}

interface AlbumViewProps {
  album: SelectedAlbumRef;
  localTracks: TimeTrack[];
  currentTrackVideoId?: string;
  isPlaying: boolean;
  isPinned?: boolean;
  onTogglePinAlbum?: (album: SelectedAlbumRef, resolvedCover: string) => void;
  isSaved: (track: TimeTrack) => boolean;
  getDownloadStatus?: (track: TimeTrack) => TrackDownloadStatus;
  onBack: () => void;
  onOpenArtist: (artist: string) => void;
  onChooseTrack: (track: TimeTrack, list: TimeTrack[]) => void;
  onPlayNext: (track: TimeTrack) => void;
  onAddToQueue: (track: TimeTrack) => void;
  onQueueAlbum: (tracks: TimeTrack[], title: string) => void;
  onSaveAllAlbumTracks: (tracks: TimeTrack[], title: string) => void;
  onStartRadio: (track: TimeTrack) => void;
  onOpenAddToPlaylist: (track: TimeTrack) => void;
  onToggleFavorite: (track: TimeTrack) => void;
  onDownload: (track: TimeTrack) => void;
  onOpenDetails: (track: TimeTrack) => void;
}

export function AlbumView({
  album,
  localTracks,
  currentTrackVideoId,
  isPlaying,
  isPinned = false,
  onTogglePinAlbum,
  isSaved,
  getDownloadStatus,
  onBack,
  onOpenArtist,
  onChooseTrack,
  onPlayNext,
  onAddToQueue,
  onQueueAlbum,
  onSaveAllAlbumTracks,
  onStartRadio,
  onOpenAddToPlaylist,
  onToggleFavorite,
  onDownload,
  onOpenDetails,
}: AlbumViewProps) {
  const [resolved, setResolved] = useState<{
    key: string;
    payload: AlbumDetailsPayload | null;
  }>({ key: "", payload: null });

  const lookupKey = `${album.id || ""}:${album.title}:${album.artist}`;

  useEffect(() => {
    if (!album.title.trim() || !isTauriEnvironment()) return;
    let cancelled = false;
    void fetchAlbumDetailsNative(album.id, album.title, album.artist)
      .then((payload) => {
        if (!cancelled) {
          setResolved({ key: lookupKey, payload });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setResolved({ key: lookupKey, payload: null });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [album.artist, album.id, album.title, lookupKey]);

  const loading = isTauriEnvironment() && resolved.key !== lookupKey;
  const payload = resolved.key === lookupKey ? resolved.payload : null;

  const localMatchingTracks = localTracks.filter(
    (t) =>
      t.album?.trim().toLowerCase() === album.title.trim().toLowerCase() &&
      (!album.artist.trim() ||
        t.artist.toLowerCase().includes(album.artist.trim().toLowerCase()))
  );

  const tracks = payload?.tracks?.length ? payload.tracks : localMatchingTracks;
  const displayTitle = payload?.title || album.title;
  const displayArtist = payload?.artist || album.artist;
  const displayYear = payload?.year || album.year || "";
  const displayType = payload?.releaseType || album.releaseType || "Album";
  const displayCover = payload?.artworkUrl || album.artworkUrl || tracks[0]?.cover || "";
  const totalMinutes = Math.round(tracks.reduce((sum, t) => sum + (t.duration || 180), 0) / 60);

  const playAlbum = (shuffled = false) => {
    if (!tracks.length) return;
    const list = shuffled ? [...tracks].sort(() => Math.random() - 0.5) : tracks;
    onChooseTrack(list[0], list);
  };

  return (
    <div className="album-hub-view">
      <button type="button" className="quiet-button artist-back-btn" onClick={onBack}>
        <ArrowLeft size={14} /> Back
      </button>

      <section className="playlist-hero-banner album-hero-banner">
        <div className="playlist-hero-artwork">
          {displayCover ? (
            <img src={displayCover} alt={displayTitle} />
          ) : (
            <div className="album-cover-fallback">
              <Disc3 size={48} />
            </div>
          )}
          <span className="playlist-pill-tag">{displayType.toUpperCase()}</span>
        </div>
        <div className="playlist-hero-body">
          <h2>{displayTitle}</h2>
          <p className="album-hero-artist-row">
            <button
              type="button"
              className="lyrics-artist-link"
              onClick={() => onOpenArtist(displayArtist)}
            >
              <Users size={14} /> {displayArtist}
            </button>
            {displayYear ? <span> · {displayYear}</span> : null}
          </p>
          <div className="playlist-specs">
            <span>
              <strong>{tracks.length}</strong> tracks
            </span>
            <i />
            <span>
              <strong>{totalMinutes}</strong> minutes
            </span>
          </div>
          <div className="playlist-cta-row">
            <button
              type="button"
              className="primary-button"
              onClick={() => playAlbum(false)}
              disabled={!tracks.length}
            >
              <Play size={16} fill="currentColor" /> Play Album
            </button>
            <button
              type="button"
              className="quiet-button"
              onClick={() => playAlbum(true)}
              disabled={!tracks.length}
            >
              <Shuffle size={15} /> Shuffle
            </button>
            <button
              type="button"
              className="quiet-button"
              onClick={() => onQueueAlbum(tracks, displayTitle)}
              disabled={!tracks.length}
            >
              <ListPlus size={15} /> Queue Album
            </button>
            <button
              type="button"
              className="quiet-button"
              onClick={() => onSaveAllAlbumTracks(tracks, displayTitle)}
              disabled={!tracks.length}
            >
              <Heart size={15} /> Save All
            </button>
            {onTogglePinAlbum && (
              <button
                type="button"
                className={`quiet-button ${isPinned ? "is-followed-artist" : ""}`}
                onClick={() =>
                  onTogglePinAlbum(
                    {
                      ...album,
                      title: displayTitle,
                      artist: displayArtist,
                      year: displayYear,
                      releaseType: displayType,
                    },
                    displayCover
                  )
                }
                aria-pressed={isPinned}
              >
                <Pin size={15} /> {isPinned ? "Pinned" : "Pin Album"}
              </button>
            )}
          </div>
        </div>
      </section>

      <section className="album-tracks-section">
        <div className="section-header">
          <div>
            <h2>
              Tracklist <span className="small-count">{tracks.length}</span>
            </h2>
            <p>Ordered album tracks matched cleanly for instant playback.</p>
          </div>
          {loading && (
            <span className="artist-loading-badge">
              <LoaderCircle size={13} className="spinner" /> Matching album tracks…
            </span>
          )}
        </div>

        {loading && tracks.length === 0 ? (
          <div className="search-skeletons" aria-label="Loading album tracklist">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i}>
                <i />
                <span />
                <b />
              </div>
            ))}
          </div>
        ) : tracks.length > 0 ? (
          <div className="recording-list">
            {tracks.map((track, index) => (
              <TrackRow
                key={`${track.id}-${index}`}
                track={track}
                index={index}
                list={tracks}
                suffix="album"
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
        ) : (
          <div className="empty-state">
            <Disc3 size={34} />
            <h3>No tracks found for this release</h3>
            <p>Open the artist hub to explore all available recordings by {displayArtist}.</p>
            <button type="button" className="primary-button" onClick={() => onOpenArtist(displayArtist)}>
              Open {displayArtist}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
