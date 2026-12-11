"use client";

import React from "react";
import {
  ArrowDownToLine,
  BarChart3,
  Compass,
  Disc3,
  Heart,
  History,
  ListMusic,
  Pin,
  Play,
  Plus,
  Rewind,
  Settings,
  Users,
  X,
} from "lucide-react";
import type { PinnedItem } from "@/lib/pinned-items";
import type { View, UserPlaylist } from "@/types/music";
import type { Playlist } from "@/lib/time/playlists";
import type { TimeTrack } from "@/lib/time/types";

interface SidebarProps {
  view: View;
  selectedPlaylistId: string;
  customPlaylists: UserPlaylist[];
  curatedPlaylists: Playlist[];
  favoritesCount: number;
  updateAvailable?: boolean;
  pinnedItems?: PinnedItem[];
  onOpenPinnedItem?: (item: PinnedItem) => void;
  onUnpinItem?: (key: string) => void;
  onNavigate: (view: View) => void;
  onOpenPlaylist: (id: string) => void;
  onPlayPlaylist?: (pl: { id?: string; spotifyId?: string; title: string; tracks: TimeTrack[] }, shuffle?: boolean) => void;
  onOpenNewPlaylistModal: () => void;
}

const navItems = [
  { id: "explore", label: "Home", icon: Compass },
  { id: "playlists", label: "Playlists", icon: ListMusic },
  { id: "collection", label: "My collection", icon: Heart },
  { id: "memories", label: "History", icon: History },
  { id: "downloads", label: "Downloads", icon: ArrowDownToLine },
  { id: "stats", label: "Stats", icon: BarChart3 },
  { id: "settings", label: "Settings", icon: Settings },
] as const;

export function Sidebar({
  view,
  selectedPlaylistId,
  customPlaylists,
  curatedPlaylists,
  favoritesCount,
  updateAvailable = false,
  pinnedItems = [],
  onOpenPinnedItem,
  onUnpinItem,
  onNavigate,
  onOpenPlaylist,
  onPlayPlaylist,
  onOpenNewPlaylistModal,
}: SidebarProps) {
  return (
    <aside className="rewind-sidebar">
      <button className="sidebar-brand" type="button" onClick={() => onNavigate("explore")} aria-label="Rewind home">
        <span className="sidebar-brand-mark"><Rewind size={20} fill="currentColor" strokeWidth={2.5} /></span>
        <strong>rewind<span>.</span></strong>
      </button>
      <div className="sidebar-section">
        <span className="sidebar-label">MENU</span>
        <nav aria-label="Main navigation">
          {navItems.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              className={`sidebar-link ${view === id ? "active" : ""}`}
              onClick={() => onNavigate(id as View)}
            >
              <Icon size={18} strokeWidth={1.65} />
              <span>{label}</span>
              {id === "collection" && favoritesCount > 0 && (
                <b>{favoritesCount}</b>
              )}
              {id === "playlists" && (
                <b>{curatedPlaylists.length + customPlaylists.length}</b>
              )}
              {id === "settings" && updateAvailable && (
                <b className="sidebar-update-pill" title="New app update available">NEW</b>
              )}
            </button>
          ))}
        </nav>
      </div>

      {pinnedItems.length > 0 && onOpenPinnedItem && (
        <div className="sidebar-section sidebar-pinned-section">
          <div className="sidebar-section-header">
            <span className="sidebar-label">PINNED</span>
          </div>
          <div className="sidebar-playlist-links">
            {pinnedItems.slice(0, 6).map((item) => (
              <div
                key={item.key}
                className="sidebar-playlist-item sidebar-pinned-item"
                role="button"
                tabIndex={0}
                onClick={() => onOpenPinnedItem(item)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onOpenPinnedItem(item);
                  }
                }}
              >
                {item.cover ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={item.cover} alt="" className="sidebar-pinned-thumb" />
                ) : (
                  <span className="sidebar-pinned-icon">
                    {item.kind === "artist" ? (
                      <Users size={11} />
                    ) : item.kind === "album" ? (
                      <Disc3 size={11} />
                    ) : (
                      <Pin size={11} />
                    )}
                  </span>
                )}
                <span className="sidebar-pl-name">{item.title}</span>
                {onUnpinItem && (
                  <button
                    type="button"
                    className="sidebar-pl-quickplay"
                    onClick={(e) => {
                      e.stopPropagation();
                      onUnpinItem(item.key);
                    }}
                    title={`Unpin ${item.title}`}
                    aria-label={`Unpin ${item.title}`}
                  >
                    <X size={10} />
                  </button>
                )}
                <small>{item.kind === "artist" ? "Art" : item.kind === "album" ? "Alb" : "Mix"}</small>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="sidebar-section playlist-shortcuts-section">
        <div className="sidebar-section-header">
          <span className="sidebar-label">YOUR PLAYLISTS</span>
          <button
            className="icon-button sidebar-add-pl-btn"
            onClick={onOpenNewPlaylistModal}
            title="Create new playlist"
            aria-label="Create new playlist"
          >
            <Plus size={15} />
          </button>
        </div>
        <div className="sidebar-playlist-links">
          {customPlaylists.map((pl) => (
            <div
              key={pl.id}
              className={`sidebar-playlist-item ${
                view === "playlists" && selectedPlaylistId === pl.id ? "active" : ""
              }`}
              role="button"
              tabIndex={0}
              onClick={() => onOpenPlaylist(pl.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onOpenPlaylist(pl.id);
                }
              }}
            >
              <span
                className="sidebar-pl-dot"
                style={{ background: pl.accent || "#e0a82e" }}
              />
              <span className="sidebar-pl-name">{pl.title}</span>
              {onPlayPlaylist && pl.tracks.length > 0 ? (
                <button
                  type="button"
                  className="sidebar-pl-quickplay"
                  onClick={(e) => {
                    e.stopPropagation();
                    onPlayPlaylist({ title: pl.title, tracks: pl.tracks }, false);
                  }}
                  title={`Play ${pl.title}`}
                  aria-label={`Play ${pl.title}`}
                >
                  <Play size={10} fill="currentColor" />
                </button>
              ) : null}
              <small>{pl.tracks.length}</small>
            </div>
          ))}
          {curatedPlaylists.map((pl) => (
            <div
              key={pl.id}
              className={`sidebar-playlist-item ${
                view === "playlists" && selectedPlaylistId === pl.id ? "active" : ""
              }`}
              role="button"
              tabIndex={0}
              onClick={() => onOpenPlaylist(pl.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onOpenPlaylist(pl.id);
                }
              }}
            >
              <span className="sidebar-pl-dot" style={{ background: pl.accent }} />
              <span className="sidebar-pl-name">{pl.title}</span>
              {onPlayPlaylist && (pl.tracks.length > 0 || Boolean(pl.spotifyId)) ? (
                <button
                  type="button"
                  className="sidebar-pl-quickplay"
                  onClick={(e) => {
                    e.stopPropagation();
                    onPlayPlaylist(pl, false);
                  }}
                  title={`Play ${pl.title}`}
                  aria-label={`Play ${pl.title}`}
                >
                  <Play size={10} fill="currentColor" />
                </button>
              ) : null}
              <small>{pl.spotifyId && !pl.trackCount ? "Mix" : pl.trackCount}</small>
            </div>
          ))}
        </div>
      </div>

    </aside>
  );
}
