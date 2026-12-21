import "server-only";
import type { Viewer } from "@/lib/session";
import type { ListKey } from "@/lib/lists";
import { getRanking, withDisplayRanks } from "@/lib/ranking/queries";
import { getScreenRanking } from "@/lib/screen/data";
import { withScreenRanks } from "@/lib/screen/placement";
import { isScreenKind, type ScreenKind } from "@/lib/screen/types";
import { areFriends } from "./data";

export type ViewerRanks = ReadonlyMap<number | string, number>;

// A public URL or an unaccepted invite doesn't establish a friendship.
// Keep null distinct from a friend's empty list for the friends-only route.
export async function getViewerRanks(
  viewer: Viewer | null,
  ownerId: string,
  list: ListKey | ScreenKind,
): Promise<ViewerRanks | null> {
  if (!viewer || viewer.isGuest || viewer.userId === ownerId) return null;
  if (!(await areFriends(viewer.userId, ownerId))) return null;

  // Compute ties in the original list before matching. Filtering to shared
  // items first would change the viewer's rank and could split a tie.
  if (isScreenKind(list)) {
    const items = withScreenRanks(await getScreenRanking(viewer.userId, list));
    return new Map(items.map((item) => [item.id, item.rank]));
  }
  const songs = withDisplayRanks(await getRanking(viewer.userId, list));
  return new Map(songs.map(({ song, displayRank }) => [song.id, displayRank]));
}
