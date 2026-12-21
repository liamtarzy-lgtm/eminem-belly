import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { clearSingleTies } from "@/lib/screen/data";

const { rankings, comparisons, insertionSessions, userArtists, savedSongs, users } = schema;
const { screenRankings, screenTitles } = schema;

/**
 * Move a guest's rankings onto the account they just signed in with.
 * An existing song list on the account always wins. Shows and movies append
 * any new titles. Returns the song count for the default /list redirect.
 */
export async function claimGuest(guestId: string, userId: string): Promise<number> {
  if (!guestId.startsWith("guest_") || guestId === userId) return 0;

  const guestLists = await db
    .select({ listKey: rankings.listKey, n: sql<number>`count(*)` })
    .from(rankings)
    .where(eq(rankings.userId, guestId))
    .groupBy(rankings.listKey)
    .all();

  let moved = 0;
  for (const { listKey, n } of guestLists) {
    const mine = await db
      .select({ n: sql<number>`count(*)` })
      .from(rankings)
      .where(and(eq(rankings.userId, userId), eq(rankings.listKey, listKey)))
      .get();
    if ((mine?.n ?? 0) > 0) continue;
    await db.batch([
      // The account's own half-finished placement would point at a list
      // that's about to be replaced.
      db
        .update(insertionSessions)
        .set({ status: "abandoned", completedAt: new Date() })
        .where(
          and(
            eq(insertionSessions.userId, userId),
            eq(insertionSessions.listKey, listKey),
            eq(insertionSessions.status, "active"),
          ),
        ),
      db
        .update(rankings)
        .set({ userId })
        .where(and(eq(rankings.userId, guestId), eq(rankings.listKey, listKey))),
      db
        .update(comparisons)
        .set({ userId })
        .where(and(eq(comparisons.userId, guestId), eq(comparisons.listKey, listKey))),
      db
        .update(insertionSessions)
        .set({ userId })
        .where(
          and(eq(insertionSessions.userId, guestId), eq(insertionSessions.listKey, listKey)),
        ),
    ]);
    moved += n;
  }

  const guestArtists = await db
    .select({ artistId: userArtists.artistId })
    .from(userArtists)
    .where(eq(userArtists.userId, guestId))
    .all();

  if (guestArtists.length > 0) {
    await db
      .insert(userArtists)
      .values(guestArtists.map(({ artistId }) => ({ userId, artistId })))
      .onConflictDoNothing()
      .run();
  }
  const guestShows = await db
    .select({ id: screenRankings.titleId })
    .from(screenRankings)
    .where(and(eq(screenRankings.userId, guestId), eq(screenRankings.kind, "shows")));
  await db.batch([
    // Keep the account's order, then append new guest titles in guest order
    // independently for shows and movies. Merge and clean up in one transaction.
    db.run(sql`
      INSERT INTO ${screenRankings} (user_id, kind, title_id, tie_group, position)
      SELECT ${userId}, guest.kind, guest.title_id, guest.tie_group,
        coalesce(account.last_position, 0) +
          row_number() OVER (PARTITION BY guest.kind ORDER BY guest.position)
      FROM ${screenRankings} AS guest
      LEFT JOIN (
        SELECT kind, max(position) AS last_position FROM ${screenRankings}
        WHERE user_id = ${userId} GROUP BY kind
      ) AS account ON account.kind = guest.kind
      WHERE guest.user_id = ${guestId} AND NOT EXISTS (
        SELECT 1 FROM ${screenRankings} AS mine
        WHERE mine.user_id = ${userId} AND mine.kind = guest.kind AND (
          mine.title_id = guest.title_id OR
          (guest.kind = 'shows' AND (
            mine.title_id GLOB (guest.title_id || ':s*') OR
            guest.title_id GLOB (mine.title_id || ':s*')
          ))
        )
      )
    `),
    clearSingleTies(userId),
    db.delete(screenRankings).where(eq(screenRankings.userId, guestId)),
    // A whole show on the account takes precedence over a guest season
    // (and vice versa). Only prune guest titles that no one ranks anymore.
    ...(guestShows.length ? [db.run(sql`
      DELETE FROM ${screenTitles} WHERE kind = 'shows'
        AND id IN (SELECT value FROM json_each(${JSON.stringify(guestShows.map((show) => show.id))}))
        AND NOT EXISTS (SELECT 1 FROM ${screenRankings}
          WHERE kind = 'shows' AND title_id = ${screenTitles}.id)
    `)] : []),
    // Whatever didn't move goes away with the guest.
    db.delete(rankings).where(eq(rankings.userId, guestId)),
    db.delete(comparisons).where(eq(comparisons.userId, guestId)),
    db.delete(insertionSessions).where(eq(insertionSessions.userId, guestId)),
    db.delete(userArtists).where(eq(userArtists.userId, guestId)),
    db.delete(savedSongs).where(eq(savedSongs.userId, guestId)),
    db.delete(users).where(eq(users.id, guestId)),
  ]);
  return moved;
}
