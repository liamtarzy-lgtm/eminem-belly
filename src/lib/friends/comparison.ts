import "server-only";
import type { Viewer } from "@/lib/session";
import type { ListKey } from "@/lib/lists";
import { getRanking, withDisplayRanks } from "@/lib/ranking/queries";
import { getScreenRanking } from "@/lib/screen/data";
import type { ScreenKind } from "@/lib/screen/types";

// These helpers only read the viewer's own ranking. Each route must authorize
// access to the owner's list independently, before using it for comparisons.
// null hides comparison controls on self views. An empty list allows a first pick.
export async function getViewerRanks(viewer: Viewer | null, ownerId: string, list: ListKey) {
  if (viewer?.userId === ownerId) return null;
  const rows = viewer ? await getRanking(viewer.userId, list) : [];
  // Compute ties before filtering to shared songs so display ranks don't shift.
  return new Map(withDisplayRanks(rows).map(({ song, displayRank }) => [song.id, displayRank]));
}

export async function getViewerScreenRanking(
  viewer: Viewer | null,
  ownerId: string,
  kind: ScreenKind,
) {
  if (viewer?.userId === ownerId) return null;
  // A comparison may need opponents that aren't on the shared list.
  return viewer ? getScreenRanking(viewer.userId, kind) : [];
}
