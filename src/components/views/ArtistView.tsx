"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Check,
  Disc3,
  LoaderCircle,
  Pin,
  Play,
  Radio,
  Shuffle,
  Sparkles,
  UserPlus,
  Users,
} from "lucide-react";
import { TrackRow, type TrackDownloadStatus } from "@/components/track/TrackRow";
import { getTrackCoverUrl } from "@/components/time/album-object";
import {
  fetchArtistProfileNative,
  fetchGenreRadioTracks,
  isTauriEnvironment,
  type ArtistAlbumRelease,
  type ArtistPortraitResult,
} from "@/lib/tauri-audio";
import { getCuratedScenePeers, primaryArtistName } from "@/lib/time/smart-queue";
import type { TimeTrack } from "@/lib/time/types";

interface ArtistViewProps {
  artistName: string;
  localTracks: TimeTrack[];
  currentTrackVideoId?: string;
  isPlaying: boolean;
  isFollowed?: boolean;
  onToggleFollowArtist?: (name: string, artworkUrl?: string) => void;
  isPinned?: boolean;
  onTogglePinArtist?: (name: string, artworkUrl?: string) => void;
  isSaved: (track: TimeTrack) => boolean;
  getDownloadStatus?: (track: TimeTrack) => TrackDownloadStatus;
  onBack: () => void;
  onOpenArtist: (artist: string) => void;
  onOpenAlbum?: (album: { id?: string; title: string; artist: string; year?: string; artworkUrl?: string; releaseType?: string }) => void;
  onRunSearch?: (query: string) => void;
  onChooseTrack: (track: TimeTrack, list: TimeTrack[]) => void;
  onPlayNext: (track: TimeTrack) => void;
  onAddToQueue: (track: TimeTrack) => void;
  onStartRadio: (track: TimeTrack) => void;
  onOpenAddToPlaylist: (track: TimeTrack) => void;
  onToggleFavorite: (track: TimeTrack) => void;
  onDownload: (track: TimeTrack) => void;
  onOpenDetails?: (track: TimeTrack) => void;
}

export function ArtistView({
  artistName,
  localTracks,
  currentTrackVideoId,
  isPlaying,
  isFollowed = false,
  onToggleFollowArtist,
  isPinned = false,
  onTogglePinArtist,
  isSaved,
  getDownloadStatus,
  onBack,
  onOpenArtist,
  onOpenAlbum,
  onRunSearch,
  onChooseTrack,
  onPlayNext,
  onAddToQueue,
  onStartRadio,
  onOpenAddToPlaylist,
  onToggleFavorite,
  onDownload,
  onOpenDetails,
}: ArtistViewProps) {
  const cleanName = primaryArtistName(artistName) || artistName;
  const [profileState, setProfileState] = useState<{
    artist: string;
    artworkUrl: string;
    fansSubtitle: string;
    tracks: TimeTrack[];
    relatedArtists: ArtistPortraitResult[];
    albums: ArtistAlbumRelease[];
  }>({
    artist: "",
    artworkUrl: "",
    fansSubtitle: "",
    tracks: [],
    relatedArtists: [],
    albums: [],
  });

  useEffect(() => {
    if (!cleanName || !isTauriEnvironment()) return;
    let cancelled = false;

    void fetchArtistProfileNative(cleanName)
      .then(async (profile) => {
        if (cancelled) return;
        if (profile && profile.topTracks.length > 0) {
          setProfileState({
            artist: cleanName,
            artworkUrl: profile.artworkUrl,
            fansSubtitle: profile.fansSubtitle,
            tracks: profile.topTracks,
            relatedArtists: profile.relatedArtists,
            albums: profile.albums,
          });
          return;
        }
        const fallbackTracks = await fetchGenreRadioTracks(`${cleanName} top songs`, cleanName, 18);
        if (!cancelled) {
          setProfileState({
            artist: cleanName,
            artworkUrl: profile?.artworkUrl || "",
            fansSubtitle: profile?.fansSubtitle || "",
            tracks: fallbackTracks,
            relatedArtists: profile?.relatedArtists || [],
            albums: profile?.albums || [],
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setProfileState({
            artist: cleanName,
            artworkUrl: "",
            fansSubtitle: "",
            tracks: [],
            relatedArtists: [],
            albums: [],
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [cleanName]);

  const loading = isTauriEnvironment() && profileState.artist !== cleanName;

  const combinedTracks = useMemo(() => {
    const lower = cleanName.toLowerCase();
    const localMatches = localTracks.filter((track) =>
      track.artist.toLowerCase().includes(lower)
    );
    const remoteMatches = profileState.artist === cleanName ? profileState.tracks : [];
    const seen = new Set<string>();
    return [...localMatches, ...remoteMatches].filter((track) => {
      const key = track.videoId || track.id;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [cleanName, localTracks, profileState]);

  const heroTrack = combinedTracks[0];
  const heroPortrait =
    (profileState.artist === cleanName && profileState.artworkUrl) ||
    (heroTrack ? getTrackCoverUrl(heroTrack) : "");
  const fansBadge = profileState.artist === cleanName ? profileState.fansSubtitle : "";

  const similarArtists = useMemo<ArtistPortraitResult[]>(() => {
    const deezerPeers = profileState.artist === cleanName ? profileState.relatedArtists : [];
    const curatedNames = heroTrack
      ? getCuratedScenePeers(heroTrack)
      : getCuratedScenePeers({
          id: "seed",
          videoId: "",
          title: "",
          artist: cleanName,
          album: "",
          genre: "",
          year: null,
          duration: 180,
          cover: "",
          source: "youtube",
        });

    const seen = new Set<string>();
    const merged: ArtistPortraitResult[] = [];
    for (const item of deezerPeers) {
      const key = item.name.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(item);
      }
    }
    for (const name of curatedNames) {
      const key = name.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        merged.push({ name, artworkUrl: "", subtitle: "Scene Peer" });
      }
    }
    return merged.slice(0, 8);
  }, [profileState, heroTrack, cleanName]);

  const albums = profileState.artist === cleanName ? profileState.albums : [];

  const playAll = (shuffled = false) => {
    if (!combinedTracks.length) return;
    const list = shuffled
      ? [...combinedTracks].sort(() => Math.random() - 0.5)
      : combinedTracks;
    onChooseTrack(list[0], list);
  };

  return (
    <div className="artist-hub-view">
      <button type="button" className="quiet-button artist-back-btn" onClick={onBack}>
        <ArrowLeft size={14} /> Back
      </button>

      <section className="artist-hero-card">
        <div className="artist-hero-avatar">
          {heroPortrait ? (
            <img src={heroPortrait} alt={cleanName} />
          ) : (
            <Users size={38} />
          )}
        </div>
        <div className="artist-hero-copy">
          <h1>{cleanName}</h1>
          <p className="intro-description">
            {combinedTracks.length} verified track{combinedTracks.length === 1 ? "" : "s"}
            {fansBadge ? ` · ${fansBadge}` : ""}
          </p>
          <div className="artist-hero-actions">
            <button
              type="button"
              className="primary-button"
              onClick={() => playAll(false)}
              disabled={!combinedTracks.length}
            >
              <Play size={16} fill="currentColor" /> Play Top Songs
            </button>
            <button
              type="button"
              className="quiet-button"
              onClick={() => playAll(true)}
              disabled={!combinedTracks.length}
            >
              <Shuffle size={15} /> Shuffle
            </button>
            {heroTrack && (
              <button
                type="button"
                className="quiet-button"
                onClick={() => onStartRadio(heroTrack)}
              >
                <Radio size={15} /> Artist Radio
              </button>
            )}
            {onToggleFollowArtist && (
              <button
                type="button"
                className={`quiet-button ${isFollowed ? "is-followed-artist" : ""}`}
                onClick={() => onToggleFollowArtist(cleanName, heroPortrait || undefined)}
                aria-pressed={isFollowed}
              >
                {isFollowed ? <Check size={15} /> : <UserPlus size={15} />}
                {isFollowed ? "Following" : "Follow Artist"}
              </button>
            )}
            {onTogglePinArtist && (
              <button
                type="button"
                className={`quiet-button ${isPinned ? "is-followed-artist" : ""}`}
                onClick={() => onTogglePinArtist(cleanName, heroPortrait || undefined)}
                aria-pressed={isPinned}
              >
                <Pin size={15} />
                {isPinned ? "Pinned" : "Pin"}
              </button>
            )}
          </div>
        </div>
      </section>

      {albums.length > 0 && (
        <section className="artist-albums-section">
          <div className="section-header">
            <div>
              <h2>
                <Disc3 size={17} /> Releases &amp; Singles
              </h2>
              <p>Click any album or single to explore its tracks.</p>
            </div>
          </div>
          <div className="artist-albums-grid">
            {albums.map((album) => (
              <button
                key={album.id}
                type="button"
                className="artist-album-card"
                onClick={() =>
                  onOpenAlbum
                    ? onOpenAlbum({
                        id: album.id,
                        title: album.title,
                        artist: cleanName,
                        year: album.year,
                        artworkUrl: album.artworkUrl,
                        releaseType: album.releaseType,
                      })
                    : onRunSearch?.(`${cleanName} ${album.title}`)
                }
                title={`Open ${album.title} by ${cleanName}`}
              >
                <div className="artist-album-cover">
                  {album.artworkUrl ? (
                    <img src={album.artworkUrl} alt={album.title} loading="lazy" />
                  ) : (
                    <Disc3 size={24} />
                  )}
                  <span className="artist-album-play">
                    <Play size={14} fill="currentColor" />
                  </span>
                </div>
                <strong>{album.title}</strong>
                <small>
                  {album.releaseType}
                  {album.year ? ` · ${album.year}` : ""}
                </small>
              </button>
            ))}
          </div>
        </section>
      )}

      {similarArtists.length > 0 && (
        <section className="artist-peers-section">
          <div className="section-header">
            <div>
              <h2>
                <Sparkles size={17} /> Fans Also Like
              </h2>
              <p>Related artists discovered from {cleanName}&apos;s live music graph.</p>
            </div>
          </div>
          <div className="artist-peers-avatar-grid">
            {similarArtists.map((peer) => (
              <button
                key={peer.name}
                type="button"
                className="artist-peer-card"
                onClick={() => onOpenArtist(peer.name)}
                title={`Open ${peer.name}`}
              >
                <span className="artist-peer-avatar">
                  {peer.artworkUrl ? (
                    <img src={peer.artworkUrl} alt={peer.name} loading="lazy" />
                  ) : (
                    <b>{peer.name.slice(0, 2).toUpperCase()}</b>
                  )}
                </span>
                <span className="artist-peer-meta">
                  <strong>{peer.name}</strong>
                  <small>{peer.subtitle}</small>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="artist-tracks-section">
        <div className="section-header">
          <div>
            <h2>
              Top Tracks <span className="small-count">{combinedTracks.length}</span>
            </h2>
            <p>Verified {cleanName} recordings blended with your saved favorites.</p>
          </div>
          {loading && (
            <span className="artist-loading-badge">
              <LoaderCircle size={13} className="spinner" /> Loading catalog…
            </span>
          )}
        </div>

        <div className="recording-list">
          {combinedTracks.map((track, index) => (
            <TrackRow
              key={`${track.id}-${index}`}
              track={track}
              index={index}
              list={combinedTracks}
              suffix="artist"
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
      </section>
    </div>
  );
}
