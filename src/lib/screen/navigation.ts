import { openMusicPath } from "@/lib/friends/links";
import type { Viewer } from "@/lib/session";
import { isScreenKind, screenGenre, screenListView, screenPath, type ScreenKind } from "./types";

// Only the two personal views require an account. Rebuild the return path
// from valid filters so a sign-in can't redirect to an arbitrary URL.
export function screenDestination(
  kind: ScreenKind, params: { genre?: string; view?: string }, viewer: Viewer | null,
) {
  const genre = kind === "books" ? null : screenGenre(params.genre);
  const view = screenListView(params.view);
  const accountId = viewer && !viewer.isGuest ? viewer.userId : null;
  return {
    genre, view, accountId,
    signInNext: view && !accountId ? screenPath(kind, genre, view) : null,
  };
}

export function rankingNavigation(
  pathname: string, genre: string | null, view: string | null, listKey: string | null = null,
) {
  if (/^\/share\/[^/]+$/.test(pathname)) {
    return {
      ranking: openMusicPath(listKey, "rank"),
      list: openMusicPath(listKey),
      rankingActive: false,
      listActive: false,
    };
  }
  // Shared rankings let viewers rank titles on their own list. Keep the
  // category when they leave, but only use filters on their own pages.
  const page = pathname.slice(1);
  const ownScreen = isScreenKind(page);
  const kind = ownScreen
    ? page
    : pathname.match(/^\/(?:friends|p|u)\/[^/]+\/([^/]+)$/)?.[1] ??
      pathname.match(/^\/share\/[^/]+\/([^/]+)\/[^/]+$/)?.[1];
  const screen = isScreenKind(kind);
  const filter = ownScreen ? screenGenre(genre) : null;
  const listView = ownScreen ? screenListView(view) : null;
  return {
    ranking: screen ? screenPath(kind, filter) : "/",
    list: screen ? screenPath(kind, filter, listView ?? "list") : "/list",
    rankingActive: ownScreen ? !listView : pathname === "/",
    listActive: ownScreen ? !!listView : pathname === "/list",
  };
}
