import "server-only";
import type { Viewer } from "@/lib/session";
import type { ListKey } from "@/lib/lists";
import { getRanking, withDisplayRanks } from "@/lib/ranking/queries";
import { getOwnScreenRanking, getScreenQueue } from "@/lib/screen/data";
import type { ScreenKind, ScreenTitle } from "@/lib/screen/types";

// These helpers only read the viewer's own ranking. Each route must authorize
// access to the owner's list independently, before using it for comparisons.
// null hides comparison controls on self views. An empty list allows a first pick.
export async function getViewerRanks(viewer: Viewer | null, ownerId: string, list: ListKey) {
  if (viewer?.userId === ownerId) return null;
  const rows = viewer ? await getRanking(viewer.userId, list) : [];
  // Guests can re-rank a title without exposing its position in the page.
  if (viewer?.isGuest) return new Map(rows.map(({ song }) => [song.id, null]));
  // Compute ties before filtering to shared songs so display ranks don't shift.
  return new Map(withDisplayRanks(rows).map(({ song, displayRank }) => [song.id, displayRank]));
}

export async function getViewerScreenRanking(
  viewer: Viewer | null,
  ownerId: string,
  kind: ScreenKind,
): Promise<ScreenTitle[] | "reranking" | null> {
  if (viewer?.userId === ownerId) return null;
  if (!viewer) return [];
  // Use the viewer's copy for comparisons, including their private Goodreads
  // ratings. Point back to any in-progress full rerank before offering more picks.
  const [ranking, queue] = await Promise.all([
    getOwnScreenRanking(viewer.userId, kind),
    getScreenQueue(viewer.userId, kind, 1),
  ]);
  return queue.length ? "reranking" : ranking;
}
