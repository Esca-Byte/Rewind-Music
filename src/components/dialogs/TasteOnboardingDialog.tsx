"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  LoaderCircle,
  Music2,
  Plus,
  Rewind,
  Search,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import {
  ONBOARDING_ARTISTS,
  ONBOARDING_GENRES,
  type OnboardingArtistOption,
} from "@/lib/time/taste-onboarding";
import {
  searchOnboardingArtists,
  type ArtistPortraitResult,
} from "@/lib/tauri-audio";

interface TasteOnboardingDialogProps {
  open: boolean;
  isEditMode?: boolean;
  initialGenres?: string[];
  initialArtists?: string[];
  onComplete: (genres: string[], artists: string[]) => void;
  onSkipOrClose: () => void;
}

const MIN_GENRES = 2;
const MIN_ARTISTS = 2;

export function TasteOnboardingDialog({
  open,
  isEditMode = false,
  initialGenres = [],
  initialArtists = [],
  onComplete,
  onSkipOrClose,
}: TasteOnboardingDialogProps) {
  const [step, setStep] = useState<1 | 2>(1);
  const [selectedGenres, setSelectedGenres] = useState<string[]>(initialGenres);
  const [selectedArtists, setSelectedArtists] = useState<string[]>(initialArtists);
  const [artistQuery, setArtistQuery] = useState("");
  const [artistSearchResults, setArtistSearchResults] = useState<ArtistPortraitResult[]>([]);
  const [searchingArtists, setSearchingArtists] = useState(false);

  // Sync initial selections when opening in edit mode
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      setStep(1);
      setSelectedGenres(initialGenres);
      setSelectedArtists(initialArtists);
      setArtistQuery("");
      setArtistSearchResults([]);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open, initialGenres, initialArtists]);

  // Live artist search (Deezer portraits via Rust)
  useEffect(() => {
    if (!open || step !== 2) return;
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

  const toggleArtist = (name: string) => {
    const clean = name.trim();
    if (!clean) return;
    setSelectedArtists((prev) =>
      prev.some((item) => item.toLowerCase() === clean.toLowerCase())
        ? prev.filter((item) => item.toLowerCase() !== clean.toLowerCase())
        : [...prev, clean]
    );
  };

  const isArtistSelected = (name: string) =>
    selectedArtists.some((item) => item.toLowerCase() === name.toLowerCase());

  const step1Ready = selectedGenres.length >= MIN_GENRES;
  const step2Ready = selectedArtists.length >= MIN_ARTISTS;

  return (
    <div
      className="onboarding-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Personalize your music taste"
    >
      <div className="onboarding-shell">
        <header className="onboarding-header">
          <div className="onboarding-brand-row">
            <span className="onboarding-logo">
              <Rewind size={18} fill="currentColor" />
            </span>
            <span className="onboarding-step-pill">STEP {step} OF 2</span>
          </div>

          <div className="onboarding-header-right">
            <span className={`onboarding-counter-pill ${(step === 1 ? step1Ready : step2Ready) ? "ready" : ""}`}>
              {(step === 1 ? step1Ready : step2Ready) && <CheckCircle2 size={13} />}
              {step === 1
                ? `${selectedGenres.length} / ${MIN_GENRES}+ genres`
                : `${selectedArtists.length} / ${MIN_ARTISTS}+ artists`}
            </span>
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
                {selectedArtists.map((artist) => (
                  <button
                    key={artist}
                    type="button"
                    className="onboarding-selected-chip"
                    onClick={() => toggleArtist(artist)}
                    title={`Remove ${artist}`}
                  >
                    <span>{artist}</span>
                    <X size={11} />
                  </button>
                ))}
              </div>
            )}

            <div className="onboarding-artist-grid">
              {artistQuery.trim().length >= 2 && artistSearchResults.length > 0
                ? artistSearchResults.map((artist) => {
                    const active = isArtistSelected(artist.name);
                    return (
                      <button
                        key={`search-${artist.name}`}
                        type="button"
                        className={`onboarding-artist-card ${active ? "active" : ""}`}
                        onClick={() => toggleArtist(artist.name)}
                        aria-pressed={active}
                      >
                        <div className="onboarding-artist-avatar">
                          {artist.artworkUrl ? (
                            <img src={artist.artworkUrl} alt={artist.name} loading="lazy" />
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
                    return (
                      <button
                        key={artist.name}
                        type="button"
                        className={`onboarding-artist-card ${active ? "active" : ""}`}
                        onClick={() => toggleArtist(artist.name)}
                        aria-pressed={active}
                      >
                        <div className="onboarding-artist-avatar">
                          <span>{artist.name.slice(0, 2).toUpperCase()}</span>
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
          {step === 2 ? (
            <button type="button" className="quiet-button" onClick={() => setStep(1)}>
              <ArrowLeft size={15} /> Back to Genres
            </button>
          ) : (
            <span className="onboarding-footer-hint">
              You can change your taste anytime in Settings.
            </span>
          )}

          {step === 1 ? (
            <button
              type="button"
              className="primary-button"
              disabled={!step1Ready}
              onClick={() => setStep(2)}
            >
              Next: Pick Artists <ArrowRight size={15} />
            </button>
          ) : (
            <button
              type="button"
              className="primary-button"
              disabled={!step2Ready}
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
