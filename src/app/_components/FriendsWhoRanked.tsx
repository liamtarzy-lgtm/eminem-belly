import { getFriendsWhoRanked } from "@/lib/friends/also-ranked";
import type { ListKey } from "@/lib/lists";
import { isScreenKind, type ScreenKind } from "@/lib/screen/types";
import { getViewer } from "@/lib/session";
import { AlsoRanked } from "./AlsoRanked";

export async function FriendsWhoRanked({ list, label }: { list: ListKey | ScreenKind; label: string }) {
  const viewer = await getViewer();
  if (!viewer || viewer.isGuest) return null;
  // A missing hint shouldn't prevent anyone from ranking or opening their list.
  const friends = await getFriendsWhoRanked(viewer.userId, list).catch(() => []);
  if (!friends.length) return null;
  return <AlsoRanked key={list} friends={friends} label={label} kind={isScreenKind(list) ? list : "songs"} />;
}
