import { openMusicPath } from "@/lib/friends/links";
import { isScreenKind, screenGenre, screenListView, screenPath } from "./types";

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
