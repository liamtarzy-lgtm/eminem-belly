import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { ScreenKind, ScreenTitle } from "@/lib/screen/types";
import { baseScreenId, isScreenId } from "./seasons";

const { screenTitles: titles, screenRankings: ranks, screenQueue: queue, users } = schema;
const titleFields = {
  id: titles.id,
  title: titles.title,
  year: titles.year,
  poster: titles.poster,
  genres: titles.genres,
};

// Reuse verified catalog metadata from a shared list without relying on
// the client or copying anybody's position or tie group.
export function getSavedScreenTitle(kind: ScreenKind, id: string) {
  return db
    .select({ ...titleFields, ...(kind === "books" && { author: titles.author }) })
    .from(titles)
    .where(and(eq(titles.kind, kind), eq(titles.id, id)))
    .get();
}

// Default to public fields. Only the owner's own list and comparisons need stars.
export function getScreenRanking(userId: string, kind: ScreenKind) {
  return readRanking(userId, kind, false);
}

export function getOwnScreenRanking(userId: string, kind: ScreenKind) {
  return readRanking(userId, kind, true);
}

export function screenRankingCount(userId: string, kind: ScreenKind) {
  return db.$count(ranks, and(eq(ranks.userId, userId), eq(ranks.kind, kind)));
}

async function readRanking(userId: string, kind: ScreenKind, own: boolean): Promise<ScreenTitle[]> {
  return db
    .select({
      ...titleFields, tieGroup: ranks.tieGroup,
      ...(kind === "books" && { author: titles.author }),
      ...(kind === "books" && own && { goodreadsRating: ranks.goodreadsRating }),
    })
    .from(ranks)
    .innerJoin(titles, and(eq(titles.kind, ranks.kind), eq(titles.id, ranks.titleId)))
    .where(and(eq(ranks.userId, userId), eq(ranks.kind, kind)))
    .orderBy(asc(ranks.position))
    .all();
}

export async function getScreenQueue(userId: string, kind: ScreenKind, limit = -1): Promise<ScreenTitle[]> {
  return (await readScreenQueue(userId, kind, limit)).items;
}

// The comparison page only needs the next queued book, even in a large
// library. The picker needs all of them to recognize pending search results.
export async function readScreenQueue(userId: string, kind: ScreenKind, limit = -1) {
  const rows = await db
    .select({
      item: { ...titleFields, author: titles.author, goodreadsRating: queue.goodreadsRating },
      remaining: sql<number>`count(*) over ()`,
    })
    .from(queue)
    .innerJoin(titles, and(eq(titles.kind, queue.kind), eq(titles.id, queue.titleId)))
    .where(and(eq(queue.userId, userId), eq(queue.kind, kind)))
    .orderBy(asc(queue.id))
    .limit(limit)
    .all();
  return { items: rows.map((row) => row.item), remaining: rows[0]?.remaining ?? 0 };
}

export function currentOrder(userId: string, kind: ScreenKind) {
  return sql`(SELECT json_group_array(json_array(title_id, tie_group)) FROM (
    SELECT title_id, tie_group FROM ${ranks}
    WHERE user_id = ${userId} AND kind = ${kind} ORDER BY position
  ))`;
}

// The first insert is the concurrency check. Erase positions and ties only
// when every title was queued. A fresh random seed makes the first pair.
export async function startScreenRerank(
  userId: string, kind: ScreenKind, ids: string[], ties: (string | null)[],
) {
  if (ids.length < 2 || ids.length !== ties.length) return false;
  const expected = JSON.stringify(ids.map((id, i) => [id, ties[i]]));
  const list = sql`user_id = ${userId} AND kind = ${kind}`;
  const [queued] = await db.batch([
    db.run(sql`
      INSERT INTO ${queue} (user_id, kind, title_id, goodreads_rating)
      SELECT user_id, kind, title_id, goodreads_rating FROM ${ranks}
      WHERE ${list} AND ${currentOrder(userId, kind)} = ${expected}
        AND NOT EXISTS (SELECT 1 FROM ${queue} WHERE ${list})
      ORDER BY random()
    `),
    db.run(sql`DELETE FROM ${ranks} WHERE changes() = ${ids.length} AND ${list}`),
    db.run(sql`
      INSERT INTO ${ranks} (user_id, kind, title_id, goodreads_rating, position)
      SELECT user_id, kind, title_id, goodreads_rating, 1 FROM ${queue}
      WHERE changes() = ${ids.length} AND ${list} ORDER BY id LIMIT 1
    `),
    db.run(sql`
      DELETE FROM ${queue} WHERE changes() = 1 AND id = (
        SELECT min(id) FROM ${queue} WHERE ${list}
      )
    `),
  ]);
  return queued.rowsAffected === ids.length;
}

// Removing or re-ranking one partner, or skipping a duplicate on guest
// sign-in, may leave a single title where there used to be a tie.
export function clearSingleTies(userId: string) {
  return db.run(sql`
    UPDATE ${ranks} SET tie_group = NULL
    WHERE user_id = ${userId} AND tie_group IS NOT NULL AND (kind, tie_group) IN (
      SELECT kind, tie_group FROM ${ranks}
      WHERE user_id = ${userId} AND tie_group IS NOT NULL
      GROUP BY kind, tie_group HAVING count(*) = 1
    )
  `);
}

// A person can rank a series or any number of its individual seasons.
// Exclude the slot being changed when re-ranking or switching seasons.
export function conflictsWithShow(ids: string[], target: string, replacing = target) {
  const series = baseScreenId(target);
  return ids.some(
    (id) =>
      id !== replacing &&
      (id === target || id === series || (target === series && baseScreenId(id) === series)),
  );
}

function writeTitleIfCurrent(
  userId: string,
  kind: ScreenKind,
  title: ScreenTitle,
  expected: (readonly [string, string | null])[],
  metadata: "refresh" | "preserve",
) {
  // A season switch can reuse an older saved poster or genres. Keep an
  // existing destination intact, but still signal a current list via changes().
  const updates =
    metadata === "preserve"
      ? sql`title = ${titles}.title`
      : sql`title = excluded.title, year = excluded.year, author = excluded.author, poster = excluded.poster, genres = excluded.genres`;
  return db.run(sql`
    INSERT INTO ${titles} (kind, id, title, year, author, poster, genres)
    SELECT ${kind}, ${title.id}, ${title.title}, ${title.year}, ${title.author ?? null}, ${title.poster}, ${JSON.stringify(title.genres)}
    WHERE EXISTS (SELECT 1 FROM ${users} WHERE id = ${userId})
      AND ${currentOrder(userId, kind)} = ${JSON.stringify(expected)}
    ON CONFLICT (kind, id) DO UPDATE SET ${updates}
  `);
}

function pruneTitle(kind: ScreenKind, id: string) {
  return db.run(sql`
    DELETE FROM ${titles} WHERE kind = ${kind} AND id = ${id}
      AND NOT EXISTS (SELECT 1 FROM ${ranks} WHERE kind = ${kind} AND title_id = ${id})
      AND NOT EXISTS (SELECT 1 FROM ${queue} WHERE kind = ${kind} AND title_id = ${id})
  `);
}

// Switch just this viewer's existing row to its verified season or series.
// Updating only title_id preserves its original position and tie group.
export async function replaceShow(
  userId: string,
  id: string,
  title: ScreenTitle,
  expectedIds: string[],
  expectedTies: (string | null)[],
) {
  if (
    !isScreenId(id) ||
    !isScreenId(title.id) ||
    id === title.id ||
    baseScreenId(id) !== baseScreenId(title.id) ||
    expectedIds.length !== expectedTies.length ||
    !expectedIds.includes(id) ||
    conflictsWithShow(expectedIds, title.id, id)
  ) {
    return false;
  }

  const expected = expectedIds.map((key, i) => [key, expectedTies[i]] as const);
  const [, updated] = await db.batch([
    writeTitleIfCurrent(userId, "shows", title, expected, "preserve"),
    db.run(sql`
      UPDATE ${ranks} SET title_id = ${title.id}
      WHERE changes() = 1 AND user_id = ${userId} AND kind = 'shows' AND title_id = ${id}
    `),
    pruneTitle("shows", id),
  ]);
  return updated.rowsAffected === 1;
}

// A drag may only move an existing row. The placement's atomic order check
// verifies the entire snapshot, including membership and ties, before writing.
export async function moveScreenTitle(
  userId: string,
  kind: ScreenKind,
  id: string,
  index: number,
  expectedIds: string[],
  expectedTies: (string | null)[],
) {
  const from = expectedIds.indexOf(id);
  if (from < 0 || from === index) return false;
  const title = await getSavedScreenTitle(kind, id);
  return !!title && placeScreenTitle(userId, kind, title, index, expectedIds, expectedTies);
}

/**
 * Only call with a final position and server-verified title data.
 * index is zero-based in the full list with the target removed. Return false
 * if another tab changed that list while the user was deciding.
 */
export async function placeScreenTitle(
  userId: string,
  kind: ScreenKind,
  title: ScreenTitle,
  index: number,
  expectedIds: string[],
  expectedTies: (string | null)[] = expectedIds.map(() => null),
  tiedWith?: string,
): Promise<boolean> {
  if (expectedTies.length !== expectedIds.length) return false;
  if (kind === "shows" && conflictsWithShow(expectedIds, title.id)) return false;
  if (kind === "movies" && baseScreenId(title.id) !== title.id) return false;
  const previous = expectedIds.indexOf(title.id);
  const lastIndex = expectedIds.length - (previous === -1 ? 0 : 1);
  if (!Number.isInteger(index) || index < 0 || index > lastIndex) return false;

  const expected = expectedIds.map((id, i) => [id, expectedTies[i]] as const);
  const others = expected.filter(([id]) => id !== title.id);
  const left = others[index - 1];
  const right = others[index];
  let tieGroup: string | null = null;
  if (tiedWith !== undefined) {
    const peer = others.find(([id]) => id === tiedWith);
    if (!peer) return false;
    const adjacent = [left, right].some(
      (item) => item && (item === peer || (peer[1] && item[1] === peer[1])),
    );
    if (!adjacent) return false;
    tieGroup = peer[1] ?? crypto.randomUUID();
  }
  if (left?.[1] && left[1] === right?.[1] && left[1] !== tieGroup) return false;

  // Positions start at one. A new title moves in from just beyond the end.
  const from = previous === -1 ? expectedIds.length + 1 : previous + 1;
  const to = index + 1;
  const step = from > to ? 1 : -1;
  const list = sql`user_id = ${userId} AND kind = ${kind}`;

  // The first write checks IDs and ties, since a tie can change with no move.
  // changes() gates subsequent writes on success. As in song ranking, stage
  // the moved interval at negative positions to avoid unique-index collisions.
  const [catalog] = await db.batch([
    writeTitleIfCurrent(userId, kind, title, expected, previous === -1 ? "refresh" : "preserve"),
    db.run(sql`
      INSERT INTO ${ranks} (user_id, kind, title_id, position, tie_group, goodreads_rating)
      SELECT ${userId}, ${kind}, ${title.id}, ${-to}, ${tieGroup},
        (SELECT goodreads_rating FROM ${queue} WHERE ${list} AND title_id = ${title.id})
      WHERE changes() = 1
      ON CONFLICT (user_id, kind, title_id) DO UPDATE SET
        position = excluded.position, tie_group = excluded.tie_group
    `),
    db.run(sql`
      UPDATE ${ranks} SET position = -(position + ${step})
      WHERE changes() = 1 AND ${list}
        AND position BETWEEN ${Math.min(from, to)} AND ${Math.max(from, to)}
    `),
    // Only a successful placement has a staged target at -to.
    ...(tiedWith
      ? [
          db.run(sql`
        UPDATE ${ranks} SET tie_group = ${tieGroup}
        WHERE ${list} AND title_id = ${tiedWith} AND EXISTS (
          SELECT 1 FROM ${ranks} WHERE ${list} AND title_id = ${title.id} AND position = ${-to}
        )
      `),
        ]
      : []),
    db.run(sql`
      DELETE FROM ${queue} WHERE ${list} AND title_id = ${title.id} AND EXISTS (
        SELECT 1 FROM ${ranks} WHERE ${list} AND title_id = ${title.id} AND position = ${-to}
      )
    `),
    db.run(sql`UPDATE ${ranks} SET position = -position WHERE ${list} AND position < 0`),
    ...(expectedTies[previous] ? [clearSingleTies(userId)] : []),
  ]);
  return catalog.rowsAffected === 1;
}

export async function removeScreenTitle(userId: string, kind: ScreenKind, id: string): Promise<void> {
  const list = sql`user_id = ${userId} AND kind = ${kind}`;
  await db.batch([
    db.run(sql`
      UPDATE ${ranks} SET position = -position
      WHERE ${list} AND position > (SELECT position FROM ${ranks} WHERE ${list} AND title_id = ${id})
    `),
    db.run(sql`DELETE FROM ${ranks} WHERE ${list} AND title_id = ${id}`),
    db.run(sql`UPDATE ${ranks} SET position = -position - 1 WHERE ${list} AND position < 0`),
    // Removing the last seed during a pause must leave a playable pair.
    db.run(sql`
      INSERT INTO ${ranks} (user_id, kind, title_id, goodreads_rating, position)
      SELECT user_id, kind, title_id, goodreads_rating, 1 FROM ${queue}
      WHERE ${list} AND NOT EXISTS (SELECT 1 FROM ${ranks} WHERE ${list}) ORDER BY id LIMIT 1
    `),
    db.run(sql`
      DELETE FROM ${queue} WHERE changes() = 1 AND id = (
        SELECT min(id) FROM ${queue} WHERE ${list}
      )
    `),
    clearSingleTies(userId),
    pruneTitle(kind, id),
  ]);
}
