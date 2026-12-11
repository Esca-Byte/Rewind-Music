export type PinnedItemKind = "album" | "artist" | "playlist";

export interface PinnedItem {
  key: string;
  kind: PinnedItemKind;
  id: string;
  title: string;
  subtitle: string;
  cover: string;
  artistName?: string;
  pinnedAt: number;
}

const PINNED_ITEMS_STORAGE_KEY = "rewind-pinned-items-v1";

export function makePinnedKey(kind: PinnedItemKind, id: string): string {
  return `${kind}:${id.trim().toLowerCase()}`;
}

export function isValidPinnedItem(input: unknown): input is PinnedItem {
  if (!input || typeof input !== "object") return false;
  const item = input as Partial<PinnedItem>;
  return (
    (item.kind === "album" || item.kind === "artist" || item.kind === "playlist") &&
    typeof item.key === "string" &&
    typeof item.id === "string" &&
    typeof item.title === "string" &&
    Boolean(item.title.trim())
  );
}

export function readPinnedItems(): PinnedItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(PINNED_ITEMS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isValidPinnedItem) : [];
  } catch {
    return [];
  }
}

export function writePinnedItems(items: PinnedItem[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PINNED_ITEMS_STORAGE_KEY, JSON.stringify(items.slice(0, 32)));
  } catch {
    /* optional */
  }
}
