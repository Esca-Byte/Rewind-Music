# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Desktop music listeners on Windows/macOS/Linux (and Tauri v2 desktop app users) who want an ad-free, high-speed streaming and offline music library without bloat or subscriptions.

## Product Purpose

Rewind Music Player delivers instant ad-free streaming and offline audio management powered by a pure Rust InnerTube + JioSaavn 320kbps AAC + Piped multi-provider engine inside a ~9 MB Tauri v2 desktop shell, paired with live lyrics, smart auto-queue/radio, SponsorBlock skip, studio DSP, and local vault backups.

## Positioning

Pure Rust zero-subprocess audio engine and native desktop speed (~9 MB binary vs ~250 MB Electron players) combined with high-density discovery, full library vault portability, and adaptive theming.

## Operating Context

Multi-pane desktop listening workspace (persistent left navigation sidebar, unified topbar with command palette and history controls, scrollable main content stage with optional Home Now Playing / Up Next right rail, persistent bottom playback bar with waveform seek & FFT visualizer, and modal Lyrics Theater / Queue drawer).

## Capabilities and Constraints

- Zero `yt-dlp` subprocess dependencies; all resolution, search, playlists, SponsorBlock, and `.m4a` offline downloads run in Rust or browser Web Audio.
- Auto-Queue remains active by default.
- Zero startup background playlist syncing; curated Spotify mixes load on demand only.
- User data (`favorites`, `history`, `customPlaylists`, `favoriteArtists`, stats, EQ, offsets) is stored locally and portable via JSON Vault Backup.

## Brand Commitments

- Name: Rewind Music Player (`rewind.`)
- Voice: Concise, direct, task-focused product language (no marketing fluff or decorative editorial kickers).
- Themes: Supports 6 built-in themes (`aurora`, `analog`, `midnight`, `nordic`, `cyberpunk`, `sunset`) plus optional dynamic album-art accent adaptation.
