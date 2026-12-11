"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  LoaderCircle,
  Music2,
  Palette,
  Plus,
  Rewind,
  Search,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { APP_THEMES } from "@/components/views/SettingsView";
import {
  ONBOARDING_ARTISTS,
  ONBOARDING_GENRES,
  hydrateArtistPortraits,
  readCachedArtistPortraits,
  writeCachedArtistPortraits,
  type OnboardingArtistOption,
} from "@/lib/time/taste-onboarding";
import {
  searchOnboardingArtists,
  type ArtistPortraitResult,
} from "@/lib/tauri-audio";
import type { AppTheme } from "@/types/music";

interface TasteOnboardingDialogProps {
  open: boolean;
  isEditMode?: boolean;
  currentTheme: AppTheme;
  onSelectTheme: (theme: AppTheme) => void;
  initialGenres?: string[];
  initialArtists?: string[];
  artistFallbackCovers?: Record<string, string>;
  onComplete: (genres: string[], artists: string[]) => void;
  onSkipOrClose: () => void;
}

const MIN_GENRES = 2;
const MIN_ARTISTS = 2;

export function TasteOnboardingDialog({
  open,
  isEditMode = false,
  currentTheme,
  onSelectTheme,
  initialGenres = [],
  initialArtists = [],
  artistFallbackCovers = {},
  onComplete,
  onSkipOrClose,
}: TasteOnboardingDialogProps) {
  const [step, setStep] = useState<1 | 2 | 3>(isEditMode ? 2 : 1);
  const [selectedGenres, setSelectedGenres] = useState<string[]>(initialGenres);
  const [selectedArtists, setSelectedArtists] = useState<string[]>(initialArtists);
  const [artistQuery, setArtistQuery] = useState("");
  const [artistSearchResults, setArtistSearchResults] = useState<ArtistPortraitResult[]>([]);
  const [searchingArtists, setSearchingArtists] = useState(false);
  const [artistPortraits, setArtistPortraits] = useState<Record<string, string>>(() =>
    readCachedArtistPortraits()
  );
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  // Sync initial selections when opening & begin hydrating artist portraits early
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setStep(isEditMode ? 2 : 1);
      setSelectedGenres(initialGenres);
      setSelectedArtists(initialArtists);
      setArtistQuery("");
      setArtistSearchResults([]);
      setArtistPortraits(readCachedArtistPortraits());
      setBrokenImages({});
    }, 0);

    const names = Array.from(
      new Set([...initialArtists, ...ONBOARDING_ARTISTS.map((a) => a.name)])
    );
    void hydrateArtistPortraits(
      names,
      (updates) => {
        if (!cancelled) {
          setArtistPortraits((prev) => ({ ...prev, ...updates }));
        }
      },
      () => cancelled
    );

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, isEditMode, initialGenres, initialArtists]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onSkipOrClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onSkipOrClose]);

  // Live artist search (Deezer portraits via Rust)
  useEffect(() => {
    if (!open || step !== 3) return;
    const trimmed = artistQuery.trim();
    if (trimmed.length < 2) {
      const clearTimer = window.setTimeout(() => {
        setArtistSearchResults([]);
        setSearchingArtists(false);
      }, 0);
      return () => window.clearTimeout(clearTimer);
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      setSearchingArtists(true);
      void searchOnboardingArtists(trimmed)
        .then((res) => {
          if (!cancelled) {
            setArtistSearchResults(res);
            setSearchingArtists(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setArtistSearchResults([]);
            setSearchingArtists(false);
          }
        });
    }, 260);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, step, artistQuery]);

  const prioritizedArtists = useMemo<OnboardingArtistOption[]>(() => {
    const selectedGenreIds = new Set(
      ONBOARDING_GENRES.filter((g) => selectedGenres.includes(g.title)).map((g) => g.id)
    );
    return [...ONBOARDING_ARTISTS].sort((a, b) => {
      const aMatch = a.genreIds.filter((id) => selectedGenreIds.has(id)).length;
      const bMatch = b.genreIds.filter((id) => selectedGenreIds.has(id)).length;
      return bMatch - aMatch;
    });
  }, [selectedGenres]);

  if (!open) return null;

  const toggleGenre = (title: string) => {
    setSelectedGenres((prev) =>
      prev.includes(title) ? prev.filter((item) => item !== title) : [...prev, title]
    );
  };

  const toggleArtist = (name: string, artworkUrl?: string) => {
    const clean = name.trim();
    if (!clean) return;
    if (artworkUrl && /^https?:\/\//i.test(artworkUrl)) {
      const lower = clean.toLowerCase();
      setArtistPortraits((prev) => {
        const next = { ...prev, [lower]: artworkUrl };
        writeCachedArtistPortraits(next);
        return next;
      });
    }
    setSelectedArtists((prev) =>
      prev.some((item) => item.toLowerCase() === clean.toLowerCase())
        ? prev.filter((item) => item.toLowerCase() !== clean.toLowerCase())
        : [...prev, clean]
    );
  };

  const resolveArtistImage = (name: string, directUrl?: string): string => {
    const key = name.trim().toLowerCase();
    if (brokenImages[key]) return "";
    return directUrl || artistPortraits[key] || artistFallbackCovers[key] || "";
  };

  const markImageBroken = (name: string) => {
    const key = name.trim().toLowerCase();
    setBrokenImages((prev) => ({ ...prev, [key]: true }));
  };

  const isArtistSelected = (name: string) =>
    selectedArtists.some((item) => item.toLowerCase() === name.toLowerCase());

  const step2Ready = selectedGenres.length >= MIN_GENRES;
  const step3Ready = selectedArtists.length >= MIN_ARTISTS;
  const activeThemeMeta = APP_THEMES.find((t) => t.id === currentTheme) || APP_THEMES[0];

  return (
    <div
      className="onboarding-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Personalize your Rewind experience"
    >
      <div className="onboarding-shell">
        <header className="onboarding-header">
          <div className="onboarding-brand-row">
            <span className="onboarding-logo">
              <Rewind size={18} fill="currentColor" />
            </span>
            <nav className="onboarding-step-tabs" aria-label="Onboarding steps">
              <button
                type="button"
                className={`onboarding-step-tab ${step === 1 ? "active" : ""}`}
                onClick={() => setStep(1)}
              >
                <span>1</span> Theme
              </button>
              <button
                type="button"
                className={`onboarding-step-tab ${step === 2 ? "active" : ""}`}
                onClick={() => setStep(2)}
              >
                <span>2</span> Genres
              </button>
              <button
                type="button"
                className={`onboarding-step-tab ${step === 3 ? "active" : ""}`}
                onClick={() => {
                  if (step2Ready || isEditMode) setStep(3);
                }}
                disabled={!step2Ready && !isEditMode}
              >
                <span>3</span> Artists
              </button>
            </nav>
          </div>

          <div className="onboarding-header-right">
            {step === 1 ? (
              <span className="onboarding-counter-pill ready">
                <Palette size={13} />
                {activeThemeMeta.name}
              </span>
            ) : (
              <span className={`onboarding-counter-pill ${(step === 2 ? step2Ready : step3Ready) ? "ready" : ""}`}>
                {(step === 2 ? step2Ready : step3Ready) && <CheckCircle2 size={13} />}
                {step === 2
                  ? `${selectedGenres.length} / ${MIN_GENRES}+ genres`
                  : `${selectedArtists.length} / ${MIN_ARTISTS}+ artists`}
              </span>
            )}
            {isEditMode ? (
              <button
                type="button"
                className="icon-button"
                onClick={onSkipOrClose}
                aria-label="Close taste editor"
              >
                <X size={18} />
              </button>
            ) : (
              <button
                type="button"
                className="text-link onboarding-skip-btn"
                onClick={onSkipOrClose}
              >
                Skip for now
              </button>
            )}
          </div>
        </header>

        {step === 1 ? (
          <div className="onboarding-body">
            <div className="onboarding-intro">
              <h1>
                <Palette size={22} /> Choose your app theme
              </h1>
              <p>
                Pick the visual atmosphere for Rewind. Click any theme to preview it live — you can switch anytime in Settings.
              </p>
            </div>

            <div className="onboarding-theme-grid">
              {APP_THEMES.map((item) => {
                const active = item.id === currentTheme;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`onboarding-theme-card ${active ? "active" : ""}`}
                    onClick={() => onSelectTheme(item.id)}
                    aria-pressed={active}
                  >
                    <div
                      className="onboarding-theme-preview"
                      style={{
                        background: item.bgColor,
                        borderColor: active ? item.primaryColor : "rgba(128, 128, 128, 0.24)",
                      }}
                    >
                      <div
                        className="onboarding-theme-preview-card"
                        style={{ background: item.cardColor }}
                      >
                        <span
                          className="onboarding-theme-preview-dot"
                          style={{ background: item.primaryColor }}
                        />
                        <div className="onboarding-theme-preview-bars">
                          <i
                            style={{
                              background: item.isDark ? "rgba(255,255,255,0.75)" : "rgba(24,24,27,0.72)",
                            }}
                          />
                          <i
                            style={{
                              background: item.isDark ? "rgba(255,255,255,0.34)" : "rgba(24,24,27,0.32)",
                            }}
                          />
                        </div>
                      </div>
                      <span className="onboarding-theme-mode-tag">
                        {item.isDark ? "Dark" : "Light"}
                      </span>
                    </div>
                    <div className="onboarding-theme-meta">
                      <div>
                        <strong>{item.name}</strong>
                        <small>{item.subtitle}</small>
                      </div>
                      <span className="onboarding-check-circle">
                        {active ? <Check size={12} strokeWidth={3} /> : <Palette size={12} />}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : step === 2 ? (
          <div className="onboarding-body">
            <div className="onboarding-intro">
              <h1>
                <Sparkles size={22} /> What genres move you?
              </h1>
              <p>
                Pick at least {MIN_GENRES} genres so Rewind can tailor your Home recommendations and endless Auto-Queue.
              </p>
            </div>

            <div className="onboarding-genre-grid">
              {ONBOARDING_GENRES.map((genre) => {
                const active = selectedGenres.includes(genre.title);
                return (
                  <button
                    key={genre.id}
                    type="button"
                    className={`onboarding-genre-card ${active ? "active" : ""}`}
                    onClick={() => toggleGenre(genre.title)}
                    aria-pressed={active}
                  >
                    <div className="onboarding-genre-head">
                      <strong>{genre.title}</strong>
                      <span className="onboarding-check-circle">
                        {active ? <Check size={12} strokeWidth={3} /> : <Music2 size={12} />}
                      </span>
                    </div>
                    <small>{genre.subtitle}</small>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="onboarding-body">
            <div className="onboarding-intro">
              <h1>
                <Users size={22} /> Pick artists you love
              </h1>
              <p>
                Choose at least {MIN_ARTISTS} artists (or search anyone below). We&apos;ll immediately build a personalized mix for you.
              </p>
            </div>

            <div className="onboarding-artist-search">
              <Search size={15} />
              <input
                type="text"
                value={artistQuery}
                onChange={(event) => setArtistQuery(event.target.value)}
                placeholder="Search any artist (e.g. Weeknd, Arijit Singh, NewJeans)…"
                aria-label="Search artists"
              />
              {searchingArtists && <LoaderCircle size={14} className="spinner" />}
              {artistQuery && (
                <button
                  type="button"
                  className="icon-button"
                  onClick={() => setArtistQuery("")}
                  aria-label="Clear artist search"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {selectedArtists.length > 0 && (
              <div className="onboarding-selected-strip">
                {selectedArtists.map((artist) => {
                  const thumb = resolveArtistImage(artist);
                  return (
                    <button
                      key={artist}
                      type="button"
                      className="onboarding-selected-chip"
                      onClick={() => toggleArtist(artist)}
                      title={`Remove ${artist}`}
                    >
                      {thumb && <img src={thumb} alt="" className="onboarding-chip-avatar" />}
                      <span>{artist}</span>
                      <X size={11} />
                    </button>
                  );
                })}
              </div>
            )}

            <div className="onboarding-artist-grid">
              {artistQuery.trim().length >= 2 && artistSearchResults.length > 0
                ? artistSearchResults.map((artist) => {
                    const active = isArtistSelected(artist.name);
                    const imgSrc = resolveArtistImage(artist.name, artist.artworkUrl);
                    return (
                      <button
                        key={`search-${artist.name}`}
                        type="button"
                        className={`onboarding-artist-card ${active ? "active" : ""}`}
                        onClick={() => toggleArtist(artist.name, artist.artworkUrl)}
                        aria-pressed={active}
                      >
                        <div className="onboarding-artist-avatar">
                          {imgSrc ? (
                            <img
                              src={imgSrc}
                              alt={artist.name}
                              loading="lazy"
                              onError={() => markImageBroken(artist.name)}
                            />
                          ) : (
                            <span>{artist.name.slice(0, 2).toUpperCase()}</span>
                          )}
                          {active && (
                            <span className="onboarding-avatar-check">
                              <Check size={12} strokeWidth={3} />
                            </span>
                          )}
                        </div>
                        <strong>{artist.name}</strong>
                        <small>{artist.subtitle}</small>
                      </button>
                    );
                  })
                : prioritizedArtists.map((artist) => {
                    const active = isArtistSelected(artist.name);
                    const imgSrc = resolveArtistImage(artist.name, artist.artworkUrl);
                    return (
                      <button
                        key={artist.name}
                        type="button"
                        className={`onboarding-artist-card ${active ? "active" : ""}`}
                        onClick={() => toggleArtist(artist.name, imgSrc)}
                        aria-pressed={active}
                      >
                        <div className="onboarding-artist-avatar">
                          {imgSrc ? (
                            <img
                              src={imgSrc}
                              alt={artist.name}
                              loading="lazy"
                              onError={() => markImageBroken(artist.name)}
                            />
                          ) : (
                            <span>{artist.name.slice(0, 2).toUpperCase()}</span>
                          )}
                          {active && (
                            <span className="onboarding-avatar-check">
                              <Check size={12} strokeWidth={3} />
                            </span>
                          )}
                        </div>
                        <strong>{artist.name}</strong>
                        <small>{artist.regionTag}</small>
                      </button>
                    );
                  })}

              {artistQuery.trim().length >= 2 && !isArtistSelected(artistQuery.trim()) && (
                <button
                  type="button"
                  className="onboarding-artist-card is-custom-add"
                  onClick={() => {
                    toggleArtist(artistQuery.trim());
                    setArtistQuery("");
                  }}
                >
                  <div className="onboarding-artist-avatar">
                    <Plus size={18} />
                  </div>
                  <strong>Add &ldquo;{artistQuery.trim()}&rdquo;</strong>
                  <small>Custom artist pick</small>
                </button>
              )}
            </div>
          </div>
        )}

        <footer className="onboarding-footer">
          {step === 1 ? (
            <span className="onboarding-footer-hint">
              You can change your theme &amp; taste anytime in Settings.
            </span>
          ) : (
            <button
              type="button"
              className="quiet-button"
              onClick={() => setStep(step === 3 ? 2 : 1)}
            >
              <ArrowLeft size={15} /> {step === 3 ? "Back to Genres" : "Back to Theme"}
            </button>
          )}

          {step === 1 ? (
            <button
              type="button"
              className="primary-button"
              onClick={() => setStep(2)}
            >
              Next: Pick Genres <ArrowRight size={15} />
            </button>
          ) : step === 2 ? (
            <button
              type="button"
              className="primary-button"
              disabled={!step2Ready}
              onClick={() => setStep(3)}
            >
              Next: Pick Artists <ArrowRight size={15} />
            </button>
          ) : (
            <button
              type="button"
              className="primary-button"
              disabled={!step3Ready}
              onClick={() => onComplete(selectedGenres, selectedArtists)}
            >
              <Sparkles size={15} /> Build My Recommendations
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
