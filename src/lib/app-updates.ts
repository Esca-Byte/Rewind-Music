import { invoke } from "@tauri-apps/api/core";
import packageJson from "../../package.json";
import { isTauriEnvironment } from "@/lib/tauri-audio";

export const CURRENT_APP_VERSION = packageJson.version;
export const UPDATE_REPOSITORY_URL = "https://github.com/Esca-Byte/Rewind-Music";
const LATEST_RELEASE_API = "https://api.github.com/repos/Esca-Byte/Rewind-Music/releases/latest";
const RELEASES_LIST_API = "https://api.github.com/repos/Esca-Byte/Rewind-Music/releases?per_page=10";

export interface AppReleaseAsset {
  name: string;
  browserDownloadUrl: string;
  size: number;
}

export interface AppRelease {
  version: string;
  tagName: string;
  name: string;
  publishedAt: string;
  body?: string;
  currentVersion?: string;
  releaseUrl: string;
  installer?: AppReleaseAsset;
  assets: AppReleaseAsset[];
}

export type UpdateStatus = "idle" | "checking" | "up-to-date" | "available" | "error";

interface GitHubApiReleasePayload {
  tag_name?: string;
  name?: string;
  body?: string;
  draft?: boolean;
  html_url?: string;
  published_at?: string;
  assets?: Array<{ name?: string; browser_download_url?: string; size?: number }>;
}

/**
 * Extracts a clean semantic version (e.g. `1.2.5`) from tags like `exe@1.2.5`, `v1.3.0`,
 * `exe%401.2.6`, or titles/filenames like `Rewind 2 Music Player (x64) 1.2.5`.
 * Requires at least `major.minor` so standalone digits (`2`, `64`) are never misread as versions.
 */
export function extractSemanticVersion(
  ...candidates: Array<string | undefined | null>
): string | null {
  const patterns = [
    /(?:^|[^0-9.])v?(\d+\.\d+\.\d+(?:\.\d+)?)(?![0-9.])/i,
    /(?:^|[^0-9.])v?(\d+\.\d+)(?![0-9.])/i,
  ];
  for (const pattern of patterns) {
    for (const raw of candidates) {
      if (!raw) continue;
      const decoded = raw
        .replace(/%40/gi, "@")
        .replace(/%2B/gi, "+")
        .replace(/%2D/gi, "-");
      const match = decoded.match(pattern);
      if (match?.[1]) {
        return match[1];
      }
    }
  }
  return null;
}

function normalizeVersion(value: string): number[] {
  const semver = extractSemanticVersion(value);
  if (semver) {
    return semver.split(".").map((part) => Number(part) || 0);
  }
  const fallback = value.trim().match(/^\d+(?:\.\d+){0,3}$/);
  if (fallback) {
    return fallback[0].split(".").map((part) => Number(part) || 0);
  }
  return [0];
}

export function isNewerVersion(latest: string, current: string): boolean {
  const left = normalizeVersion(latest);
  const right = normalizeVersion(current);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const difference = (left[index] || 0) - (right[index] || 0);
    if (difference !== 0) return difference > 0;
  }
  return false;
}

export async function resolveInstalledAppVersion(): Promise<string> {
  if (isTauriEnvironment()) {
    try {
      const { getVersion } = await import("@tauri-apps/api/app");
      const runtimeVersion = await getVersion();
      if (runtimeVersion) return runtimeVersion;
    } catch {
      /* fall back to bundled version */
    }
  }
  return CURRENT_APP_VERSION;
}

function parseGitHubApiPayload(payload: GitHubApiReleasePayload): AppRelease | null {
  if (payload.draft) return null;
  const tagName = (payload.tag_name || "").trim();
  const assets = (payload.assets || [])
    .filter((asset): asset is { name: string; browser_download_url: string; size?: number } =>
      Boolean(asset.name && asset.browser_download_url)
    )
    .map((asset) => ({
      name: asset.name,
      browserDownloadUrl: asset.browser_download_url,
      size: asset.size || 0,
    }));

  const installer =
    assets.find((asset) => /setup\.exe$/i.test(asset.name)) ||
    assets.find((asset) => /\.exe$/i.test(asset.name)) ||
    assets.find((asset) => /\.(msi|dmg|appimage)$/i.test(asset.name));

  const version = extractSemanticVersion(tagName, payload.name, installer?.name);
  if (!version) return null;

  return {
    version,
    tagName,
    name: payload.name?.trim() || `Rewind Music ${version}`,
    publishedAt: payload.published_at || "",
    body: payload.body?.trim() || "",
    releaseUrl: payload.html_url || `${UPDATE_REPOSITORY_URL}/releases`,
    installer,
    assets,
  };
}

export async function fetchLatestRelease(signal?: AbortSignal): Promise<AppRelease> {
  // 1. In Tauri desktop builds, use the native Rust HTTP checker (zero CORS, custom User-Agent,
  //    automatic `/releases` list + HTML redirect fallback when GitHub REST API rate-limits).
  if (isTauriEnvironment()) {
    try {
      const nativeRelease = await invoke<AppRelease>("check_github_update");
      if (nativeRelease?.version) {
        return nativeRelease;
      }
    } catch (nativeErr) {
      console.warn("Native GitHub update check failed, trying fetch fallback:", nativeErr);
    }
  }

  // 2. Web / fallback REST API check
  const response = await fetch(LATEST_RELEASE_API, {
    headers: { Accept: "application/vnd.github+json" },
    cache: "no-store",
    signal,
  });

  if (response.status === 404) {
    const listResponse = await fetch(RELEASES_LIST_API, {
      headers: { Accept: "application/vnd.github+json" },
      cache: "no-store",
      signal,
    });
    if (!listResponse.ok) {
      throw new Error(
        listResponse.status === 403
          ? "GitHub API rate limit reached — please try again in a few minutes."
          : `GitHub returned ${listResponse.status}`
      );
    }
    const items = (await listResponse.json()) as GitHubApiReleasePayload[];
    const parsedList = (Array.isArray(items) ? items : [])
      .map(parseGitHubApiPayload)
      .filter((item): item is AppRelease => Boolean(item))
      .sort((a, b) => (isNewerVersion(a.version, b.version) ? -1 : 1));
    if (parsedList[0]) return parsedList[0];
    throw new Error("No versioned releases found on GitHub.");
  }

  if (!response.ok) {
    throw new Error(
      response.status === 403
        ? "GitHub API rate limit reached — please try again in a few minutes."
        : `GitHub returned ${response.status}`
    );
  }

  const payload = (await response.json()) as GitHubApiReleasePayload;
  const parsed = parseGitHubApiPayload(payload);
  if (!parsed) {
    throw new Error("Could not parse release version from GitHub tag.");
  }
  return parsed;
}

export function formatReleaseAssetSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  const mb = bytes / (1024 * 1024);
  return `${mb >= 10 ? mb.toFixed(1) : mb.toFixed(2)} MB`;
}

export async function openUpdateDownload(url: string): Promise<void> {
  const target = url.trim() || `${UPDATE_REPOSITORY_URL}/releases`;
  if (isTauriEnvironment()) {
    try {
      await invoke("open_external_release_url", { url: target });
      return;
    } catch {
      /* try plugin-shell fallback */
    }
    try {
      const { open } = await import("@tauri-apps/plugin-shell");
      await open(target);
      return;
    } catch {
      /* fall through to window.open */
    }
  }
  window.open(target, "_blank", "noopener,noreferrer");
}
