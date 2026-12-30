import "server-only";
import { sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { ListKey } from "@/lib/lists";
import { isScreenKind, type ScreenKind } from "@/lib/screen/types";
import { visibleToFriends } from "./visibility";

export type FriendRanks = Record<string, { name: string; rank: number }[]>;

// Return only the friends who ranked a card in this matchup, never their
// full lists. The viewer ID must come from the server session.
export async function getFriendRanks(
  viewerId: string,
  list: ListKey | ScreenKind,
  ids: string[],
): Promise<FriendRanks> {
  if (!viewerId || viewerId.startsWith("guest_") || !ids.length || ids.length > 2) return {};

  const { friendships, users, rankings, screenRankings } = schema;
  const screen = isScreenKind(list);
  const table = screen ? screenRankings : rankings;
  const scope = sql.identifier(screen ? screenRankings.kind.name : rankings.listKey.name);
  const item = sql.identifier(screen ? screenRankings.titleId.name : rankings.songId.name);
  const link = sql.identifier(screen ? screenRankings.tieGroup.name : rankings.tiedWithSongId.name);
  const tied = screen
    ? sql`prev.tie_group = chain.link`
    : sql`(prev.song_id = chain.link OR prev.tied_with_song_id = chain.member)`;

  // Start at the two requested IDs and follow only adjacent ties back to
  // their first position. A song can link in either direction, while the
  // other lists use a shared group. Both display ranks like 1, 1, 3.
  const rows = await db.all<{ item: string | number; name: string | null; rank: number }>(sql`
    WITH RECURSIVE friends(id) AS (
      SELECT user_b FROM ${friendships} WHERE user_a = ${viewerId}
      UNION ALL
      SELECT user_a FROM ${friendships} WHERE user_b = ${viewerId}
    ), chain(friend_id, item, member, link, position) AS (
      SELECT f.id, r.${item}, r.${item}, r.${link}, r.position
      -- Keep friends first so SQLite doesn't scan every ranking for a popular title.
      FROM friends f CROSS JOIN ${table} r
      WHERE r.user_id = f.id AND r.${scope} = ${list}
        AND ${visibleToFriends(sql`f.id`, list)}
        AND r.${item} IN (${sql.join(
          ids.map((id) => sql`${id}`),
          sql`, `,
        )})
      UNION ALL
      SELECT chain.friend_id, chain.item, prev.${item}, prev.${link}, prev.position
      FROM chain
      JOIN ${table} prev ON prev.user_id = chain.friend_id AND prev.${scope} = ${list}
        AND prev.position = chain.position - 1 AND ${tied}
    ), matches AS (
      SELECT item, friend_id, min(position) AS rank
      FROM chain GROUP BY item, friend_id
    )
    SELECT m.item, u.name, m.rank
    FROM matches m JOIN ${users} u ON u.id = m.friend_id
    ORDER BY m.item,
      -- Only count overlapping picks if several friends ranked this card.
      CASE WHEN count(*) OVER (PARTITION BY m.item) > 1 THEN (
        SELECT count(*) FROM ${table} mine
        JOIN ${table} theirs ON theirs.user_id = m.friend_id AND theirs.${scope} = mine.${scope}
          AND theirs.${item} = mine.${item}
        WHERE mine.user_id = ${viewerId} AND mine.${scope} = ${list}
      ) END DESC,
      u.name COLLATE NOCASE, u.id
  `);

  const result: FriendRanks = {};
  for (const { item, name, rank } of rows) {
    const display = name?.trim();
    (result[item] ??= []).push({ name: display && !display.includes("@") ? display : "A friend", rank });
  }
  return result;
}
