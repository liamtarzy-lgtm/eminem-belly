import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { claimActivity } from "@/lib/analytics/activity";
import { analyticsEnabled } from "@/lib/analytics/events";
import { bookMatchKey } from "@/lib/books/identity";
import { clearSingleTies } from "@/lib/screen/data";

const { rankings, comparisons, insertionSessions, userArtists, savedSongs, users } = schema;
const { screenRankings, screenTitles, screenQueue } = schema;

// A Goodreads import can have a different ID than the same work found by
// search. Prefer the account's copy (even if queued), then the guest's
// already-placed copy. Leave the user's existing positions and stars alone.
async function guestTitles(guestId: string, userId: string) {
  const rows = await db.all<{
    owner: string; kind: string; id: string; title: string; author: string | null; rating: number | null;
  }>(sql`
    SELECT item.user_id AS owner, title.kind, title.id, title.title, title.author,
           item.goodreads_rating AS rating
    FROM (
      SELECT user_id, kind, title_id, goodreads_rating, 0 AS queued FROM ${screenRankings}
      WHERE user_id IN (${guestId}, ${userId})
      UNION ALL
      SELECT user_id, kind, title_id, goodreads_rating, 1 FROM ${screenQueue}
      WHERE user_id IN (${guestId}, ${userId})
    ) AS item
    JOIN ${screenTitles} AS title ON item.kind = title.kind AND item.title_id = title.id
    WHERE item.kind = 'books' OR (item.kind = 'shows' AND item.user_id = ${guestId})
    ORDER BY item.user_id = ${guestId}, item.queued
  `);
  const match = bookMatchKey(rows.filter(row => row.kind === "books"));
  const works = new Map<string, string>();
  const duplicates: string[] = [];
  const ratings = new Map<string, number>();
  const prune: [string, string][] = [];
  for (const row of rows) {
    if (row.kind === "shows") {
      prune.push([row.kind, row.id]);
      continue;
    }
    const key = match(row);
    const previous = works.get(key);
    if (!previous) works.set(key, row.id);
    else if (row.owner === guestId) {
      if (previous !== row.id) {
        duplicates.push(row.id);
        prune.push([row.kind, row.id]);
      }
      if (row.rating && !ratings.has(previous)) ratings.set(previous, row.rating);
    }
  }
  return { duplicates, ratings, prune };
}

/**
 * Move a guest's rankings onto the account they just signed in with.
 * An existing song list on the account always wins. Other media append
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
  const { duplicates, ratings, prune } = await guestTitles(guestId, userId);
  if (analyticsEnabled()) {
    await claimActivity(db.$client, guestId, userId).catch(() => {});
  }
  const mine = sql`
    SELECT kind, title_id FROM ${screenRankings} WHERE user_id = ${userId}
    UNION ALL
    SELECT kind, title_id FROM ${screenQueue} WHERE user_id = ${userId}
  `;
  // Look up exact IDs as a set. Only TV needs to check for a whole series
  // versus an individual season, which would be expensive on large libraries.
  const newTitle = sql`
    guest.user_id = ${guestId}
    AND NOT EXISTS (
      SELECT 1 FROM (${mine}) AS mine
      WHERE mine.kind = guest.kind AND mine.title_id = guest.title_id
    )
    AND (guest.kind != 'books' OR guest.title_id NOT IN (SELECT value FROM json_each(${JSON.stringify(duplicates)})))
    AND (guest.kind != 'shows' OR NOT EXISTS (
      SELECT 1 FROM (${mine}) AS mine
      WHERE mine.kind = 'shows' AND (
        mine.title_id GLOB (guest.title_id || ':s*') OR
        guest.title_id GLOB (mine.title_id || ':s*')
      )
    ))
  `;
  await db.batch([
    // Append in guest order, independently for each list. Copy the queue
    // separately so pending choices never appear as public placements.
    db.run(sql`
      INSERT INTO ${screenRankings} (user_id, kind, title_id, tie_group, goodreads_rating, position)
      SELECT ${userId}, guest.kind, guest.title_id, guest.tie_group, guest.goodreads_rating,
        coalesce(account.last_position, 0) +
          row_number() OVER (PARTITION BY guest.kind ORDER BY guest.position)
      FROM ${screenRankings} AS guest
      LEFT JOIN (
        SELECT kind, max(position) AS last_position FROM ${screenRankings}
        WHERE user_id = ${userId} GROUP BY kind
      ) AS account ON account.kind = guest.kind
      WHERE ${newTitle}
    `),
    db.run(sql`
      INSERT INTO ${screenQueue} (user_id, kind, title_id, goodreads_rating)
      SELECT ${userId}, guest.kind, guest.title_id, guest.goodreads_rating
      FROM ${screenQueue} AS guest WHERE ${newTitle} ORDER BY guest.id
    `),
    ...(ratings.size ? [screenRankings, screenQueue].map((table) => db.run(sql`
      UPDATE ${table} SET goodreads_rating = stars.value
      FROM json_each(${JSON.stringify(Object.fromEntries(ratings))}) AS stars
      WHERE user_id = ${userId} AND kind = 'books' AND title_id = stars.key
        AND goodreads_rating IS NULL AND EXISTS (SELECT 1 FROM ${users} WHERE id = ${guestId})
    `)) : []),
    clearSingleTies(userId),
    db.delete(screenRankings).where(eq(screenRankings.userId, guestId)),
    db.delete(screenQueue).where(eq(screenQueue.userId, guestId)),
    // A skipped season or edition might still be waiting in another user's queue.
    ...(prune.length ? [db.run(sql`
      DELETE FROM ${screenTitles}
      WHERE (kind, id) IN (SELECT value->>0, value->>1 FROM json_each(${JSON.stringify(prune)}))
        AND NOT EXISTS (SELECT 1 FROM ${screenRankings}
          WHERE kind = ${screenTitles}.kind AND title_id = ${screenTitles}.id)
        AND NOT EXISTS (SELECT 1 FROM ${screenQueue}
          WHERE kind = ${screenTitles}.kind AND title_id = ${screenTitles}.id)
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
