import type { ListKey } from "@/lib/lists";
import { isScreenKind, screenPath, type ScreenKind } from "@/lib/screen/types";

export function profilePath(userId: string) {
  return `/friends/${encodeURIComponent(userId)}`;
}

export function tasteCardPath(userId: string) {
  return `${profilePath(userId)}#taste-card`;
}

export function publicProfilePath(userId: string) {
  return `/u/${encodeURIComponent(userId)}`;
}

export function publicListPath(userId: string, key: ListKey | ScreenKind) {
  return isScreenKind(key) ? `${publicProfilePath(userId)}/${key}` : rankingPath(userId, key);
}

export function sharedProfilePath(token: string) {
  return `/p/${encodeURIComponent(token)}`;
}

export function profileListPath(userId: string, key: ListKey | ScreenKind, own = false, token?: string) {
  if (isScreenKind(key)) {
    if (own) return screenPath(key, null, "list");
    return `${token ? sharedProfilePath(token) : profilePath(userId)}/${key}`;
  }
  return own ? openMusicPath(key) : rankingPath(userId, key);
}

export function rankingPath(userId: string, listKey?: string) {
  const query = listKey ? `?list=${encodeURIComponent(listKey)}` : "";
  return `/share/${encodeURIComponent(userId)}${query}`;
}

// Only carry the music selection across. A share's owner, invitation,
// and top-ten display settings aren't part of the viewer's own list.
export function openMusicPath(key: string | null, view: "rank" | "browse" | "list" | "tiers" = "list") {
  const params = new URLSearchParams();
  if (key) params.set("list", key);
  if (view !== "list") params.set("view", view);
  return `/list/open${params.size ? "?" + params : ""}`;
}
