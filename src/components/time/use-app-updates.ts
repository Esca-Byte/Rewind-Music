"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CURRENT_APP_VERSION,
  fetchLatestRelease,
  isNewerVersion,
  resolveInstalledAppVersion,
  type AppRelease,
  type UpdateStatus,
} from "@/lib/app-updates";

const AUTO_UPDATE_STORAGE_KEY = "rewind-auto-update-checks";
const UPDATE_SESSION_CACHE_KEY = "rewind-update-check-session-v2";
const UPDATE_DISMISSED_KEY = "rewind-update-dismissed-version-v1";
const SESSION_CACHE_TTL_MS = 20 * 60 * 1000;

interface CachedReleaseCheck {
  checkedAt: number;
  release: AppRelease;
}

function readAutoCheckSetting(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(AUTO_UPDATE_STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
}

function readSessionCachedRelease(): CachedReleaseCheck | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(UPDATE_SESSION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedReleaseCheck;
    if (
      parsed?.release?.version &&
      typeof parsed.checkedAt === "number" &&
      Date.now() - parsed.checkedAt < SESSION_CACHE_TTL_MS
    ) {
      return parsed;
    }
  } catch {
    /* ignore */
  }
  return null;
}

function writeSessionCachedRelease(release: AppRelease, checkedAt: number) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      UPDATE_SESSION_CACHE_KEY,
      JSON.stringify({ checkedAt, release } satisfies CachedReleaseCheck)
    );
  } catch {
    /* ignore */
  }
}

function readDismissedVersion(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.sessionStorage.getItem(UPDATE_DISMISSED_KEY) || "";
  } catch {
    return "";
  }
}

export function useAppUpdates() {
  const [currentVersion, setCurrentVersion] = useState<string>(CURRENT_APP_VERSION);
  const [autoCheck, setAutoCheckState] = useState<boolean>(true);
  const [status, setStatus] = useState<UpdateStatus>("idle");
  const [latestRelease, setLatestRelease] = useState<AppRelease | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(null);
  const [dismissedVersion, setDismissedVersion] = useState<string>("");
  const [error, setError] = useState("");
  const checkingRef = useRef(false);
  const currentVersionRef = useRef<string>(CURRENT_APP_VERSION);

  const checkForUpdates = useCallback(async (options?: { force?: boolean }) => {
    if (checkingRef.current) return null;
    const force = options?.force ?? true;

    if (!force) {
      const cached = readSessionCachedRelease();
      if (cached) {
        const activeCurrent = cached.release.currentVersion || currentVersionRef.current;
        if (cached.release.currentVersion && cached.release.currentVersion !== currentVersionRef.current) {
          currentVersionRef.current = cached.release.currentVersion;
          setCurrentVersion(cached.release.currentVersion);
        }
        setLatestRelease(cached.release);
        setLastCheckedAt(cached.checkedAt);
        setStatus(
          isNewerVersion(cached.release.version, activeCurrent) ? "available" : "up-to-date"
        );
        return cached.release;
      }
    }

    checkingRef.current = true;
    setStatus("checking");
    setError("");
    try {
      const installedVersion = await resolveInstalledAppVersion();
      if (installedVersion && installedVersion !== currentVersionRef.current) {
        currentVersionRef.current = installedVersion;
        setCurrentVersion(installedVersion);
      }

      const release = await fetchLatestRelease();
      const effectiveCurrent = release.currentVersion || currentVersionRef.current;
      if (release.currentVersion && release.currentVersion !== currentVersionRef.current) {
        currentVersionRef.current = release.currentVersion;
        setCurrentVersion(release.currentVersion);
      }

      const now = Date.now();
      writeSessionCachedRelease(release, now);
      setLatestRelease(release);
      setLastCheckedAt(now);
      const nextStatus: UpdateStatus = isNewerVersion(release.version, effectiveCurrent)
        ? "available"
        : "up-to-date";
      setStatus(nextStatus);
      return release;
    } catch (reason) {
      setStatus("error");
      setError(reason instanceof Error ? reason.message : "Could not reach GitHub Releases.");
      return null;
    } finally {
      checkingRef.current = false;
    }
  }, []);

  // Single coordinated startup effect: respects persisted `autoCheck === false` without racing!
  useEffect(() => {
    let startupCheckTimer: number | null = null;
    const initTimer = window.setTimeout(() => {
      const enabled = readAutoCheckSetting();
      setAutoCheckState(enabled);
      setDismissedVersion(readDismissedVersion());

      void resolveInstalledAppVersion().then((ver) => {
        if (ver && ver !== currentVersionRef.current) {
          currentVersionRef.current = ver;
          setCurrentVersion(ver);
        }
      });

      if (enabled) {
        // Slight startup settle delay so initial UI render is instant and OS network stack is ready
        startupCheckTimer = window.setTimeout(() => {
          void checkForUpdates({ force: false });
        }, 1200);
      }
    }, 0);

    return () => {
      window.clearTimeout(initTimer);
      if (startupCheckTimer !== null) {
        window.clearTimeout(startupCheckTimer);
      }
    };
  }, [checkForUpdates]);

  const setAutoCheck = useCallback(
    (enabled: boolean) => {
      setAutoCheckState(enabled);
      try {
        window.localStorage.setItem(AUTO_UPDATE_STORAGE_KEY, String(enabled));
      } catch {
        /* localStorage is optional */
      }
      if (enabled && status === "idle") {
        void checkForUpdates({ force: true });
      }
    },
    [checkForUpdates, status]
  );

  const dismissBanner = useCallback(() => {
    if (!latestRelease?.version) return;
    setDismissedVersion(latestRelease.version);
    try {
      window.sessionStorage.setItem(UPDATE_DISMISSED_KEY, latestRelease.version);
    } catch {
      /* optional */
    }
  }, [latestRelease]);

  const bannerVisible =
    status === "available" &&
    Boolean(latestRelease?.version) &&
    dismissedVersion !== latestRelease?.version;

  return {
    currentVersion,
    autoCheck,
    setAutoCheck,
    status,
    latestRelease,
    lastCheckedAt,
    bannerVisible,
    dismissBanner,
    error,
    checkForUpdates: () => checkForUpdates({ force: true }),
  };
}

export type AppUpdatesState = ReturnType<typeof useAppUpdates>;
