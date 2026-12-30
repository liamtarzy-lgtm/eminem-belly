import "server-only";
import { and, eq, exists, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { ListKey } from "@/lib/lists";
import { isScreenKind, type ScreenKind } from "@/lib/screen/types";
import { profileListPath } from "./links";
import { profilePhotos } from "./profile-settings";
import { visibleToFriends } from "./visibility";

export type RankedFriend = {
  id: string;
  name: string | null;
  image: string | null;
  href: string;
};

// The caller supplies the signed-in viewer, never the owner of a shared link.
export async function getFriendsWhoRanked(
  viewerId: string,
  list: ListKey | ScreenKind,
): Promise<RankedFriend[]> {
  if (!viewerId || viewerId.startsWith("guest_")) return [];
  const { friendships, rankings, screenRankings, users } = schema;
  const screen = isScreenKind(list);
  const table = screen ? screenRankings : rankings;
  const scope = screen ? screenRankings.kind : rankings.listKey;

  // Both sides of the friendship are indexed. EXISTS stops at the first
  // placement per friend, even when their list contains thousands of songs.
  const friends = db
    .select({ id: friendships.userB })
    .from(friendships)
    .where(eq(friendships.userA, viewerId))
    .unionAll(
      db.select({ id: friendships.userA }).from(friendships).where(eq(friendships.userB, viewerId)),
    );
  const placed = db
    .select({ userId: table.userId })
    .from(table)
    .where(and(eq(table.userId, users.id), eq(scope, list)));
  const name = sql<string | null>`
    CASE WHEN instr(${users.name}, '@') = 0 THEN nullif(trim(${users.name}), '') END
  `;
  const rows = await db
    .select({ id: users.id, name, image: users.image })
    .from(users)
    .where(and(inArray(users.id, friends), visibleToFriends(users.id, list), exists(placed)))
    .orderBy(sql`${name} COLLATE NOCASE NULLS LAST`, users.id);

  const photos = await profilePhotos(rows.map((row) => row.id));
  return rows.map(({ id, name, image }) => ({
    id,
    name,
    image: photos.has(id) ? photos.get(id)! :
      image && /^https:\/\/lh3\.googleusercontent\.com\/[\w./=-]+$/.test(image) ? image : null,
    href: profileListPath(id, list),
  }));
}
