import type { StudioEqState } from "@/lib/audio-eq";
import type { ListeningStatsSnapshot } from "@/components/time/use-listening-stats";
import { isTimeTrack, type ListeningMemory, type TimeTrack } from "@/lib/time/types";
import type { TasteProfile } from "@/lib/time/taste-onboarding";
import type { PinnedItem } from "@/lib/pinned-items";
import type { AppTheme, FavoriteArtist, UserPlaylist } from "@/types/music";

export interface RewindVaultBackup {
  app: "Rewind Music Player";
  format: "rewind-vault";
  version: 2;
  exportedAt: string;
  favorites: TimeTrack[];
  history: ListeningMemory[];
  favoriteArtists: FavoriteArtist[];
  customPlaylists: UserPlaylist[];
  savedPlaylistIds: string[];
  pinnedItems?: PinnedItem[];
  listeningStats?: ListeningStatsSnapshot;
  tasteProfile?: TasteProfile;
  eqState?: StudioEqState;
  preferences?: {
    theme?: AppTheme;
    crossfadeSeconds?: number;
    sponsorBlockEnabled?: boolean;
    dynamicColorEnabled?: boolean;
    closeToTray?: boolean;
    discordEnabled?: boolean;
    discordClientId?: string;
    localFolders?: string[];
  };
}

export function buildFullVaultBackup(data: Omit<RewindVaultBackup, "app" | "format" | "version" | "exportedAt">): RewindVaultBackup {
  return {
    app: "Rewind Music Player",
    format: "rewind-vault",
    version: 2,
    exportedAt: new Date().toISOString(),
    ...data,
  };
}

export function downloadVaultBackupFile(backup: RewindVaultBackup): void {
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `rewind-full-backup-${new Date().toISOString().slice(0, 10)}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function parseFullVaultBackup(rawText: string): RewindVaultBackup {
  const parsed = JSON.parse(rawText) as Partial<RewindVaultBackup>;
  if (!parsed || typeof parsed !== "object") {
    throw new Error("Invalid backup JSON file.");
  }

  const isLegacyPlaylistFile = Array.isArray((parsed as { playlists?: unknown[] }).playlists) && !parsed.format;
  if (isLegacyPlaylistFile) {
    throw new Error("That file is a playlist-only export. Use Playlists -> Restore, or choose a Rewind Full Vault backup.");
  }

  if (parsed.format !== "rewind-vault") {
    throw new Error("Unrecognized backup format. Please select a Rewind Full Vault JSON file.");
  }

  const favorites = Array.isArray(parsed.favorites) ? parsed.favorites.filter(isTimeTrack) : [];
  const history = Array.isArray(parsed.history)
    ? parsed.history.filter(
        (m): m is ListeningMemory =>
          Boolean(m && typeof m === "object" && isTimeTrack((m as ListeningMemory).track))
      )
    : [];
  const favoriteArtists = Array.isArray(parsed.favoriteArtists)
    ? parsed.favoriteArtists.filter(
        (a): a is FavoriteArtist =>
          Boolean(a && typeof a === "object" && typeof (a as FavoriteArtist).name === "string" && (a as FavoriteArtist).name.trim())
      )
    : [];
  const customPlaylists = Array.isArray(parsed.customPlaylists)
    ? parsed.customPlaylists.filter(
        (pl): pl is UserPlaylist =>
          Boolean(
            pl &&
              typeof pl === "object" &&
              typeof pl.id === "string" &&
              typeof pl.title === "string" &&
              Array.isArray(pl.tracks) &&
              pl.tracks.every(isTimeTrack)
          )
      )
    : [];
  const savedPlaylistIds = Array.isArray(parsed.savedPlaylistIds)
    ? parsed.savedPlaylistIds.filter((id): id is string => typeof id === "string")
    : [];

  return {
    app: "Rewind Music Player",
    format: "rewind-vault",
    version: 2,
    exportedAt: typeof parsed.exportedAt === "string" ? parsed.exportedAt : new Date().toISOString(),
    favorites,
    history,
    favoriteArtists,
    customPlaylists,
    savedPlaylistIds,
    pinnedItems: Array.isArray(parsed.pinnedItems) ? parsed.pinnedItems : undefined,
    listeningStats: parsed.listeningStats,
    tasteProfile: parsed.tasteProfile,
    eqState: parsed.eqState,
    preferences: parsed.preferences,
  };
}
