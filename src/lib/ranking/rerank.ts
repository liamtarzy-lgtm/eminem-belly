import "server-only";
import { createHash } from "node:crypto";
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { ListKey } from "@/lib/lists";

const { rankings, insertionSessions, comparisons, songs } = schema;
type Snapshot = {
  rankingId: number;
  position: number;
  tiedWithSongId: number | null;
  song: { id: number };
};

export function songListVersion(
  userId: string, listKey: ListKey, ranking: Snapshot[],
  active?: Pick<typeof insertionSessions.$inferSelect, "id" | "questionsAsked">,
) {
  const order = ranking.map(row => [row.rankingId, row.song.id, row.position, row.tiedWithSongId]);
  return createHash("sha256")
    .update(JSON.stringify([userId, listKey, order, active?.id, active?.questionsAsked]))
    .digest("base64url");
}

function queued(userId: string, listKey: ListKey) {
  return and(
    eq(insertionSessions.userId, userId), eq(insertionSessions.listKey, listKey),
    eq(insertionSessions.status, "queued"),
  );
}

// Keep the original recordings even if they disappear from the live catalog.
// Queue entries have no position or answers. They become ordinary placements
// through the same comparison flow as a manually picked song.
export function nextQueuedSong(userId: string, listKey: ListKey, forHome = false) {
  // The home page's "Different song" button abandons the current session.
  // Offer another track for that turn without dropping the skipped one.
  const last = db.select({
    skipped: sql<number>`CASE WHEN status = 'abandoned' THEN target_song_id END`,
  }).from(insertionSessions).where(and(
    eq(insertionSessions.userId, userId), eq(insertionSessions.listKey, listKey),
    ne(insertionSessions.status, "queued"),
  )).orderBy(desc(insertionSessions.id)).limit(1);
  const next = db.select({
    id: insertionSessions.id, targetSongId: insertionSessions.targetSongId,
    remaining: sql<number>`count(*) over ()`.as("remaining"),
  }).from(insertionSessions).where(and(
    queued(userId, listKey),
    forHome ? ne(insertionSessions.targetSongId, sql`coalesce((${last}), 0)`) : undefined,
  )).orderBy(asc(insertionSessions.id)).limit(1).as("next");
  return db.select({ id: next.id, song: songs, remaining: next.remaining })
    .from(next).innerJoin(songs, eq(next.targetSongId, songs.id)).get();
}

// A song placed through search, a shared list or the home matchup also counts.
export function dequeueSongs(userId: string, listKey: ListKey, ids: number[], client: Pick<typeof db, "delete"> = db) {
  return client.delete(insertionSessions)
    .where(and(queued(userId, listKey), inArray(insertionSessions.targetSongId, ids)));
}

// Read the list and insertion progress together under the caller's write lock.
// A second tab might have changed a tie, answered another matchup, or already
// started a fresh list since the viewer opened their ranking.
export async function songListSnapshot(tx: Pick<typeof db, "select">, userId: string, listKey: ListKey) {
  const inList = and(eq(rankings.userId, userId), eq(rankings.listKey, listKey));
  const sessions = and(eq(insertionSessions.userId, userId), eq(insertionSessions.listKey, listKey));
  const rows = await tx.select({
    rankingId: rankings.id, position: rankings.position, tiedWithSongId: rankings.tiedWithSongId,
    song: { id: rankings.songId },
  }).from(rankings).where(inList).orderBy(asc(rankings.position));
  const active = await tx.select().from(insertionSessions)
    .where(and(sessions, eq(insertionSessions.status, "active"))).get();
  return { rows, active, inList, sessions };
}

export async function resetSongList(userId: string, listKey: ListKey, version: string) {
  return db.transaction(async tx => {
    const { rows, active, inList, sessions } = await songListSnapshot(tx, userId, listKey);
    if (rows.length < 2 || songListVersion(userId, listKey, rows, active) !== version) return false;
    if (await tx.select({ id: insertionSessions.id }).from(insertionSessions)
      .where(queued(userId, listKey)).get()) return false;

    // One random starting point is enough for the first head-to-head. Fresh
    // row IDs prevent old dialogs from erasing a rebuilt, identical order.
    const seedId = rows[Math.floor(Math.random() * rows.length)].song.id;
    await tx.delete(comparisons).where(and(eq(comparisons.userId, userId), eq(comparisons.listKey, listKey)));
    await tx.delete(insertionSessions).where(sessions);
    await tx.run(sql`
      INSERT INTO insertion_sessions (user_id, list_key, target_song_id, status, low, high)
      SELECT user_id, list_key, song_id, 'queued', 1, 1 FROM rankings
      WHERE user_id = ${userId} AND list_key = ${listKey} AND song_id <> ${seedId} ORDER BY random()
    `);
    await tx.delete(rankings).where(inList);
    await tx.insert(rankings).values({ userId, listKey, songId: seedId, position: 1 });
    return true;
  });
}
