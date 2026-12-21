import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { ScreenKind, ScreenTitle } from "@/lib/screen/types";

const { screenTitles: titles, screenRankings: ranks, users } = schema;

export async function getScreenRanking(userId: string, kind: ScreenKind): Promise<ScreenTitle[]> {
  return db
    .select({
      id: titles.id,
      title: titles.title,
      year: titles.year,
      poster: titles.poster,
      genres: titles.genres,
    })
    .from(ranks)
    .innerJoin(titles, and(eq(titles.kind, ranks.kind), eq(titles.id, ranks.titleId)))
    .where(and(eq(ranks.userId, userId), eq(ranks.kind, kind)))
    .orderBy(asc(ranks.position))
    .all();
}

/**
 * Only call when a comparison is complete, with server-verified title data.
 * index is zero-based in the full list with the target removed. Return false
 * if another tab changed that list while the user was deciding.
 */
export async function placeScreenTitle(
  userId: string,
  kind: ScreenKind,
  title: ScreenTitle,
  index: number,
  expectedIds: string[],
): Promise<boolean> {
  const previous = expectedIds.indexOf(title.id);
  const lastIndex = expectedIds.length - (previous === -1 ? 0 : 1);
  if (!Number.isInteger(index) || index < 0 || index > lastIndex) return false;

  // Positions start at one. A new title moves in from just beyond the end.
  const from = previous === -1 ? expectedIds.length + 1 : previous + 1;
  const to = index + 1;
  const step = from > to ? 1 : -1;
  const list = sql`user_id = ${userId} AND kind = ${kind}`;

  // The first write compares the ordered IDs inside the same transaction.
  // changes() gates subsequent writes on success. As in song ranking, stage
  // the moved interval at negative positions to avoid unique-index collisions.
  const [catalog] = await db.batch([
    db.run(sql`
      INSERT INTO ${titles} (kind, id, title, year, poster, genres)
      SELECT ${kind}, ${title.id}, ${title.title}, ${title.year}, ${title.poster}, ${JSON.stringify(title.genres)}
      WHERE EXISTS (SELECT 1 FROM ${users} WHERE id = ${userId})
        AND (SELECT json_group_array(title_id) FROM (
          SELECT title_id FROM ${ranks} WHERE ${list} ORDER BY position
        )) = ${JSON.stringify(expectedIds)}
      ON CONFLICT (kind, id) DO UPDATE SET
        title = excluded.title, year = excluded.year, poster = excluded.poster, genres = excluded.genres
    `),
    db.run(sql`
      INSERT INTO ${ranks} (user_id, kind, title_id, position)
      SELECT ${userId}, ${kind}, ${title.id}, ${-to} WHERE changes() = 1
      ON CONFLICT (user_id, kind, title_id) DO UPDATE SET position = excluded.position
    `),
    db.run(sql`
      UPDATE ${ranks} SET position = -(position + ${step})
      WHERE changes() = 1 AND ${list}
        AND position BETWEEN ${Math.min(from, to)} AND ${Math.max(from, to)}
    `),
    db.run(sql`UPDATE ${ranks} SET position = -position WHERE ${list} AND position < 0`),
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
    db.run(sql`
      DELETE FROM ${titles} WHERE kind = ${kind} AND id = ${id}
        AND NOT EXISTS (SELECT 1 FROM ${ranks} WHERE kind = ${kind} AND title_id = ${id})
    `),
  ]);
}
